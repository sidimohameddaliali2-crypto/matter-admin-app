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
