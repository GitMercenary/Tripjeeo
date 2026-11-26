# dandeli-booking

**BLUF:** Foundation for the Dandeli hotel booking platform (client: Sadik Sultanavar · BAT ref 2026-048 v2 · launch 10-Dec-2026 · 15–25 hotels). Database rules, roles, app skeleton. Not the full UI yet.

- Working name only. Brand name, colours, logo: **one file**, `src/config/brand.ts` (+ `public/brand/`).
- Stack: Next.js 16 (App Router, TS) · Supabase (Postgres, phone-OTP auth, Storage, RLS) · Razorpay · WhatsApp Cloud API.
- Hosting target: Vercel `bom1` + Supabase `ap-south-1` (Mumbai).
- Two apps, one backend: guest site `/` · owner admin `/admin` (Bookings, Today, Availability, cancel + refund).
  The hotels keep their rooms in their own Google Sheets (see `supabase/sheet-demo/README.md`); the old reception app was removed.

## Run it

```bash
npm install
cp .env.example .env.local   # fill values: docs/SETUP-ACCOUNTS.md
npm run dev                  # http://localhost:3000
```

Without env values the app still builds and runs: guest pages show "not connected", staff pages redirect to login.

## Local demo (developer notes)
- With no Supabase keys, `npm run dev` runs a local in-memory database (PGlite) with the real migrations and demo data.
  The admin opens without a login there, and test payments only. Restarting the server resets the data.
- With no `GOOGLE_SHEET_ID`, Sync reads the bundled test sheet in `supabase/sheet-demo/`. The admin header then shows a
  small "Demo data" badge. Set `GOOGLE_SHEET_ID` (and the Google key) to use the real sheets.
- Photo uploads in the demo are saved under `public/uploads/` (not committed); in production they go to Supabase Storage.

## Check it

```bash
npm test          # DB rules on real Postgres (PGlite/WASM) + unit tests. No Docker needed.
npm run lint
npm run typecheck
npm run build
```

## Where things are

| Path | What |
|---|---|
| `supabase/migrations/0001_init.sql` | Tables, enums, role helpers, audit log |
| `supabase/migrations/0002_rules.sql` | Availability, holds, blocks, payment confirm, cancel/refund. **The money rules.** |
| `supabase/migrations/0003_rls.sql` | Row-level security + grants |
| `supabase/seed.sql` | Sample hotels from the mockups (not real data) |
| `tests/db/` | PGlite tests of the SQL (availability, last-room race, holds, offline idempotency, RLS) |
| `src/config/brand.ts` | Brand: name, colours, logo |
| `src/proxy.ts` | Role guard for `/admin` (Next 16 "proxy" = old middleware) |
| `src/lib/razorpay.ts` · `src/app/api/razorpay/webhook/route.ts` | HMAC check + idempotent confirm |
| `src/app/admin/` · `src/lib/adminBookings.ts` · `src/lib/adminAvailability.ts` | Owner admin pages |
| `docs/ARCHITECTURE.md` | Data model, flows, roles matrix, network budgets |
| `docs/SETUP-ACCOUNTS.md` | Accounts and keys Arsalan creates, where each value goes, GitHub repo command |

## Rules that must not break

- Money is integer paise. Price is computed in SQL at checkout, never taken from the browser.
- Only the Razorpay webhook confirms a booking. Never the browser redirect.
- Every room change (hold, walk-in, closure) locks the room type row first: no double booking.
- Only the owner cancels, refunds, or overrides a price, always with a reason; everything is in `audit_log`.
- Guests never query tables. Guest pages use the service role on the server and only show `live` hotels.
