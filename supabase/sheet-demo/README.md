# Demo resort sheet (TEST DATA)

These two CSV files are the **template for the owner's Google Sheet** and the data the local demo uses.
Made-up resorts only. Never put guest names, phones or bookings in the sheet.

## Set up the real Google Sheet
1. Google Sheets → File → Import → upload `Resorts.csv` → "Insert new sheet". Rename the tab to **Resorts**.
2. Same for `Rooms.csv`, tab name **Rooms**.
3. Share → General access → **Anyone with the link → Viewer**.
4. Put the long id from the link in `GOOGLE_SHEET_ID` (Vercel env, or `.env.local`).
5. Open `/admin` → **Sync now**.

## Columns
**Resorts**: `slug` (web address, e.g. `hornbill-river-resort`; made from the name if empty), `name`, `status` (live / hidden / draft / paused),
`area`, `address`, `description`, `lat`, `lng`, `check_in`, `check_out` (HH:MM), `amenities` (separated by `;`),
`cancellation_policy`, `house_rules`, `photos` (links separated by `|`; empty keeps the current photos), `commission_pct`.

**Rooms**: `resort` (slug or name), `room`, `description`, `rooms` (how many), `max_guests`, `weekday_price`, `weekend_price`,
`extra_adult` (₹ per night), `meals`, `photos`, `sort`, `active` (yes / no).

## What Sync does
- Adds new resorts / rooms and updates changed ones, all in one go (if anything fails, nothing changes).
- A resort removed from the sheet is **hidden**, a room removed is **switched off**. Nothing is deleted, so bookings stay safe.
- Bad rows are skipped and listed in the admin.
