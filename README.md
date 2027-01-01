# BrickShare

A Next.js app for a private group to catalogue LEGO sets, arrange loans and record returns. Permanent one-for-one swaps are separate from temporary loans.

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
3. Use My Collection → Add set. Search by name, theme or set number. Select a result and choose sharing and build status. Add the same set again for a separate copy.
4. Open Friends and exchange friend codes with people you know. Send a request using their code. Once they accept, Explore shows their For sharing and Not for sharing sets. Only For sharing sets can be requested or lent. Hidden sets are visible only to their owner, including in activity history. Only the owner can see private notes.
5. Accept requests under Requests, then mark the physical handover. Or open an available set and choose Lend set directly. Use Loans to confirm returns. Review missing pieces after inspecting the returned set.
6. Change your password in Settings by supplying your current and new passwords. If you forget it, use Forgot password? on the sign-in screen when email delivery is configured.

For a group deployment, run one app instance behind an HTTPS reverse proxy, set SECURE_COOKIE=1, persist data and keep backups. The app uses scrypt password hashing, 30-day revocable session cookies, and process-local rate limits. Do not expose the database directly to the internet. Use TLS for remote database connections.

## Passkeys

Set `APP_URL` to the exact public HTTPS origin, including any nonstandard port, and restart BrickShare. Local development defaults to `http://localhost:3000`. Passkeys use the hostname, so keep password access available if you move the site.

In Account → Settings → Passkeys, confirm your current password and choose Add passkey. On your next visit, choose Sign in with a passkey without entering an email. Use a device or security key that supports discoverable credentials and user verification. Demo accounts use the demo sign-in only.

Remove a lost device’s passkey in Settings. Completing a password reset revokes all passkeys and sessions. Changing your password in Settings keeps your passkeys. Pending requests expire after five minutes or a server restart.

After building, run `node tests/passkeys-browser.mjs` with Playwright Chromium or set `CHROMIUM_PATH` to a Chrome executable.

## Friends and sharing

Borrowing, direct lending, swaps and ownership transfers require an accepted friendship. Registering through a new invitation automatically makes the new member and the inviter friends. Older links without a recorded inviter still work but do not create a friendship. Removing a friend hides their shared sets and photos and closes pending requests and offers between you. Existing reservations, loans and transaction history remain accessible to the people involved.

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
- For either option, send directly when SMTP is configured or generate a private link and open a draft in your email app. Review the recipient and send the draft yourself. Open invitations leave the recipient blank.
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

### Amazon SES feedback (optional)

1. Create a dedicated standard SNS topic in the SES sending region. Restrict publishing to SES for your sending identity and account. Anyone who can publish to this topic can suppress addresses. Prefer SNS signature version 2.
2. Set `SES_TOPIC_ARNS` to the full topic ARN (comma-separated for separate bounce and complaint topics). Restart the server. Leave it unset to disable the endpoint.
3. Subscribe `https://your-host/api/ses` via HTTPS with raw delivery **off**. Allow public POST requests and outbound HTTPS to the regional SNS endpoint. BrickShare verifies signed SNS messages and automatically confirms subscriptions for configured topics in commercial AWS regions.
4. Configure SES identity bounce and complaint notifications or an SES configuration set SNS event destination. For configuration sets, ensure the sending identity uses that set. Check the subscription is confirmed and test with the SES mailbox simulator.

Permanent bounces and complaints suppress future SMTP sends to each affected address, including invitations and recovery links. Queued alerts are skipped when processed. Transient bounces, deliveries and not-spam feedback leave suppression unchanged. Inbox activity and preferences are unaffected. The database table `mailSuppressions` stores the lower-case address, first reason and timestamp in Unix milliseconds. After verifying the mailbox issue is resolved and the recipient wants email, remove the matching row and check the SES suppression list. Database exports include these rows.

## Set types

Add sets by LEGO number, name or keyword. The catalogue, collections, photos, loans, offers and alerts show LEGO only. Finish any loans for other types before upgrading. Existing records for disabled types stay in the database and full backups, including their photos and history.

Each catalogue entry has a string `kind` (default `LEGO`) and a globally unique `code`. Copies reference that code. To introduce another type, use distinct catalogue codes, implement its search, validation and display, then enable its kind in `set-types.mjs`. Keep LEGO-specific metadata and instruction links scoped to LEGO.

## Transfer ownership

1. In My Collection, open a set and select **Transfer ownership**. Pick a friend, add an optional message and send the transfer. No set is required in return. You can transfer a non-shareable copy, but a reservation or loan must finish first.
2. The recipient chooses **Accept transfer** or **Decline** in Requests → Incoming. Until acceptance, you retain ownership and can withdraw under Requests → Outgoing. Editing, reserving, lending, swapping or removing the copy expires the transfer.
3. Acceptance permanently moves the copy into the recipient’s collection and closes competing requests and offers. The build and missing-piece details follow the set. Sharing resets to Not for sharing. Prior loan records, private notes and photos stay with the previous owner. Both members can see the outcome under Requests → History.

## Stats, photos and swaps

- Stats shows your set and piece totals, build progress, completeness, theme breakdown, largest set, sharing history, completed exchanges and personal photo gallery.
- Existing set photos remain available. Friends can view photos on sets marked For sharing. Tap a thumbnail to expand it or delete your photo. Removing a set deletes its photos.
- Open another member’s available set in Explore and choose Propose permanent swap. Offer one of your available sets. Both must be marked For sharing. The offer is your consent to transfer ownership if accepted. Withdraw it under Swaps → Outgoing before acceptance if you change your mind.
- The recipient can decline or review and confirm in Swaps → Incoming. Confirmation exchanges both sets immediately. Arrange physical delivery directly. Build and missing-piece details transfer, and sharing resets to Not for sharing. Notes, photos and previous loan history do not transfer. Previous photos are accessible privately from Stats. Completed exchanges appear in Swaps → History.
- Editing, reserving, lending or removing a copy expires its pending swaps. Confirming an exchange expires competing offers and declines outstanding borrowing requests for both copies.
- When upgrading, back up your database first. Reinstall dependencies and rebuild, or rebuild the Docker image. New tables are created automatically on first use. Exports now include photos and swaps.

## Sample data

On Linux or macOS run `npm run demo` after building, with port 3000 free. This explicitly enables passwordless sample profiles and a separate data/demo.db. Switch profiles in Settings. Demo data persists and is shared between demo visitors. Never enable BRICK_DEMO on a private group deployment or enter personal data in the demo.

## Catalogue

32 starter sets include local images from Rebrickable (https://cdn.rebrickable.com/media/sets/SETNUMBER-1.jpg). Images and LEGO trademarks belong to their respective owners. This independent app is not affiliated with the LEGO Group or Rebrickable. Check provider usage and image rights before distribution or public use.

### Parts and catalogue updates

Administrators can browse **Account → Catalogue** at `/catalogue`. Search Sets, Parts and Minifigures. Each tab’s header shows catalogue-wide totals. The result count below changes with search and filters. Select **Filters** to narrow sets by theme, release year and piece count, or parts by colour and related parts. Minifigures can be filtered by their piece count, number of set appearances and the theme and release year of a set containing them. **Clear filters** keeps the search text. Set and part cards link directly to pages such as `/catalogue/sets/21338-1` and `/catalogue/parts/3001`. Part details list alternates, available colours and sets containing that exact part number. Quantities combine all colours and include components of minifigures and bundled sets. Sets containing only spare copies appear under **Spare only**. Existing inventories are indexed locally the first time a part is opened. Open a set to explore its parts, spares and figures, a part to compare variants and colours, or a minifigure to see which sets include it. The browser reads the current import and does not change personal collections. The old `/inventory-refresh` path redirects here.

Open **Account → Catalogue → Inventory refresh → Refresh inventory** as an administrator after setup and periodically for new releases. The server reads the [Rebrickable downloads](https://rebrickable.com/downloads/) from cdn.rebrickable.com. No API key is needed. Keep the server running until the status shows the imported set count. The job needs temporary disk space and room for both the previous and new inventories. It adds new catalogue records and preserves existing catalogue details including administrator edits. Set search runs against the local database. Remote pictures still require internet access.

Choose **View minifigures** in set details to see minifigure pictures, names, numbers, piece counts and quantities when listed. Refresh inventory once after upgrading to populate these details.

Open a copy in **My Collection → View parts**. Search by number, name or colour. Use + and − to record missing quantities, including absent spares. The complete/incomplete indicator follows those quantities. Upgrading discards old free-text condition notes and resets copies without tracked shortages to complete. Private notes are preserved. Changing missing pieces closes pending swap and transfer offers.

Select **Missing → Find spares** on a part to check other copies you own. The search starts with exact part and colour IDs. It excludes spares already marked missing. Run **Refresh inventory** after upgrading to import part relationships.

Choose **Similar** for nearby colours with matching transparency or **Any colour** to ignore colour. Similarity uses a distance of at most 65 in 8-bit RGB space, an approximation that can differ from Rebrickable. Independently enable prints and patterns, mould variations or alternate parts. Check compatibility before building. The search follows at most one alternate link because substitutions may depend on the build.

Use **Attach** on a suggested spare or open **Other catalogue options** to save a reference even when you own no matching spare. Each missing entry can have one reference. Replace or remove it at any time. It survives catalogue refreshes and clears when the missing quantity reaches zero. Attaching leaves the original missing and does not consume or reserve a spare.

The importer uses the highest inventory version for each set and expands minifigures and nested sets. A refresh keeps missing entries even if they disappear from the new inventory. Portable exports include per-copy records. Run Refresh inventory again after restoring a portable export to rebuild the parts cache.


## Storage and transfer

The same Knex schema runs on all engines. Select one pair of environment variables. Create the empty database first for MySQL or Postgres. Knex migrations run before the server starts. Use URL-encoded credentials and appropriate SSL options for your server. MySQL 8 with caching_sha2_password requires TLS or a trusted server public key.

| DATABASE_PROVIDER | Example DATABASE_URL |
| --- | --- |
| sqlite | file:./data/brickshare.db |
| mysql | mysql://user:password@host:3306/brickshare |
| postgresql | postgresql://user:password@host:5432/brickshare |

### Database migrations

Run commands from the project root. Back up the database and stop writers before upgrading. The first migration creates a new database schema or upgrades an existing BrickShare schema in place. It preserves existing accounts and invitations and applies the legacy data conversions described above. No manual baseline or history edits are required.

`npm run dev`, `npm start` and `npm run demo` apply pending migrations and seed missing starter catalogue entries before launching Next.js. Startup stops on failure. Docker Compose uses the same hooks. Only demo mode seeds sample accounts, in the separate demo database. Building alone does not migrate anything.

For a separate production deployment step, use the new release with the same database settings as the server. After installing dependencies and building, run:

```sh
npm run db:status
npm run db:migrate
npm run db:seed
npm start
```

The startup check can safely repeat these steps. If launching Next.js directly, run the migration and seed commands first. Database commands use Next.js production environment files by default. Add `-- --dev` to status, migrate, seed or rollback for development environment files. Explicit environment variables take precedence. Check the target database before making changes.

| Command | Purpose |
| --- | --- |
| `npm run db:status` | List applied and pending migrations. Knex creates its tracking tables on first use. |
| `npm run db:migrate` | Apply pending schema changes and one-time data conversions. |
| `npm run db:seed` | Insert missing starter entries without overwriting existing catalogue data. |
| `npm run db:make -- add_feature` | Generate a timestamped ES module in `migrations/`. |
| `npm run db:rollback` | Undo the latest batch using its down functions. The initial baseline refuses rollback to protect existing data. |

For Compose, use `docker compose exec brickshare npm run db:status` to inspect a running service. To migrate offline, stop the service, build the new image and run `docker compose run --rm brickshare npm run db:migrate` before starting it again.

For schema changes, generate a migration, implement `up` and a safe `down`, and commit the file. Keep applied migrations unchanged. Test both a fresh database and an upgrade. Restart the dev server after adding migrations or migrate explicitly. Before rolling back, stop the app and take a backup. Use a compatible release when restarting or startup will reapply pending migrations. Restore the backup for irreversible changes.

### Database transfer

Transfer commands also migrate and seed the selected database. Knex migration history stays local to each database.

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


- The browser workflow uses a local SMTP test server, checks activity links, reminders and the email opt-out. The inbox tests exercise a temporary SMTP error and retry, so one simulated failure message is expected.
- After building, run `CHROMIUM_PATH=/usr/bin/chromium node tests/admin-browser.mjs` to test account management, invitations, permissions and password recovery on port 3154 with local SMTP.

### Relational inventory storage

Back up the database before applying migration 002. It moves missing pieces and substitutions into `copy_shortages` and retains per-piece display details for parts that later disappear. Portable exports still use the version 1 format. Restoring the backup is required to roll back this migration.

Migration 006 removes the legacy tables `inventories` and `partUsage` and columns `imports.matching` and `copies.shortages`. Back up the database and stop all older application instances before migrating. Restore the backup to roll back. A database with a published relational inventory needs no reimport. If the published inventory is still compressed, finish **Account → Catalogue → Inventory refresh → Refresh inventory** on the previous release (migrations 001–005) first. The migration stops for an unfinished import, an incomplete published batch or conflicting shortage records. New installations can refresh after startup.

A refresh stages the source CSV rows in `rb_*` tables, keeps all inventory versions and builds `set_parts` and `set_minifigs` from the latest versions. The importer also keeps one image per part and colour in `rb_variants`. The previous batch is cleared after publication. Allow disk space for both batches, their indexes and the temporary SQLite database.

Scope queries to the published batch, including when joining reference tables. For example, to find sets with a spare red 3001 brick, run

```sql
SELECT p.set_num, p.quantity
FROM set_parts p
JOIN imports i ON i.batch = p.batch
WHERE p.part_num = '3001' AND p.color_id = 4 AND p.is_spare = TRUE;
```

### Monitoring database performance

Open **Account → Database status** as an administrator outside demo mode. The connection check times a version lookup. Use **Performance** to inspect actual queries. It refreshes every 30 seconds while the page is visible. The page’s Refresh button also reloads storage details, connection counts and query plans.

Select 15 minutes, 1 hour, 24 hours or 7 days. Switch the chart between estimated P95, queries per second and slow query counts. Select a bar to see its time and value. Rates average over the selected interval, including idle minutes and time before monitoring started. The current minute is partial.

- Query durations cover Knex statement execution through response processing. Pool acquisition time is measured separately. Durations exclude network time to the browser. Each operation includes the session lookup and other queries made by that request.
- P95 uses a timing histogram with eight buckets per doubling of duration. Slow queries take at least 100 ms by default. Set `DB_SLOW_MS` to a positive millisecond value and restart the server (recreate the container for Compose). Changes affect new measurements only.
- Dashboard checks and metric writes are excluded. Imports and background jobs have separate rows and do not affect interactive totals. SQLite locks count failed busy or locked operations.
- The server saves completed minutes to `database_metrics` once per minute and expires them after seven days. Restarting can discard unsaved minutes. The metrics contain counters and timing distributions by fixed operation label. SQL, parameters, request bodies, member identifiers and error text are excluded. Portable collection exports omit monitoring history.
- SQLite diagnostics include reusable space inside the file, journal mode, page size and example query plans. After a successful inventory refresh, BrickShare runs `PRAGMA optimize` and records the check time. SQLite decides whether statistics need updating. Import timing ends when the new catalogue is published, before cleanup.
