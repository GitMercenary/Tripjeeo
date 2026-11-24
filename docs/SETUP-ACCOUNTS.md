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

3. Create + get approval for templates named in `src/lib/whatsapp.ts`: `booking_confirmed_guest`, `booking_new_reception`, `booking_new_owner`, `needs_attention_owner`, `car_request_owner`. Until the env vars exist, messages are only logged.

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
- [ ] WhatsApp number, token, 5 templates approved
- [ ] Private GitHub repo created by Arsalan
