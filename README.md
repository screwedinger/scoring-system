# Headrush Quiz Scorer

A keyboard-operated Pounce & Bounce console for 8–10 teams. The local quizmaster and projector work offline. Online rooms add host-approved contestant phones and a read-only projector backed by Neon Postgres.

## Run locally

Use Node 24 and `npm ci`, then `npm run dev`. Open `/` for the offline console. For an offline reload, open the production build once on localhost or HTTPS with `npm run build && npm run preview`. The service worker caches the UI. Quiz data stays in this browser. Older Zustand saves migrate on first use.

## Online rooms

1. Copy `.env.example` to `.env.local` and set the server-only `DATABASE_URL` to your Neon connection string. The dedicated project for this rebuild is **headrush-scorer**.
2. Run `npm run migrate` against that database. The migration is safe to repeat.
3. Open `/host`, choose the number of seats and create a room. Open its Room panel to share the QR code, approve phones, or replace a team's submitting phone. Keep the host browser profile for access.
4. Use an HTTPS URL reachable by the phones. A QR pointing to localhost only works on the host computer. Contestants use `/join/:code`, with approval and receipts restored at `/play/:code`. The projector opens at `/display/:code`. Reveal standings from Setup.
5. On Vercel, configure the same server-side database variable, run the migration once, and build with `npm run build`. The repository includes the API entry point and SPA rewrites.

During a connectivity interruption, open the Room panel **between questions**, switch to manual play and collect paper pounces. Keep using the same host tab. When connected, finish the manual question and sync. The server replays the journal in a transaction and remembers the batch ID for retries. A competing room revision blocks sync and keeps the local journal available for review and export.

## Operate the console

Enter activates the primary phase action. Space starts or pauses/resumes the timer. Digits 1–9 select the corresponding seats and 0 selects seat 10. During review a digit toggles that team's pounce grade. Unmarked pounces earn +15, incorrect pounces −10. Bounce selections split +10, +5 each, or +3.3 each. Edit a selected seat's amount for a custom split. Review shows the combined awards before a single commit.

The team menu provides naming, active status, direct turn and manual adjustments. Use Question history → Correct question to attach a ruling to an earlier question. Setup includes round switching, batch special rounds and quiz details. CSV and JSON downloads are available during play.

## Verification

Run `npm run build`, `npm run lint` and `npm test`. With a migrated **test database** and Google Chrome installed, run `npm run test:e2e`. The browser suite creates test rooms. Set `CHROME_CHANNEL` to select another installed Playwright Chromium channel.

The API serializes writes per room, checks host and phone credentials, and uses a unique receipt per room, question and team. Clients poll role-specific snapshots and render countdowns locally. A successful pounce is acknowledged directly by the submitting request.
