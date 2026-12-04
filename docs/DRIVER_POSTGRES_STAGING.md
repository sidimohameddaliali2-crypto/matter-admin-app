# PostgreSQL driver staging: deployment candidate

This is a fresh, driver-only staging API. It does not convert the full MATTER
application to PostgreSQL and does not recover records from the destroyed Droplet.
Production `server.js`, its dependencies, the client and the production deployment
workflow are unchanged. Deploy this entrypoint only on `matterapp-staging`
(`157.230.19.138`), behind `https://staging.matterapp.online`.

## Architecture and boundaries

- The independent ESM package is `server/staging-postgres`; Node 24 is the tested
  server runtime. It has its own lockfile and loads only its own private `.env`.
  Installing the legacy `server/package.json` is unnecessary for this entrypoint.
- Express and authenticated Socket.IO bind to `127.0.0.1:5000`. Nginx supplies
  HTTPS. One API process, a pool of five PostgreSQL connections, statement/lock
  timeouts and a serialized staging business transaction keep contention bounded.
- PostgreSQL is the existing shared DigitalOcean cluster, but this API can select
  only `matter_staging` as `matter_staging_app`. Cloud connections require the
  exact approved hostname, port 25060 and verified CA/TLS. Admin migrations use
  `doadmin` interactively; its password is never saved by the scripts.
  Each new staging runtime/migration connection explicitly requests
  `synchronous_commit=on`, including when the server or role default is `off`.
  This is session-only; no shared-cluster, role or database default is changed.
  Startup still refuses asynchronous commits or disabled `fsync`, and the schema
  migration also requests synchronous commits within its own transaction.
- New tables have the `driver_staging_` prefix. Users, deliveries and bags use
  relational identities, foreign keys, indexes and JSONB business documents.
  Actions, reviews, original capture events and original JPEG evidence have
  insert-only privileges and mutation-rejecting triggers. This is deliberately
  smaller than the full relational migration described in `POSTGRES_MIGRATION_PLAN.md`.
- Delivery, custody and review mutations commit atomically before acknowledgement.
  Explicit action IDs are account-scoped; reusing an ID with changed data conflicts.
  Native capture ACKs follow synchronous commits and stored identity/hash readback.
  Capture ACKs mean evidence storage, never delivery completion.
- Business bag/proof policies are pinned pure snapshots from backend PR #259,
  commit `7408d41ef7a5d9965e49f953334b939e5bc09a84`; original capture validation
  starts from staging commit `0908e58433e4f0d2fb6d3ce1756fb3f19a04018b`.
  The adapters do not import Mongoose, production routes or background jobs.
- Food delivery can finish with an immutable bag review. A disputed collection
  remains open with its photo saved. A corrected physical scan can complete that
  collection with the original photo. A driver return does not make a bag available:
  warehouse receipt, inspection and release remain distinct steps.
- MongoDB, Redis, scheduled imports, Customer Service, menus, partner/member
  portals, push delivery and external integrations are absent. There is no web UI.
  Supplying integration credentials or alternate database connection settings fails
  startup. Use only synthetic customers, deliveries, photos and labels here.

The database cluster still shares CPU, storage and failure risk with production.
The staging role's previously checked lack of access to other databases' application
objects is not a permanent guarantee about future grants. Do not run load tests,
bulk imports, cluster-wide role changes or restore drills against this shared cluster.
Use separate disposable databases/containers for destructive tests.

## Evidence, offline replay and limits

`POST /api/driver-events/batch` preserves original metadata. The subsequent
`PUT /api/driver-events/photos/:photoId` validates the event, account, assigned
delivery, byte count, MD5 and optional SHA-256; it stores unchanged private JPEG
bytes (maximum 750000 bytes). An unavailable GPS fix cannot contain live coordinates.
Capture timestamps, accuracy and unavailable/freshness claims remain client evidence;
the server does not invent a fix or certify the phone's physical location.

Legacy `POST /api/upload/delivery-photo` accepts multipart `image`, maximum 10 MiB,
with an image-type/pixel limit. It keeps original bytes. Prefer a stable `X-Photo-Id`
or `Idempotency-Key`; the managed mobile `timestamp-random.jpg` basename also acts
as an account-scoped retry identity. Different capture IDs remain separate even
when their image bytes are identical. A changed image under the same ID conflicts.
Generic filenames without a stable ID create separate uploads on every retry.
These synthetic preview URLs are public opaque URLs for current mobile compatibility;
private capture-ledger bytes are never served by that route. Do not put real customer
photos into this staging service. There is no automatic evidence deletion or quota
cleanup: monitor DB size and keep the campaign small.

Completion preserves the original photo association, shutter time and existing
capture metadata. A completed delivery cannot replace or retimestamp its photo.
Existing mobile PR #2/#4 shapes are supported, including retained collection reviews
and camera proof linkage. Compatibility is server-tested; neither PR is installed
or physically requalified by this backend change.

For exact action replay, clients must retain the same `Idempotency-Key` (or completion
`proof.clientEventId`) with their original payload. Legacy completion payload hashes
are deduplicated. Timestamp-less legacy status changes use conditional current state;
they cannot distinguish every delayed intent across later fail/retry cycles. Integrate
stable action IDs into every mobile queue before claiming exactly-once business effects.
The mobile SQLite queue, upgrade/account recovery and full-shift performance still
need their own staging APK tests.

## Reliability corrections — candidate 2026-12-03

The follow-up candidate addresses the three failures below. Production entrypoints,
dependencies, workflows, data and deployed apps remain unchanged.

- Mobile keeps an account-scoped, bounded saved route and shows when it is using
  saved data. Pending actions are reapplied after cold start. A late response from
  another session cannot overwrite the current route. Acknowledged statuses are
  saved before queue/photo cleanup so an interrupted refresh cannot put completed
  stops back into pending.
- A single foreground replay worker reacts to connectivity, app foregrounding and
  newly queued work. It serializes replay, backs off transient errors, stops timers
  when offline/backgrounded/idle, and retains disputed or rejected actions. This
  is not qualification of Android background scheduling or shift tracking.
- The staging API stores missing capture time as `photoCapturedAt:null` with
  `photoCaptureTimeStatus:"unavailable"`. Supplied clocks are labelled
  `camera_reported` or `client_reported`; old clocks without a provenance marker
  remain `legacy_unverified` in inspection. Receipt/submission timestamps remain
  separate. A replacement image cannot inherit the previous image's clock or GPS.
  Existing original photos, receipts and proof are not rewritten.

The local isolated PostgreSQL regression suite passes **59 checks, zero failures,
zero skipped**. APK construction and the live repeat are separate gates; do not
count the original campaign below as a pass for this candidate.

For a repeat on the same Dubai day, create a new synthetic campaign as `matter`
on the staging Droplet after deploying the candidate:

```sh
cd /home/matter/matter-staging/server/staging-postgres
npm run db:seed-today -- --campaign reliability-r1
npm run --silent db:inspect-today -- --campaign reliability-r1
```

The campaign adds three distinct stops without resetting the earlier campaign,
accounts, evidence or bag custody. Repeating the same named campaign preserves its
state. Names contain `reliability-r1` for search in the staging app. No database
migration or new server dependency is required for these corrections.

## Android staging integration — 2026-12-03

**Result: not ready for a driver pilot.** These are functional checks of the
PR #2/#4 staging APK on Pixel_6 / Android 16, emulator-5580, against the
replacement staging service. Production was not deployed or changed. App source
was not changed during this test run.

- Mobile source: `5a2ed50ad6d6890c36d597c70d670cce49a1f4bf`, containing PR #2
  head `4e75417` and PR #4 head `efea826`.
- Package `com.matterapp.online.staging.pr2pr4`, version code `1002004`.
- APK SHA-256: `db005b9e9439917c72504af4f2df49f577f1703a5f122639c667b1b1c48e505d`.
- Server fixture helper: `f5cb167`; synthetic driver
  `driver.staging@matter.com`, ID `111111111111111111111111`.
- Connectivity loss was verified with no active Android default network and
  `Network is unreachable`. Only the emulator's networking was changed.

| Check | Observed result |
| --- | --- |
| HTTPS health / PostgreSQL connection | PASS; staging environment, external jobs disabled |
| Today's synthetic assignments | PASS; two food deliveries and one collection |
| Photo capture with gallery/audio access declined | PASS for saving a synthetic JPEG; not camera-quality qualification |
| Accepted photo draft through offline force-stop/relaunch | PASS after reconnecting and reloading the stop; no retake needed |
| Delivery list after offline cold start | FAIL; empty list, zero counters and `Unable to load deliveries`, despite assigned stops |
| Offline completion and queued photo through a second force-stop/relaunch | PASS for retained queue and subsequent upload through refresh |
| Reconnect without refresh/focus change | FAIL for automatic recovery; pending warning remained while connected; refresh started replay |
| Food completion after replay / second online completion | PASS; both server records delivered; one terminal timeline entry and one action receipt each |
| Photo account and delivery association | PASS in supplied read-only staging inspection for all three uploads |
| Downloaded synthetic JPEG integrity | PASS; all three downloaded SHA-256 values matched recomputed/stored server hashes |
| Original handset JPEG versus upload | NOT PROVEN; no private device file/hash was extracted before cleanup |
| Camera shutter time and bound handset fix | NOT QUALIFIED on this emulator path; all three cameraBinding, photoEvidence, location and handsetFix values were null |
| Missing capture clock handled honestly | FAIL; staging `business.js` substitutes server receipt time into photoCapturedAt |
| Disputed collection with typed unknown synthetic bag | PASS; server retained original photo and one review action, assigned status, zero terminal timeline entries |
| Corrected physical QR collection | BLOCKED; emulator virtual scene/black-preview and Android input issues; collection intentionally left open |
| Offline bag return | INCOMPLETE; Android input stalled before a successful save could be verified |
| Duplicate effects under deliberate concurrent/repeated mutation | NOT RETESTED live; local API suite covers this; live count of one is not a concurrency proof |
| Account switch, pending-evidence upgrade, real GPS, screen-off tracking, full shift performance and fleet compatibility | NOT QUALIFIED by this emulator run |

The server output was supplied by the operator using the read-only
`npm run --silent db:inspect-today` helper. It reported:

| Synthetic stop | ID | Status | JPEG bytes | SHA-256 |
| --- | --- | --- | ---: | --- |
| OFFLINE PHOTO | `5cfd60322b3ac6c6091e9f7f` | delivered | 11701 | `bf4c083dd7194aa432e61ba6780ff4e18e52e92eb5ca7a6817e6bb3641b076ce` |
| PHOTO CLOCK | `9e2b25df771c43516c502a35` | delivered | 11863 | `7a5e743febebc181622d7f845e0abe9a2c717055c053124e47be69306f85e4d2` |
| COLLECTION REVIEW | `57095c02e7b73651be0188f9` | assigned | 11791 | `2fe68efccc47a54cf003d1dbee3a57c3f2c32600988d535ffe984b5e04f64cb5` |

The stored JPEGs are black emulator test frames with a yellow device timestamp,
not the room shown by the virtual camera preview. This is expected Expo simulator
behavior: installed `expo-camera/android/src/main/java/expo/modules/camera/CameraViewModule.kt`
calls `generateSimulatorPhoto(view.width, view.height)` when
`EmulatorUtilities.isRunningOnEmulator()` is true. Its helper generates a black
bitmap and draws the date in yellow. Downloads are 720 x 1600; the two inspected
JPEGs have no EXIF. Do not classify these as a camera-rendering defect or a pass for
physical GPS binding. The emulator exercises the missing-EXIF path, not the actual
phone capture pipeline; a physical-camera retest is required.

The offline JPEG displays `03.12.26 13:22:12`, while staging stores
`photoCapturedAt = receivedAt = 2026-12-03T09:29:18.301Z` and the original
submission timestamp `2026-12-03T09:26:41.300Z`. The server field therefore
cannot substantiate capture time. Mobile `cameraProof.js` returns empty evidence
when the original camera EXIF clock is unavailable; the staging completion code
then uses `raw.photoCapturedAt || previous.photoCapturedAt || now`. Preserve
unknown capture time explicitly instead of relabelling receipt time. Do not
rewrite the existing test evidence to infer a shutter time from the watermark.

Required follow-up before a pilot: account-scoped persistent delivery snapshots
for offline cold starts; a bounded connectivity-triggered replay worker; honest
unknown capture-time/GPS metadata; physical-camera/QR retest; and pending-evidence
upgrade/reboot, account-isolation and full-shift tests on actual fleet phones.
The PR #2/#4 APK does not by itself qualify the separate native shift-tracking
implementation from the earlier Samsung test campaign.

The emulator later stalled on Android input. A reboot followed by a cold start
retained the package and launched its activity, but Android showed
`System UI isn't responding` and a working online/review screen could not be
verified. The emulator was stopped cleanly through its console; no app-data clear,
uninstall, AVD wipe or staging reset was performed. Do not count reboot recovery,
scanner correction or bag return as passed from that interrupted sequence. The
unsaved bag-return form was never confirmed as submitted. Latest verified server
state remains two delivered food stops and one assigned collection with saved
review/photo evidence.

Local observations and screenshots from this campaign are in the ignored
`tmp/staging-emulator/` directory. Temporary QR tooling and emulator helper scripts
are test tooling only; they are not runtime dependencies or production changes.

## Measured local checks — 2026-12-02

All data below came from disposable local fixtures, not the DigitalOcean cluster.

| Check | Result |
| --- | --- |
| Windows Node 22.20.0, PostgreSQL 18.7 | 54 passed, 0 failed, 0 skipped; 12.19 s |
| Linux Node 24.23.0, PostgreSQL 18.7 | 54 passed, 0 failed, 0 skipped; 7.14 s test execution |
| Session durability fix, Linux Node 24.23.0/PostgreSQL 18.7 | 56 passed, 0 failed, 0 skipped; 7.73 s; asynchronous-default reproduction included |
| Real `main.js` startup and HTTP health | Passed |
| Authenticated Socket.IO and invalid-token rejection | Passed |
| API/pool restart and queued evidence replay | Passed |
| PostgreSQL 18 custom-format backup restored to separate instance | All rows and original bytes matched across 8 data tables |
| Source and restored database container restart | Recovery comparison and runtime startup passed again |
| Original native JPEG SHA-256 after restore | `22c507790d05e49a2364addbdf68de49da56bf91a4103babbdb6c56a5e9cc860` |
| Restored action/evidence receipts | Duplicate photo and completion ACKs reused; no extra action |
| Separate staging lockfile dependency audit | 0 known vulnerabilities |
| Supplied Nginx staging configuration | Disposable-container `nginx -t` passed; real Droplet configuration remains a deployment check |

The suite also covers login/password recovery, account isolation, concurrent duplicate
completion, retained original proof, manual/unknown bag review, corrected collection,
physical custody through warehouse release, stale location suppression, malformed and
oversized uploads, schema checksums and refusal of administrative runtime access.
Injected database write failures also produce retryable evidence without false ACKs
and roll back delivery, bag custody, photo binding and action receipts together.

The CI workflow `driver-postgres-staging.yml` repeats tests and disposable restore on
Linux Node 24/PostgreSQL 18. It contains fixture credentials only and has no deployment
step or production secrets. Test runtimes are small functional fixtures, not an 8–9 hour
performance or fleet reliability result.

The test checks live under `checks/` with an explicit package command so the legacy
parent server's automatic test discovery does not import this package or run fixture
reset/recovery scripts. Installing/testing the full production package is unnecessary.

## Deploy on the replacement staging Droplet

Run commands one at a time. Stop on any unexpected hostname, Git failure, failed
install/migration/health check or non-staging identity. Do not use the production shell.

### 1. Verify host and fetch the separate staging branch

As `matter`, first run:

```sh
whoami
hostname
cd /home/matter/matter-staging
git status --short
```

Expect `matter`, `matterapp-staging` and no tracked edits. Fetch the published candidate:

```sh
git fetch origin codex/driver-postgres-staging
git switch --track -c codex/driver-postgres-staging origin/codex/driver-postgres-staging
git log -1 --oneline
```

If the branch already exists, use `git switch codex/driver-postgres-staging`, then
`git pull --ff-only origin codex/driver-postgres-staging`. Verify the commit against
the reviewed PR before continuing. Do not merge `main` or invoke the production workflow.

```sh
cd /home/matter/matter-staging/server/staging-postgres
node --version
command -v node
npm ci --ignore-scripts --omit=dev --no-fund
npm audit --omit=dev --audit-level=high
node -e "import('sharp').then(m => console.log('Sharp loaded:', m.default.versions.sharp))"
```

Expect Node 24, `/usr/bin/node`, a successful install/audit and Sharp loading. If Node
is elsewhere, adjust the staging service's `ExecStart` to the verified absolute path.

### 2. Configure private staging credentials

The DigitalOcean trusted-source list must retain production and include this staging
Droplet. The cluster CA is already at `/home/matter/.postgresql/matter-staging-ca.crt`.
Keep its directory mode 700 and file mode 600; do not disable certificate checks.

```sh
node configure.js
stat -c '%a %n' .env
```

Enter only the `matter_staging_app` password in the hidden terminal prompt. The script
requires the staging hostname/user, creates its own `.env` with mode 600 and refuses
to overwrite an existing file. It generates a separate JWT secret. The password value
is base64 encoded to preserve special characters; this is not encryption. File access
is the protection. Never paste this file or a database password into chat/GitHub.
Do not copy a production `.env`, `DATABASE_URL` or integration credentials here.

### 3. Apply the explicit staging schema and seed synthetic records

```sh
npm run db:migrate
```

Enter `doadmin`'s password in the hidden prompt. The migration checks the exact DB/user,
refuses a nonempty unexpected `public` schema, runs one guarded transaction and records
version 1 with a normalized schema checksum. It creates only staging-prefixed objects
inside `matter_staging`. Repeating the identical migration verifies it without resetting
data. The app itself cannot create schema objects or run this migration.

If an older build reports `Durable commits are required`, update the staging branch
to include the session durability fix before retrying. A role/database/server default
of `off` is overridden only on this API's own connections, using PostgreSQL
[connection options](https://www.postgresql.org/docs/18/libpq-connect.html#LIBPQ-CONNECT-OPTIONS).
Do not change shared cluster, database or role defaults, or remove the durability checks.
That error is raised before the migration's table-creation transaction begins.

```sh
npm run db:seed
```

Set new synthetic driver/admin passwords in the hidden prompts (12–72 UTF-8 bytes).
This creates `driver.staging@matter.com`, `other.staging@matter.com` and
`admin.staging@matter.com`, three synthetic stops and three test bags. The two driver
fixture accounts initially share the driver fixture password. Repeat seeding preserves
existing accounts/passwords, completed stops, custody and evidence; it never resets them.
Create further synthetic deliveries through the admin API with a fresh stable
`Idempotency-Key`. No production rows are copied.

### 4. Install the staging service

The supplied service is for this Droplet only. In its **root console**, verify
`hostname` is `matterapp-staging`, then:

```sh
test "$(hostname)" = matterapp-staging
install -m 0644 /home/matter/matter-staging/server/staging-postgres/deploy/matter-staging-api.service /etc/systemd/system/matter-staging-api.service
systemd-analyze verify /etc/systemd/system/matter-staging-api.service
systemctl daemon-reload
systemctl enable --now matter-staging-api
systemctl status matter-staging-api --no-pager
curl -fsS http://127.0.0.1:5000/api/health
```

Stop if the hostname test fails. Do not run this block in the production console.
The one-process unit limits memory to 768 MiB, Node heap to 384 MiB, CPU to one core
and files to 1024; it restarts failures with a limit. These are initial staging limits,
not measured full-shift capacity. It writes no local photo files. Do not run a second
PM2 instance on the same port.

Expected health fields: `success:true`, `database:"connected"`,
`environment:"staging-postgres"`, `databaseEngine:"postgresql"`,
`driverCaptureEnabled:true`, `websiteEnabled:false`, `backgroundJobsEnabled:false`.

### 5. Wire only the staging hostname and HTTPS

Set only the DNS **A record `staging`** to `157.230.19.138`. Check any existing staging
AAAA record also reaches this Droplet or remove only that stale staging record. Leave
the root domain, production records and production Nginx untouched.

On the verified staging Droplet's root console:

```sh
install -m 0644 /home/matter/matter-staging/server/staging-postgres/deploy/nginx-staging.conf /etc/nginx/sites-available/matter-staging
ln -s /etc/nginx/sites-available/matter-staging /etc/nginx/sites-enabled/matter-staging
nginx -t
systemctl reload nginx
```

If the link already exists, inspect its target; do not overwrite an unrelated site.
Stop on an Nginx test failure. After DNS resolves correctly, install Certbot if absent
and request only the staging certificate:

```sh
apt-get install -y certbot python3-certbot-nginx
certbot --nginx -d staging.matterapp.online --redirect
curl -fsS https://staging.matterapp.online/api/health
certbot renew --dry-run
```

Do not log in or send a test password over HTTP. Port 5000 remains closed publicly;
only SSH, HTTP redirect and HTTPS need inbound access. Verify the certificate in the
browser and the exact public health response before using the mobile app.

### 6. Verify deployment and qualify the phone

Record the commit, schema checksum, service status and health JSON. Use the new staging
password only on the handset or a private interactive sign-in tool. Check driver login,
the synthetic assigned stop, an offline photo, app restart, reconnect without manual retry,
completion, corrected scan review, offline return and account recovery. Recheck stored
bytes/metadata and movement counts on PostgreSQL. Do not reuse old test credentials,
old capture receipts or a production APK configuration as proof of this deployment.

Deploy/HTTPS/real cloud TLS, a new identifiable APK, actual USB-phone end-to-end checks,
moving and screen-off GPS, Android 14/15/16 and OEM coverage, low-storage/battery and a
realistic 8–9 hour staff route test remain release gates. Stationary server fixtures
cannot establish those results. Rust remains optional pending profiling.

## Operations, updates and recovery

### Daily synthetic stops and photo inspection

As `matter` on `matterapp-staging`, from `server/staging-postgres`, run:

```sh
npm run db:seed-today
```

This adds three clearly named fictional stops for the current Dubai business day:
STAGING OFFLINE PHOTO, STAGING PHOTO CLOCK and STAGING COLLECTION REVIEW. They are
assigned only to the seeded `driver.staging@matter.com` account. Stable per-day IDs
make repeats harmless: existing status, assignment, proof, photos and pending work
are preserved. It does not change accounts, bags, database schema or production.
The helper uses the existing private staging connection and asks for no password.
The daily-fixture regression check brings the local suite to 57 passing checks.

After mobile recovery, run this read-only report:

```sh
npm run db:inspect-today
```

It reports only these daily fixtures: status, capture/submission/receipt clocks,
camera/GPS claim fields, photo size, MD5 and recomputed/stored SHA-256, associated
account/delivery IDs, completion timeline count and action receipt count. It never
prints credentials or raw photo bytes. Compare reports across retries to prove that
original evidence stayed unchanged; a stored photo alone is not delivery completion.
An empty today view after midnight is expected for yesterday's fixtures: create the
new day's stops without resetting or editing yesterday's evidence.

- Inspect only staging: `journalctl -u matter-staging-api -n 50 --no-pager`,
  `systemctl show matter-staging-api -p MemoryCurrent -p NRestarts`, health and
  database size/free storage. Logs omit request bodies, tokens and passwords.
- Back up **only `matter_staging`** before later migrations using PostgreSQL 18
  `pg_dump` with verified TLS. The installed psql 16 client is adequate for the
  earlier queries but its `pg_dump` cannot back up a PostgreSQL 18 server. Use a
  version-compatible client, a hidden password prompt and a private backup path.
  Backups contain credentials hashes and evidence; protect access. Never pass a
  password on the shell command line. Cluster backups and restore permissions need
  separate operational configuration; they are not created by this code.
- A restore drill belongs on a separate disposable instance. Create the runtime
  role and an empty `public` schema owned by the migration role before `pg_restore`;
  preserve ACLs. Do not restore into this shared production cluster for testing.
  The local `checks/verifyRecovery.js` deliberately accepts only loopback fixture
  credentials/ports and compares users, deliveries, bags, uploads, reviews, actions,
  events and private photos before checking duplicate receipts.
- For an app-only update, verify staging host, clean tracked files and reviewed
  branch; pull with `--ff-only`, install this subpackage's locked dependencies,
  verify schema compatibility, then restart only `matter-staging-api`. Recheck health.
- Keep original evidence and the database when rolling back app code. Schema version 1
  is immutable after first deployment; future schema changes require versioned forward
  migrations and pending-evidence recovery tests. A checksum failure is a stop condition,
  not a reason to drop tables, reset queues or disable the checks.
- The synthetic fixture suite drops its disposable local schema. It is not a cloud
  smoke-test command. Never redirect its credentials/ports to production or staging.
