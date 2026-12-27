# BrickShare

A Next.js app for a private group to catalogue LEGO sets, puzzles and other sets, arrange loans and record returns. Permanent one-for-one swaps are separate from temporary loans.

See [GHCR publishing and Kubernetes deployment](deploy/README.md) for the GitHub Actions workflow, runtime configuration and cluster setup.

## Start a private group

Use Node.js 24 with npm and a native C++ build toolchain for better-sqlite3 (Python 3, make and g++ on Linux). Alternatively use Docker Compose.

```sh
cp .env.example .env
npm ci
npm run build
npm start
```

Docker users can run `docker compose up --build -d` instead of installing Node. The named volume holds SQLite data.

1. Open http://localhost:3000 in a trusted environment. The first visitor who completes registration becomes administrator. Do this before making the app reachable by others.
2. Open the account menu → User Management and choose Invite member or Create user. Use the address other members can reach when generating private links.
3. Use My Collection → Add set. Search by name, theme or set number. Select a result and choose sharing, condition and build status. Add the same set again for a separate copy.
4. Open Friends and exchange friend codes with people you know. Send a request using their code. Once they accept, Explore shows their sets marked For sharing. Only the owner can see private notes.
5. Accept requests under Requests, then mark the physical handover. Or open an available set and choose Lend set directly. Use Loans to confirm returns. Edit condition after inspecting the returned set.
6. Change your password in Settings by supplying your current and new passwords. If you forget it, use Forgot password? on the sign-in screen when email delivery is configured.

For a group deployment, run one app instance behind an HTTPS reverse proxy, set SECURE_COOKIE=1, persist data and keep backups. The app uses scrypt password hashing, 30-day revocable session cookies, and process-local rate limits. Do not expose the database directly to the internet. Use TLS for remote database connections.

## Passkeys

Set `APP_URL` to the exact public HTTPS origin, including any nonstandard port, and restart BrickShare. Local development defaults to `http://localhost:3000`. Passkeys use the hostname, so keep password access available if you move the site.

In Account → Settings → Passkeys, confirm your current password and choose Add passkey. On your next visit, choose Sign in with a passkey without entering an email. Use a device or security key that supports discoverable credentials and user verification. Demo accounts use the demo sign-in only.

Remove a lost device’s passkey in Settings. Completing a password reset revokes all passkeys and sessions. Changing your password in Settings keeps your passkeys. Pending requests expire after five minutes or a server restart.

After building, run `node tests/passkeys-browser.mjs` with Playwright Chromium or set `CHROMIUM_PATH` to a Chrome executable.

## Friends and sharing

Borrowing, direct lending, swaps and ownership transfers require an accepted friendship. Registration and administrator invitations do not create friendships. Existing deployments start with no friendships. Removing a friend hides their shared sets and photos and closes pending requests and offers between you. Existing reservations, loans and transaction history remain accessible to the people involved.

## Local development

Use `npm run dev` for a local Node.js setup. To develop in Docker with hot reload, run:

```sh
docker compose -f compose.yaml -f compose.dev.yaml up --build --watch
```

Open http://localhost:3000. Leave Compose running while you edit. Compose syncs source files into the container and Next.js applies Fast Refresh. Changes to `package.json`, `package-lock.json` or `Dockerfile` trigger an automatic rebuild. Restart the Compose command after editing `.env` to apply updated Compose environment variables.

Using the same Compose project name switches the existing service to development mode and reuses its SQLite volume. To switch back to the production build, press Ctrl+C and run `docker compose up --build -d`.

## User Management

Only administrators can manage accounts. The demo shows this page in read-only mode.

- **Invite member** lets the recipient choose their name and password. Enter an email to restrict registration to that address. Anyone with an unrestricted link can use it once. Share links privately. In Invitations, replace or revoke outstanding links. Replacing a link invalidates the previous one.
- **Create user** reserves a name and email immediately. The account stays pending until the recipient chooses a password through a single-use setup link. Setup links and invitations expire after seven days.
- **Reset password** sends a one-hour link to the account email. Password changes through recovery sign the member out of existing sessions. With no SMTP server, administrators can share setup links and generate private reset links for ordinary members. Administrator resets and self-service recovery require email delivery. Account emails are independent of activity notification preferences.
- **Make admin**, **Make member** and access changes sign the affected user out and invalidate outstanding password links. You cannot demote or disable yourself. Disabling access preserves the member's collection.

Back up the database before upgrading. The first startup migrates the existing administrator and retains invitations. Database transfers exclude sessions, invitations and password links.

## Notifications and email alerts

Use the bell to see all activity, filter unread messages, mark one or all as read and go straight to the relevant request, loan, swap or transfer. Notifications → Preferences controls email for your account and browser alerts for this browser. Browser alerts require permission, HTTPS or localhost, and a supported browser with the app open. The app checks for activity every 12 seconds and when tab visibility changes. A lender can use Loans → Lent out → Send reminder once per active loan every 24 hours.

New notifications for other members trigger individual emails when SMTP is configured. This covers requests, decisions, cancellations, reservations, loans, returns, reminders, swaps, ownership transfers and expired offers. Your own actions appear as read in your inbox and do not email you. Email includes the relevant member and set names and an authenticated activity link. It excludes private notes, user messages and attachments. Use valid, trusted account addresses. Registration does not verify mailbox ownership.

### Configure SMTP

Edit the existing .env file on the server. Keep these credentials private. The following values are examples.

```env
APP_URL=https://brickshare.example.org
SMTP_HOST=smtp.example.org
SMTP_PORT=587
SMTP_FROM=BrickShare <alerts@example.org>
SMTP_USER=alerts@example.org
SMTP_PASS=replace-with-provider-smtp-password
```

Use the HTTPS address members use to sign in, and a verified sender accepted by your mail provider. Use 587 for STARTTLS or 465 for implicit TLS. Non-loopback servers require TLS. Credentials can be omitted for a trusted passwordless relay. When using Next.js environment files, escape literal dollar signs in credentials. Do not put credentials in browser code or NEXT_PUBLIC variables.

On upgrade back up the database and run `npm ci`, `npm run build` and restart `npm start`. For Docker use `docker compose up -d --build --force-recreate`. After a configuration-only change restart the production server or recreate the container. Existing accounts have email alerts enabled by default when configured. No SMTP settings means the inbox and optional browser alerts work without email. The demo never sends emails.

A background worker inside the long-running Next.js Node server checks the database every five seconds. It sends while members are offline and retries failures after 1, 5, 30 and 120 minutes. Server logs report failures without logging message contents or credentials. The notifications table tracks queued, sent, failed and skipped delivery. Sent means that SMTP accepted the message. Delivery requires a running server, not a static export or short-lived serverless function. Historical activities are not emailed during migration. Importing a snapshot skips previously queued mail to avoid resending messages.

## Scan a barcode

Open My Collection → Add set → Scan barcode. Choose Start camera and allow camera access, choose a barcode photo, or type the number. Keep the bars upright inside the frame in good light. Camera access requires HTTPS or localhost. A phone using an HTTP LAN address can use photo or number entry instead. ZXing decodes images locally. Images from the scanner are never uploaded.

BrickShare validates retail barcode checksums, checks your collection and sets shared by friends and then queries the free UPCitemdb Explorer endpoint on the server. No API key is needed. Supported inputs include EAN-8, UPC-A, EAN-13 and GTIN-14. Leading zeroes are preserved and UPC-A can also match zero-padded EANs. A successful or empty external result is cached for an hour in the server process. The free service has a shared daily quota and shorter rate limits. If a local record lacks an external cover, BrickShare still checks providers while preserving the local title. If UPCitemdb lacks an image for a 978 or 979 ISBN, the server checks Open Library for edition details and a cover ID. Failed lookups keep the barcode for photo search or manual entry.

### Find a cover or photograph the box

Choose Add set → Add by photo or search for a cover, or use the same controls after scanning. Search group by title, brand, product reference or barcode to reuse external covers on your own items and items shared by accepted friends. Personal uploads are excluded. Selecting a result fills blank fields. Choose a type and review details before saving.

For a new item, choose Photograph or upload box and adjust the four crop edges. Saving creates the item and photo together. To use online results instead, remove the box photo after identification. Without provider keys, Find images opens Brave in another tab. You can upload a permitted image from your device.

Optional server environment variables take effect after restarting or recreating the container. Providers may charge for requests.

- `BRAVE_SEARCH_API_KEY` enables the in-app [image gallery](https://api-dashboard.search.brave.com/api-reference/images/image_search). Search online sends your query to Brave. Selecting a result stores the external URL when you save. Search selections expire after an hour or a server restart.
- `OPENAI_API_KEY` enables an explicit button to send the cropped image to OpenAI for suggested fields using gpt-4.1-mini. Keep personal details out of the crop.
- `BARCODE_LOOKUP_KEY` enables [Barcode Lookup](https://www.barcodelookup.com/api) as a final automatic fallback when earlier providers lack a cover.

Review the proposed title, brand, model, type, description and optional piece count and age before saving. Some fields are inferred from the listing. Choose Next photo when available or Skip photo. Product covers are external HTTPS links and may expire. Loading them contacts the image host. Only use photos you have permission to display. Personal photos take precedence. See https://devs.upcitemdb.com/ and https://www.upcitemdb.com/terms for provider details.

Scanning adds an independently editable item. The LEGO catalogue remains available separately for Rebrickable metadata and building instructions. Barcode search in My Collection and Explore uses the stored digits. On upgrade run npm ci and rebuild, or rebuild with Docker. Catalogue fields are added on startup.

## Puzzles and other sets

In My Collection → Add set, choose Add puzzle or Other set. Choose a type such as Board game, Model kit, Craft kit, Building set or Playset. For any other type choose Other and enter a label such as Train set. Give the item a name. Brand, product number, pieces, minimum age, theme and release year are optional. These entries do not require an API key. LEGO number and keyword searches still use the LEGO catalogue.

Set progress, sharing, completeness and any missing pieces before saving. Open a saved item to add more photos. The newest photo becomes its cover. A generic illustration appears until you upload one. Photos remain with the original owner when ownership changes.

Use the Item type filter in My Collection or Explore. Search by type, name, brand, product number, theme or owner. Stats includes a breakdown by type and counts only known piece totals. Loans, requests, swaps and transfers work across all categories. For example, a member can trade a puzzle for a LEGO set.

On upgrade, back up the database, rebuild and restart. Existing catalogue records automatically receive the LEGO type. Export and import include the new fields.

## Transfer ownership

1. In My Collection, open a set and select **Transfer ownership**. Pick a friend, add an optional message and send the transfer. No set is required in return. You can transfer a non-shareable copy, but a reservation or loan must finish first.
2. The recipient chooses **Accept transfer** or **Decline** in Requests → Incoming. Until acceptance, you retain ownership and can withdraw under Requests → Outgoing. Editing, reserving, lending, swapping or removing the copy expires the transfer.
3. Acceptance permanently moves the copy into the recipient’s collection and closes competing requests and offers. The build and condition details follow the set. Sharing resets to Not for sharing. Prior loan records, private notes and photos stay with the previous owner. Both members can see the outcome under Requests → History.

## Stats, photos and swaps

- Stats shows your set and piece totals, build progress, completeness, theme breakdown, largest set, sharing history, completed exchanges and personal photo gallery.
- Open one of your sets and choose Add photo. Each copy can hold eight JPEG, PNG or WebP photos of up to 8 MB and 50 megapixels each. Friends can view photos on sets marked For sharing. Tap a thumbnail to expand it or delete your photo. The server strips metadata and saves a resized WebP in the database. Allow at least 12 MB request bodies on the reverse proxy for base64 uploads. Removing a set deletes its photos.
- Open another member’s available set in Explore and choose Propose permanent swap. Offer one of your available sets. Both must be marked For sharing. The offer is your consent to transfer ownership if accepted. Withdraw it under Swaps → Outgoing before acceptance if you change your mind.
- The recipient can decline or review and confirm in Swaps → Incoming. Confirmation exchanges both sets immediately. Arrange physical delivery directly. Build and condition details transfer, and sharing resets to Not for sharing. Notes, photos and previous loan history do not transfer. Previous photos are accessible privately from Stats. Completed exchanges appear in Swaps → History.
- Editing, reserving, lending or removing a copy expires its pending swaps. Confirming an exchange expires competing offers and declines outstanding borrowing requests for both copies.
- When upgrading, back up your database first. Reinstall dependencies and rebuild, or rebuild the Docker image. New tables are created automatically on first use. Exports now include photos and swaps.

## Sample data

On Linux or macOS run `npm run demo` after building, with port 3000 free. This explicitly enables passwordless sample profiles and a separate data/demo.db. Switch profiles in Settings. Demo data persists and is shared between demo visitors. Never enable BRICK_DEMO on a private group deployment or enter personal data in the demo.

## Catalogue

32 starter sets include local images from Rebrickable (https://cdn.rebrickable.com/media/sets/SETNUMBER-1.jpg). Images and LEGO trademarks belong to their respective owners. This independent app is not affiliated with the LEGO Group or Rebrickable. Check provider usage and image rights before distribution or public use.

For live searches obtain a key at https://rebrickable.com/api/ and set REBRICKABLE_API_KEY in .env. Restart the server. Only the server receives the key. A search of at least two characters checks Rebrickable and stores results locally. Numeric searches use the default -1 variant unless you specify another. Remote images still require internet access. Local matches remain available during service outages. Live results usually include a release year, not an exact date or age. The administrator can use Edit catalogue details on a set to enter verified theme, minimum age and launch date for all copies. Starter dates are general release dates and may vary by market.

## Storage and transfer

The same Knex schema runs on all engines. Select one pair of environment variables. Create the empty database first for MySQL or Postgres. Tables are created automatically on first use. Use URL-encoded credentials and appropriate SSL options for your server. MySQL 8 with caching_sha2_password requires TLS or a trusted server public key.

| DATABASE_PROVIDER | Example DATABASE_URL |
| --- | --- |
| sqlite | file:./data/brickshare.db |
| mysql | mysql://user:password@host:3306/brickshare |
| postgresql | postgresql://user:password@host:5432/brickshare |

To move between providers, stop writes, back up the source, and use the commands below from the project directory with Node 24. Keep the snapshot private. It includes email addresses, notes and password hashes. Sessions and invitations are excluded.

```sh
node --env-file=.env transfer.mjs export backup.json
# Point .env at a NEW empty destination first.
node --env-file=.env transfer.mjs import backup.json
```

When using Docker, run the transfer command in a one-off service with the same environment and volume and use a mounted private path for the snapshot. Verify collection and loan counts before retiring the original database.

## Tests

- `npm test` tests SQLite in memory. Set TEST_MYSQL and TEST_POSTGRES to disposable database URLs to run on those engines. The tests create tables and insert fixtures.
- After building, run `CHROMIUM_PATH=/usr/bin/chromium node tests/browser.mjs` or install Playwright Chromium and omit CHROMIUM_PATH. This uses localhost:3137 and a separate random SQLite file under work/. It checks two isolated accounts, a mobile viewport, invitations, search, lending and password login.

- After building, run `CHROMIUM_PATH=/usr/bin/chromium node tests/scan-browser.mjs` to test camera, photo, manual entry and local reuse on port 3148 with a simulated camera and provider fixture. Set LIVE_UPC=1 to exercise the live service instead. This consumes lookup quota.

- The browser workflow uses a local SMTP test server, checks activity links, reminders and the email opt-out. The inbox tests exercise a temporary SMTP error and retry, so one simulated failure message is expected.
- After building, run `CHROMIUM_PATH=/usr/bin/chromium node tests/admin-browser.mjs` to test account management, invitations, permissions and password recovery on port 3154 with local SMTP.
