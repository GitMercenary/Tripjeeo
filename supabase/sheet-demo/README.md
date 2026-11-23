# Demo resort sheet (TEST DATA)

These two CSV files are the **template for the owner's Google Sheet** and the data the local demo uses.
Made-up resorts only. Never put guest names, phones or bookings in the sheet.

## Set up the real Google Sheet
1. Google Sheets → File → Import → upload `Resorts.csv` → "Insert new sheet". Rename the tab to **Resorts**.
2. Same for `Rooms.csv`, tab name **Rooms**.
3. Share → add the robot email (`client_email` in the key, see below) as **Viewer**, and set General access to
   **Restricted**. Only the website can read it now. (Without the robot key in Vercel the sheet has to be
   "Anyone with the link → Viewer" instead.)
4. Put the long id from the link in `GOOGLE_SHEET_ID` (Vercel env, or `.env.local`).
5. Open `/admin` → **Sync now**.
- Only the **Resorts** and **Rooms** tabs are read, as the text shown in the sheet. If the sheet can't be read
  (not shared with the robot, wrong id), Sync says why and nothing changes on the website.

## Columns
**Resorts**: `slug` (web address, e.g. `hornbill-river-resort`; made from the name if empty), `name`, `status` (live / hidden / draft / paused),
`area`, `address`, `description`, `lat`, `lng`, `check_in`, `check_out` (HH:MM), `amenities` (separated by `;`),
`cancellation_policy`, `house_rules`, `photos` (links separated by `|`; empty keeps the current photos), `commission_pct`,
`availability_sheet` (link to the hotel's own availability sheet; empty = the hotel keeps no sheet).

**Rooms**: `resort` (slug or name), `room`, `description`, `rooms` (how many), `max_guests`, `weekday_price`, `weekend_price`,
`extra_adult` (₹ per night), `meals`, `photos`, `sort`, `active` (yes / no).

## What Sync does
- Adds new resorts / rooms and updates changed ones, all in one go (if anything fails, nothing changes).
- A resort removed from the sheet is **hidden**, a room removed is **switched off**. Nothing is deleted, so bookings stay safe.
- Bad rows are skipped and listed in the admin.

## Hotel availability sheets
Each hotel keeps its own sheet: one tab per month ("December 2026"), one row per room, one column per night.
Template: `Availability-template.xlsx` (made-up data; it has a "How to use" tab for the hotel).
- Any text in a box = that room is taken that night (walk-in, agent, maintenance…). Empty = free.
- Row names are the room names from the Rooms tab plus a number: `Deluxe room 1`, `Deluxe room 2`…
- Boxes starting with `ONLINE` are online bookings the website wrote; Sync never counts them twice.
- Sync reads this month and the next 12, and guests see fewer free rooms on those nights. Each Sync replaces the counts,
  so clearing a box frees the room again.
- If the sheet and online bookings together need more rooms than the hotel has, the admin shows "Overbooked: …".
- Only the counts reach the website. Guest names stay in the sheet.
- Local demo: the same months as CSV in `availability/<resort slug>/<Month Year>.csv`.

### Reading the hotels' Google Sheets (private)
The hotel sheets stay private. The website reads them as a Google "robot" (service account):
1. The robot key (.json file) goes into `GOOGLE_SERVICE_ACCOUNT_KEY` in Vercel, the whole file as one value. Never commit it.
2. Each hotel: its sheet → Share → add the robot email (`client_email` in the key) as **Editor**.
3. Paste the hotel's sheet link in the Resorts tab, column `availability_sheet`, then **Sync now**.
- Only month tabs ("December 2026") for this month and the next 12 are read, by their exact names. Other tabs are never read.
- If one hotel's sheet can't be read (not shared, wrong link, Google down), that hotel keeps its last counts, the admin
  says why, and the other hotels still sync.

### Online bookings written into the hotel's sheet
- Paid online: the website writes `ONLINE · <code> · <guest> · <n> guests` in free boxes of the month tabs (the same room
  for the whole stay when it can), and one line per room in the **Bookings** tab.
- Cancelled: those boxes are cleared (even if the hotel moved them to another room) and the line moves to **Cancellations**.
  A missing Bookings / Cancellations tab is added.
- This happens a few seconds after the payment or cancel, and again on every **Sync now**, which retries anything that
  failed (sheet not shared as Editor, month tab missing, sheet full on a night). The admin lists what is still owed.
- Writing twice never writes twice: the website first looks for the booking code in the sheet.
- Only hotels with an `availability_sheet` link. No key in Vercel = nothing is written yet; it is written once the key is set.
