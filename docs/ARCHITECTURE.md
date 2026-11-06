# Architecture

**BLUF:** One Postgres database holds one room count per room type per night. Website holds, walk-in blocks and closures all change that count through SQL functions that lock the room type first. Razorpay's webhook is the only thing that confirms a paid booking. Reception works offline through an outbox whose actions are idempotent.

Source of truth for scope: `bat-brain/clients/sadik-sultanavar/PLAN-2026-11-06.md` + scope v2 (2026-048).

## 1. Data model

```
hotels (status draft|hidden|live|paused, slug, area, lat/lng, check-in/out, policies, commission_pct)
  └─ room_types (room_count, max_guests, weekday/weekend price paise, meals, is_active)
       └─ rate_overrides (from_date..to_date, price_paise)        season / peak prices
profiles (auth user → role owner|staff|reception, hotel_id for reception)
guests (name, phone, email)
bookings (code, access_token, hotel, guest, status, source, check_in..check_out, total/paid paise, razorpay ids)
  ├─ booking_items (room_type, rooms, price_paise, nightly breakdown)
  ├─ holds (room_type, dates, rooms, expires_at = now()+10 min)
  └─ refunds (full|partial|none, amount, reason NOT NULL, razorpay ids)
blocks (walk_in N rooms | closure of a type or whole hotel, client_op_id UNIQUE, conflict flag)
payouts (hotel, period, collected/refunded/commission/payable)
payment_events (Razorpay event log)   audit_log (actor, action, entity, before/after jsonb, reason, at)
```

- **Nights are half-open** `[from, to)`. 12→14 Dec = nights of 12 and 13. Checkout day is free for the next guest.
- **No room numbers** at launch. Reception hands out keys. Keeps the desk at − / +.
- **Weekend** = Friday + Saturday nights. Rate override wins over both (latest created wins on overlap).
- **Booking code** `BK-YYMM-NNNN` (neutral prefix until the brand exists). The guest link also needs `access_token`, so codes can't be guessed.

### Statuses

```
pending_payment ──webhook──▶ confirmed ──desk──▶ checked_in ──desk──▶ completed
                               │   └──desk──▶ no_show
                               └──ask──▶ cancel_requested ──owner──▶ cancelled (+ refund row)
                                              └──owner declines──▶ back to previous status
```

- Desk moves (reception, staff, owner): confirmed→checked_in, confirmed→no_show, checked_in→completed.
- Anything else: owner only, reason required (trigger `guard_booking_update` enforces it even on direct edits).

## 2. Availability

```
free(room_type, night) = room_count − booked − active holds − walk-in blocks      (0 if closed, never < 0)
booked  = bookings in confirmed | checked_in | completed | cancel_requested
holds   = status 'active' AND expires_at > now()      → expiry needs no cron
closed  = closure block on the type or whole hotel, or room type inactive
```

- `room_availability(rt, from, to)` → per-night breakdown. `available_rooms(rt, from, to)` → minimum over the range.
- `pending_payment` bookings count only through their hold. `no_show` and `cancelled` free the room.
- `cancel_requested` still occupies the room until Sadik decides.

## 3. Hold flow (guest checkout)

1. `POST /api/checkout` → `create_pending_booking()` in **one transaction**: validate hotel is `live`, room types belong to it, guests ≤ capacity → lock room types (sorted by id, `SELECT … FOR UPDATE`) → price from SQL → insert guest, booking, items → `create_hold()` per item (re-checks `available_rooms` under the lock).
2. Server creates the Razorpay order for `bookings.total_paise` and stores `razorpay_order_id`.
3. Browser opens Razorpay Checkout. A 10-minute timer is shown.
4. Two guests racing for the last room: the second `create_hold` waits on the row lock, then sees 0 free → `not_available` (HTTP 409).

## 4. Webhook flow (the only confirmer)

`POST /api/razorpay/webhook`
1. Read the **raw** body. HMAC-SHA256 with `RAZORPAY_WEBHOOK_SECRET`, constant-time compare with `X-Razorpay-Signature`. Bad → 400.
2. Upsert into `payment_events` (event id) for the record.
3. `order.paid` / `payment.captured` → `confirm_booking_payment(order_id, payment_id, amount)`:

| Situation | Result | Booking |
|---|---|---|
| Holds still active, amount matches | `confirmed` | confirmed, holds → converted |
| Same payment again (Razorpay retry) | `already_processed` | unchanged |
| Hold expired, room still free | `confirmed` | re-checked under lock |
| Hold expired, room taken meanwhile | `paid_no_room` | stays pending, `needs_attention` → Sadik refunds or moves |
| Amount ≠ locked total | `amount_mismatch` | not confirmed, `needs_attention` |
| Paid after the booking was cancelled | `paid_after_cancel` | `needs_attention` |

4. WhatsApp to guest + reception + owner only on `confirmed` (happens once). If the guest's phone dies after paying, nothing changes: Razorpay calls us directly.
5. DB error → 500 → Razorpay retries; the SQL is idempotent.

## 5. Walk-in + offline outbox (reception)

- Every desk action (block, close dates, check-in, no-show) gets a `client_op_id` (uuid) **when tapped**, and goes into IndexedDB (`src/lib/outbox.ts`) first.
- Replay: on load, on the `online` event, and every 30 s. Oldest first. `POST /api/reception/ops` → `create_block` / `close_dates` / `set_booking_status`.
- **Idempotent:** `blocks.client_op_id` is UNIQUE and checked under the same room-type lock. Replaying an op 3× creates 1 block. Repeating a status move is a no-op.
- Response handling: 2xx → remove from outbox · 4xx rule error → remove + tell the desk · 401 / 5xx / no network → keep, retry later. Screen shows "N actions waiting for signal".
- **Honest limit (scope v2 p.3):** an offline block is replayed with `p_queued_at`. If an online guest took the room meanwhile, the block is still saved with `conflict = true` (so it stops retrying), audit action `block.conflict`, and it shows in the owner's "Needs you". Sadik decides who gets the room. Online blocks over capacity just fail.
- Service worker `public/reception-sw.js` (scope `/reception`): app shell cache-first; `/api/reception/today` network-first with the last saved JSON as fallback. POSTs are never cached.
- Reception releases only its **own** blocks, **same day** (IST). Owner/staff release any block with a reason.

## 6. Roles matrix (enforced in Postgres, not in the UI)

| Action | Guest (server) | Reception (own hotel) | Staff | Owner (Sadik) |
|---|---|---|---|---|
| Search, see live hotels | ✅ | — | ✅ | ✅ |
| Hold + book | ✅ | — | — | ✅ (phone bookings via server) |
| Read bookings / guests / blocks | own link only | own hotel | all | all |
| Walk-in block, close dates | — | ✅ | ✅ | ✅ |
| Check-in / no-show / complete | — | ✅ | ✅ | ✅ |
| Ask to cancel | ✅ | ✅ | ✅ | — |
| Cancel + refund (full / part / none) | — | ❌ | ❌ | ✅ reason required |
| Override price, move status outside desk moves | — | ❌ | ❌ | ✅ reason required |
| Hotel status / room type on-off | — | ❌ | ✅ toggles only | ✅ |
| Prices, rate overrides, hotels, room types, logins | — | ❌ | ❌ (read) | ✅ |
| Refunds, payouts, audit log | — | ❌ (not visible) | ❌ | ✅ |

- Mechanism: RLS policies (`0003_rls.sql`) for reads; writes to bookings/blocks only via SECURITY DEFINER functions that check `my_role()` / `my_hotel_id()`; staff limits via triggers; server-only functions (`create_hold`, `create_pending_booking`, `confirm_booking_payment`, `mark_refund_processed`) are not executable by `authenticated`.
- `src/proxy.ts` only redirects the wrong role away from `/admin` / `/reception`. It is not the security boundary.
- Deactivating a profile (`is_active = false`) cuts access on the next request.
- Reception can read its room types incl. prices (they are public on the website anyway) but cannot change them.

## 7. Audit

- Trigger `audit_row()` on hotels, room_types, rate_overrides, profiles, bookings, booking_items, blocks, refunds, payouts: actor, role, action, before/after jsonb, reason.
- Functions name the action (`booking.cancel`, `block.conflict`, `booking.price_override` …) and pass the reason via `app.reason`.
- `audit_log` is append-only (trigger rejects update/delete; no grants).

## 8. Low-network budgets

| Surface | Budget | How |
|---|---|---|
| Guest first screen | **< 3 s on slow 3G** | Server-rendered HTML (home ≈ 8 KB, ≈ 2.4 KB gzip), system fonts, no web fonts, no video, images via `next/image` (AVIF/WebP, lazy), only GA4 + Meta pixel. Home is ISR-cached (60 s). |
| Reception | **< 2 MB data / day** | Installable PWA, shell cached once; `/api/reception/today` returns no photos, no money (a few KB); outbox replay is tiny JSON; new-booking alerts on WhatsApp, not polling. |

- ⚠️ Measured 6-Nov skeleton: hydration JS on the guest home ≈ 178 KB gzip (React + Next runtime). Paint doesn't wait for it, but measure on a throttled phone in test week (1–8 Dec) and keep client components to the checkout page.

## 9. Not built yet (build phase 14 Nov – 1 Dec)

- Guest: search results by dates, checkout form + Razorpay Checkout, PDF invoice, car request form, guest phone-OTP lookup.
- Reception: Calendar (− / +), walk-in sheet, Bookings tab, "New" dot UI.
- Admin: all screens; move dates / change room (needs an availability check that excludes the booking itself); payout calculation job; Excel export.
- Ops: pg_cron for `expire_holds()` + abandoned checkouts, rate limiting on `/api/checkout`, uptime alert, generated Supabase types.
