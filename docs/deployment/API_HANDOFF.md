# API handoff without stopping the serving API

The owner requested automatic deployment resumption on 2 December 2026 after
manual deployment #238 succeeded and public API health reported the matching
`e9cc838` release ready. This change enables pushes to `main` through that same
website/API handoff. Merging the trigger change starts the first automatic run;
an unmerged PR does not activate it. Health readiness does not establish every
staff workflow or fresh GPS/report evidence flow.

Main pushes and manual `deploy` operations run the package, real-Nginx handoff,
rollback and runtime-role checks on the GitHub runner before build/upload. Failures
stop that release while the current app stays selected. `production-deploy`
concurrency never cancels an in-progress handoff; a build whose SHA is no longer
main stops before applying its release. Privileged report/source/builder operations
remain explicitly manual. GPS/import job code still requires a separate compatible
worker release; web deployment never restarts that owner.

To pause automation again, remove only the `push` trigger through a reviewed
workflow change, retaining `workflow_dispatch`. Disabling the entire workflow
also blocks manual operations. Preserve private release records and investigate
failed/pending handoffs rather than deleting locks, retrying old commits or
restarting the gateway/job owner. The handoff protects ordinary deployment
availability; it does not make incompatible data changes or server failures safe.

## Runtime ownership

`Nginx → matter-api-gateway:34999 → selected web API:35000–35999` serves requests.
The gateway is an independent, pinned runtime. Normal releases neither restart
it nor reload Nginx; this avoids interrupting idle client keep-alive connections.
It streams uploads/responses with backpressure, preserves end-to-end headers and
WebSocket upgrades, and never retries a write with an uncertain result.

The existing, single `matter-delivery-api:5000` process keeps scheduled GPS,
tracker, import, reporting-outbox and notifier work running. It is never deleted,
reloaded, scaled or reconfigured by the web handoff. Existing report source and
builder workers retain their own identities and controls. Web candidates set an
explicit managed role that cannot start the business job timers. They share
the existing private `.env`/`.env.local`, uploads and `.private` inputs, but retain
separate activity journals so competing flushers do not claim the same files.
Do not prune a retired release containing a pending journal.

Web deployment does not upgrade this job owner. A change intended for scheduled
job behavior or a new API/job contract requires a separate compatible worker
release plan. Keep schema changes backward-compatible with all retained writers
and readers. No destructive migration or worker-code replacement is performed.

## Manual retirement of the obsolete collection mover

On 4 December 2026, fourteen live collection histories recorded an automatic
4 → 5 December move at Dubai midnight despite the released module being disabled.
The retained legacy process can still hold its old timer in memory. A web
deployment does not retire that timer. Do not treat app deployment success as
job-owner acceptance or silently reverse the affected customer bookings.

The separate **Repair legacy collection scheduler** workflow is manual, main-only,
production-gated, and serialized with application deployment. Normal web releases
still never restart the job owner. The workflow requires the existing host SSH
deployment credentials; this change does not add accounts or access. Its operator
is transferred with an exact digest rather than depending on the old checkout.

1. Run `inspect`. Verify exactly one legacy owner, its PID/PM2 registration,
   current source fingerprint and job hash, and the settled web release. Review
   the printed source manifest/configuration hashes and executable/cwd/interpreter
   identity. The full private snapshot (including args/environment) is saved at
   `.api/collection-job-inspections/<inspectionId>.private.json`; secret values
   never enter workflow output. Review this host-private receipt as needed.
   Review the **actual legacy source**, startup configuration and report/import/GPS job
   behavior before approving its restart. The source fingerprint excludes
   dependencies, runtime/private data, environment files and ecosystem config;
   configuration is fingerprinted separately. There is no install, pull, reset,
   source-worker pause, report-store change or customer-record write.
2. Arrange and record an owner-confirmed **quiet restart window** after async
   imports, reporting emission, provider calls and other in-flight work have
   drained. This is an operational prerequisite: API readiness, no OS child
   process and a typed window reference do **not** prove async jobs drained.
   The retained root-directory `npm start --prefix server` registration and
   server-directory `npm start` are both supported, along with a direct server.
   Only the expected npm → optional shell → Node startup chain is eligible;
   the application's actual working directory must be `server`. Additional
   child work blocks the repair. The restart interrupts this single job owner briefly and runs its ordinary
   startup hooks. Keep source/builder controls and original evidence unchanged.
3. Immediately run `apply` with that exact `inspectionSha256` and the quiet-window
   reference. Drift in the process, source/configuration or gateway requires a
   fresh inspection/review. The gateway must serve a healthy managed web release
   with no traffic left on port 5000. A pending handoff or retirement blocks repair.
4. The operator saves and verifies a private source backup, the configuration
   files and PM2 snapshot under `.api/collection-job-repairs/<backupId>/`. It
   replaces only `server/jobs/moveUncollectedCollections.js` with compatible
   disabled exports, preserving its permissions, then rechecks other source
   bytes, process/configuration and gateway. Only the captured PM2 registration
   is restarted, without environment replacement, scaling or automatic retry.
   The source file is disabled even if it was already disabled on disk: the
   restart is what clears the previously registered in-memory timer.
5. Require a new launcher PID, termination of the previous application's exact
   PID/start identity, and exclusive ownership of the port-5000 listener by the
   newly qualified application. A healthy response from an orphan old process
   cannot certify repair. Keep the same registration/startup configuration and disabled
   source, and ready database/socket/configured-reader dependencies. The web
   release and gateway must remain unchanged. A completed private receipt and
   sanitized result identify the backup and before/after PIDs. If any stage fails,
   retain backups and investigate; never automatically restore the active mover.

After the web visibility change and separate repair are applied, verify the
actual driver feed before/after both Dubai midnight boundaries. Unfinished
assigned collections must stay visible with their original date. Check collected,
no-bag, cancelled and archived exclusions, offline confirmation and the installed
Android client. Also verify real GPS/import/outbox continuity after the restart;
source/runtime tests and API health do not establish that live evidence. Existing
misdated requests still need explicit staff review and audited rescheduling.

The PR gate runs `.github/scripts/collection-job-repair.integration.test.mjs`
on Linux with real PM2 6.0.14/npm and anonymous loopback services. It exercises
both startup layouts, proves a source patch alone leaves the loaded timer active,
then verifies the restart stops it while another fixture job continues. It also
rejects health from an unrelated listener. These fixtures never repair a live
process. The replica database fixture in `deliveryHistory.integration.test.js`
checks both collection outcomes and idempotent retries with reporting on/off.
The driver recovers authorized Collection rows referenced by unresolved local
queue items, so a committed outcome with a lost response remains visible until
acknowledged, even after the normal overdue feed stops returning that terminal row.

## One-time qualification and setup, not performed by this change

1. For a new installation, keep the current app serving and automation paused
   until qualification is complete. Confirm actual Actions and serving state;
   merging a workflow change alone is not proof that its release is healthy.
2. Qualify a job-owner baseline containing the readiness fields in this change.
   Require exactly one online `matter-delivery-api` on port 5000, connected MongoDB,
   enabled background jobs, healthy Redis fan-out and ready configured Customer
   Service and Driver Reports connections. An older health response is rejected.
   Installing that initial baseline is a separately approved migration; this code
   does not claim uninterrupted migration from an unqualified legacy process.
3. Verify staff Socket.IO authentication and events across the job owner and a web
   candidate using the same actual Redis adapter. Without this the handoff stops;
   an in-memory-only adapter cannot carry job broadcasts to the new web process.
4. Qualify capacity under representative load. The preflight requires at least
   512 MiB available memory and 1 GiB free disk. With Driver Reports enabled, it
   requires 2 GiB available memory because the retained reader can start a child
   with a 1 GiB heap. These floors are not a load test or an OOM guarantee.
5. From the reviewed checkout as the deployment user, stage the gateway:

   ```bash
   node .github/scripts/api-gateway.mjs prepare /home/matter/matter-delivery-tracker
   ```

   This creates private configuration and an immutable, hashed gateway runtime
   under `.api/`. It does not start a process, change routing or modify `.env`.
   The original target is 5000. Repeating preparation refuses to overwrite it.
   Inspect interrupted state rather than deleting the directory to force a retry.
6. After review, start and save that independent process:

   ```bash
   pm2 start /home/matter/matter-delivery-tracker/.api/gateway-process.private.json
   pm2 save
   ```

   Verify loopback port 34999 forwards to the current job-owner API and the owner-
   private `.api/control/gateway.sock` reports the pinned runtime digest. Control
   operations are available only on that private Unix socket, never over TCP.
7. Back up and inspect the actual Nginx site. Change only the existing API and
   Socket.IO proxy destinations from `127.0.0.1:5000` to `127.0.0.1:34999`, preserving
   the `/api/` and `/socket.io/` suffixes, host/proxy headers, upgrade headers, TLS,
   upload rules and timeouts. Validate with `nginx -t` before the one-time reload.
   Normal releases do not reload Nginx after this setup. Keep the original API
   process running throughout. Verify login, permissions, a saved write, upload,
   a real socket event and unchanged GPS capture before allowing a web handoff.
8. Mirror the website's public build settings into GitHub variables as described
   in [website deployment](../ATOMIC_WEBSITE_DEPLOYMENT.md). The new workflow
   preserves existing server configuration; it does not apply new private secrets,
   seed permissions, change a staff link or select a different reporting store.

If the job-owner baseline, gateway, feature readiness or capacity checks fail,
the candidate workflow stops rather than falling back to delete/start deployment.

## Manual release behavior

The source package must also carry `docs/traceability/routes.json`: both the route
catalogue and traceability router read it during module initialization. It is a
runtime input even though it lives under `docs/`. Preserve it from the exact API
commit; never substitute a live checkout's catalogue or regenerate one in a running
release. Include the tracked `supabase/migrations/` assets referenced by the guarded
Customer Service migration helper as well; packaging them does not run a migration.
The archive regression now reproduces the catalogue `ENOENT`, imports the actual
catalogue and checks literal module-relative external assets declared by runtime
routes/services/configuration/middleware. Its server dependencies are installed
from the lockfile on the GitHub runner before the check, without application startup
or install scripts. Secrets, jobs and provider/database connections remain unused.

The isolated API archive includes `server/`, `.github/scripts/`, the original
`client/package.json` module scope and `client/src/constants/`. Kitchen snack,
exclusion and menu-selection services import those shared constants directly;
archiving only the server produces `ERR_MODULE_NOT_FOUND` before API startup.
Keep these files from the same tracked commit as the server, including transitive
constant imports. They require no client dependency install or live-checkout
symlink. A regression extracts the workflow's actual archive selection, reproduces
the old missing-module failure and imports the fixed kitchen/menu modules without
starting an API, job, database or provider connection. Run it before uploading a
candidate. Private environments, uploads and installed dependencies stay outside
the source artifact. This packaging check is separate from live feature readiness.

The manual workflow creates checksummed website and tracked API-source artifacts
for one commit/run/attempt. On the Droplet, source and `npm ci --omit=dev` are staged
in `.api/releases/COMMIT-RUN-ATTEMPT`, never in the running owner's directory.
The stable checkout is not reset. The candidate uses the existing server working
directory for shared relative data paths and its own immutable module paths.

The operator holds `.api/deploy.lock`, checks the gateway's pinned digest/instance,
starts and saves only the new PM2 web registration, waits for private readiness,
then conditionally switches the gateway from the expected prior port. Requests
capture their target and increment its connection count synchronously before
proxying; a switch acknowledgement cannot miss a request still selecting the
old target. The chosen target is persisted before acknowledgement for restart.

Public health must return that exact release through Nginx before website
publication. A pre-commit failure restores and verifies old routing and the
website where necessary. Any candidate that may have served traffic is drained
before deletion. A rollback that cannot be verified retains both processes and
`pending.json` for an operator; it never guesses which API is serving.

After durable commit, old web sockets are closed so normal clients can reconnect
to the selected release. The operator waits for both gateway connection counts
and API request counts to reach zero before retiring that web process. It never
retires port 5000's job owner. A slow request beyond the bounded wait leaves the
old web process alive and marks `retirementPending`; new releases are blocked.
After the request ends, an authorized operator can finish the same retirement:

```bash
node .api/releases/CURRENT-RELEASE/.github/scripts/api-release.mjs retire "$PWD"
```

Keep the gateway, job owner and candidate saved in PM2. A failure saving final
retirement state is not grounds to kill traffic or silently remove its evidence.
Do not use `pm2 reload all` or update the pinned gateway as an ordinary app release.

## Recovery and acceptance

Inspect `.api/current.json`, `pending.json`, private process files, gateway status
and PM2 before resolving a stale lock, crash or uncertain cutover. Do not publish
a new release over an unresolved pending receipt. Read back the actual routed
release and drain connection counts before any manual stop. Retain release code,
private source records, current/previous website assets, journals, uploads and
report history. This operator contains no archive/data cleanup or forced unlock.

Automatic compensation covers caught failures before commit. Power loss,
SIGKILL, a gateway crash, incompatible database changes and unqualified manual
worker operations require operator recovery. A manual application rollback must
first start and health-check the retained prior web registration, switch the
gateway with the expected current port, verify public health, then drain the
replaced web API. Coordinate website compatibility separately; changing only a
website pointer does not roll back data or the backend. Never stop the job owner
to perform a web rollback.

Local engineering tests cover continuous persistent HTTP reads through real
Nginx, one-time completion of slow writes during handoff and rollback, WebSocket
forwarding/reconnection, a live separate job-process fixture, compare-and-swap
refusal, durable gateway routing, control-socket crash recovery and readiness
configuration isolation. They do not establish live MongoDB/Redis/Customer Service
or report flow. Real staff acceptance must check authenticated reads/writes,
uploads, existing browser sessions, mobile offline sync, actual cross-process
events, fresh GPS records, report evidence and both failure/rollback paths.
