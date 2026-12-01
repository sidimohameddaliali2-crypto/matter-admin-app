# API handoff without stopping the serving API

This is a manual-only deployment path; the deployment workflow has no push
trigger. Keep automatic deployment paused. A prepared or merged change is not
proof of live activation. Use a separately reviewed manual release after live
qualification; do not restart the retained job owner to qualify a web handoff.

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

## One-time qualification and setup, not performed by this change

1. Keep the current app serving and automation paused. Confirm its actual Actions
   state; this repository's local manual-only workflow is not proof of live state.
2. Qualify exactly one online `matter-delivery-api` on port 5000. A modern owner
   must report connected MongoDB, enabled jobs, ready Redis and configured feature
   connections. The reviewed older `4136bad994e541bfa0ced6f6a2895ffdf07b7eef`
   baseline can instead use the bounded compatibility qualification below. Other
   old versions and explicit modern readiness failures remain rejected. This
   does not install a baseline or restart any GPS/import process.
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

### Qualify the retained older API without restarting it

From a reviewed operations checkout or separately staged scripts, run:

```bash
node .github/scripts/api-legacy-owner.mjs /home/matter/matter-delivery-tracker
```

This is a read-only process/source/configuration check and a transient Redis
subscription/protocol probe. It writes no application data, imports no application
entry point and never starts/stops PM2 or business jobs. It reads private inputs
only in memory and emits a small redacted verdict. No reusable approval flag or
cached receipt bypasses the checks: the deployer performs fresh verification
before preparing a candidate and again immediately before traffic moves.

The compatibility path is restricted to the exact baseline above, a clean tracked
server tree predating the process, the existing `npm start --prefix server` fork,
and the actual port-5000 Node listener descended from that PM2 PID. Both Node and
npm must resolve to the installed `/usr/bin` executables. The server cwd must be
the shared server directory. Linux process start ticks protect against PID reuse.
Private environment files must predate the process; effective configuration is
hashed and compared without printing credentials. Configuration, source or process
changes require investigation, not an override or an automatic restart.

The selected Redis must be local. The probe maps the original Node PID's actual
TCP connection to Redis's subscriber list, requires the expected root-namespace
adapter subscriber count and waits for all adapters to answer a normal
`fetchSockets` request to a unique empty room. This reads no staff handshakes,
emits no delivery events and disconnects its observer on success or failure.
`PONG` or a bare subscriber alone is insufficient. Unexpected peers, restricted
Redis inspection permissions, missing adapter replies and identity changes fail
closed. Report capacity uses the retained process's effective configuration.

An original older health response is accepted during rollback only after fresh
qualification of the same owner and confirmation that the gateway targets 5000.
It is not treated as modern feature readiness. New web candidates still require
their private readiness socket, connected database/event bus and ready configured
Customer Service/Driver Reports connections. Authenticated live feature and GPS
acceptance remains separate from this local engineering qualification.

On an older live checkout that does not yet ignore `.api/`, add `/.api/` to its
local `.git/info/exclude` before preparing private release configuration. Never
stage `.api` process files, which inherit secret environment values.

### Repair an initial #232 PM2 launcher

The original #232 process configuration asked PM2's Node interpreter to load the
ES module. PM2 wraps/imports it, so `process.argv[1]` can point to PM2's container
instead of the gateway. The CLI guard then skips startup, leaving an online-looking
PM2 entry with no gateway listener and no startup log. The corrected preparation
runs the qualified Node executable directly with `interpreter: "none"` and the
pinned gateway module as its first argument. The gateway bytes and digest are
not changed by repairing an existing installation.

For an initial gateway that has not received traffic, use the reviewed fix's
`api-gateway.mjs repair-launcher APP_ROOT` command. It requires the original port
5000 target and no committed API handoff, verifies the retained runtime's bytes,
preserves the qualified Node path, and saves the original private launcher before
atomically replacing that file. It does not start/stop processes, edit Nginx,
change the upstream pointer or touch the existing job owner. Do not rerun `prepare`
or edit the pinned gateway module to work around a launcher failure.

After confirming the gateway is not serving traffic, recreate **only** its PM2
registration from the corrected private process file, then verify loopback health
on 34999 and the pinned private control digest before proceeding. Do not delete
or restart `matter-delivery-api`, and do not run this initial-setup repair on an
activated gateway. Actual PM2 launch coverage is included separately from the
in-process gateway/Nginx fixture tests.

## Manual release behavior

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
