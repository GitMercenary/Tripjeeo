# Setup: accounts and keys (Arsalan does these)

**BLUF:** 4 accounts, about 9 values. Arsalan creates every key himself and pastes it into Vercel / `.env.local`. Nothing here was created by Claude, and no key is in the repo. Scope v2 says domain, hosting, Razorpay and WhatsApp accounts are **in Sadik's name**: create them with him on a call, or transfer ownership before launch.

Store every secret in BAT Vault (vault.kineticxhub.com). Never in chat, WhatsApp or the brain.

## 1. Supabase project (Mumbai)

1. supabase.com → New project · Region **South Asia (Mumbai) `ap-south-1`** · strong DB password → Vault.
2. Project Settings → API. Copy:

| Value | Goes to |
|---|---|
| Project URL | `NEXT_PUBLIC_SUPABASE_URL` |
| `anon` / publishable key | `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| `service_role` / secret key | `SUPABASE_SERVICE_ROLE_KEY` (server only, never `NEXT_PUBLIC_`) |

3. Apply the schema (Supabase CLI):
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push            # runs supabase/migrations/*
   ```
   Sample data (test project only, never production): paste `supabase/seed.sql` into SQL Editor → Run.
4. **Phone OTP** (only if the admin login goes back to phone codes): Authentication → Providers → Phone → enable. Needs an SMS provider account (Twilio, MessageBird, Vonage or Textlocal) **or** a "Send SMS" auth hook (e.g. MSG91 / WhatsApp OTP template). India SMS needs DLT registration: pick the provider with Sadik before 1-Dec. ⚠️ Not decided yet.
5. Storage → New bucket `hotel-photos` (public read).
6. Optional: Database → Extensions → `pg_cron`, then schedule `select public.expire_holds();` every 5 min (housekeeping only).

### Bootstrap the owner login (once)

Sadik logs in once at `/admin/login` with his phone (create the user first: Authentication → Users → Add user → phone). Then in SQL Editor:

```sql
insert into public.profiles (id, role, full_name, phone)
select id, 'owner', 'Sadik', phone from auth.users where phone = '91XXXXXXXXXX';
```

There are no reception logins any more: the hotels work in their own Google Sheets.

## 2. Vercel project (team `bat19`)

1. `vercel login` with the BAT account (CLI config `~/.vercel-bat`), then in this folder: `vercel link` → team **bat19** → new project `dandeli-booking`.
2. Region is pinned by `vercel.json` → `bom1` (Mumbai).
3. Settings → Environment Variables: add every name from `.env.example` (Production + Preview).
4. `NEXT_PUBLIC_SITE_URL` = the final domain once Sadik buys it (e.g. `https://<domain>`).

## 3. Razorpay

1. dashboard.razorpay.com → **Test mode** first. Account in Sadik's name (KYC: PAN, bank, address; GST route still open, see PLAN §6).
2. Settings → API Keys → Generate test key:

| Value | Goes to |
|---|---|
| Key ID (`rzp_test_…`) | `NEXT_PUBLIC_RAZORPAY_KEY_ID` |
| Key Secret | `RAZORPAY_KEY_SECRET` |

3. Settings → Webhooks → Add:
   - URL: `https://<domain>/api/razorpay/webhook`
   - Secret: a value Arsalan types himself → `RAZORPAY_WEBHOOK_SECRET`
   - Events: `order.paid`, `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`
4. At launch: repeat with **Live** keys and a live webhook.

## 4. Meta WhatsApp Cloud API

1. business.facebook.com (Sadik's business) → WhatsApp → set up a number (scope v2: done on a call with Sadik).
2. Copy:

| Value | Goes to |
|---|---|
| Phone number ID | `WHATSAPP_PHONE_NUMBER_ID` |
| Permanent access token (System User) | `WHATSAPP_ACCESS_TOKEN` |
| Sadik's WhatsApp number (E.164 digits) | `WHATSAPP_OWNER_NUMBER` |

3. Create and get approval for these **9** templates (WhatsApp Manager → Message templates → Create).
   For each one: Category **Utility**, Language **English** (code `en`), the exact name below, and the body text below.
   The website fills `{{1}}`, `{{2}}`, … **in this order**, so keep the numbers exactly as written.

| Name | Sent to | Body text |
|---|---|---|
| `booking_confirmed_guest` | Guest, when paid | `Hi {{1}}, your stay at {{2}} is confirmed. Dates: {{3}}. Booking: {{4}}. Paid: {{5}}. Location: {{6}}. Your booking and receipt: {{7}}` |
| `booking_new_reception` | Hotel desk, when paid | `New booking at {{1}}: {{2}}, {{3}}. Booking {{4}}` |
| `booking_new_owner` | Sadik, when paid | `New booking at {{1}}. Amount paid: {{2}}. Booking {{3}}. Stay: {{4}}` |
| `needs_attention_owner` | Sadik, payment problem | `Needs you: {{1}} on booking {{2}}. Check it in admin.` |
| `car_request_owner` | Sadik, car asked for | `Car request on booking {{1}}: {{2}}-seater, pickup from {{3}}, {{4}}.` |
| `bike_request_owner` | Sadik, bike asked for | `Bike request on booking {{1}}: {{2}} bike(s) for {{3}} day(s), pickup {{4}}.` |
| `cancel_request_owner` | Sadik, guest asks to cancel | `Cancel request on booking {{1}}. Guest's reason: {{2}}. Decide the refund in admin.` |
| `cancel_received_guest` | Guest, after asking to cancel | `Hi {{1}}, we got your request to cancel booking {{2}} at {{3}}. Our team will message you about the refund soon. Your booking stays as it is until then: {{4}}` |
| `booking_cancelled_guest` | Guest, when the owner cancels | `Hi {{1}}, booking {{2}} at {{3}} is cancelled. Refund: {{4}}. Your booking: {{5}}` |

   Meta may ask for an example value for each `{{n}}`: use made-up test values (e.g. "Test Guest", "TJ-0001").
   Until the env vars exist and the templates are approved, messages are only saved in the admin Messages page.

## 4b. Google Sheets (private, key only)

The sheets are **never** shared "Anyone with the link". The website reads and writes them only with a Google
service account ("robot") key.

1. Google Cloud (Sadik's account) → create a service account → **Keys → Add key → JSON**. Turn on the Google Sheets API.
2. Send the .json file to Arsalan through Vault (never chat or email). Arsalan pastes the whole file into Vercel:

| Value | Goes to |
|---|---|
| The whole service account .json file | `GOOGLE_SERVICE_ACCOUNT_KEY` |
| The long id from the owner's sheet link (`/d/<id>/`) | `GOOGLE_SHEET_ID` |

3. Share the owner's sheet and every hotel's availability sheet with the key's `client_email` as **Editor**
   (bookings are written back). Remove "Anyone with the link" if it was on.
4. Without the key, "Sync now" stops with "Google key is not set in Vercel". Nothing is changed.

## 5. GitHub (private repo, Arsalan runs this)

Nothing was pushed. When ready:

```bash
cd ~/Code/dandeli-booking
gh repo view arsalan507/dandeli-booking >/dev/null 2>&1 && echo "EXISTS, stop" || \
gh repo create arsalan507/dandeli-booking --private --source . --push
gh repo view arsalan507/dandeli-booking --json visibility   # must say PRIVATE
```

## Checklist

- [ ] Supabase project ap-south-1 + 3 values + `db push`
- [ ] SMS provider for phone OTP chosen + connected
- [ ] Storage bucket `hotel-photos`
- [ ] Owner profile bootstrapped
- [ ] Vercel project in `bat19`, env vars set
- [ ] Razorpay test keys + webhook secret + webhook URL
- [ ] Google key (via Vault) + sheet id in Vercel, sheets shared with the key email only
- [ ] WhatsApp number, token, 9 templates approved
- [ ] Private GitHub repo created by Arsalan
