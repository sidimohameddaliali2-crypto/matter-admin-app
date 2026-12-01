# Keep the website available during deployment

Production Nginx serves `client/build` and falls back to `/index.html`. CRA clears
its output directory when building. Building there can remove the live index and
cause an Nginx internal-redirection cycle and an HTML 500. An error-log entry is
still needed to attribute any individual production incident to that condition.

## Default deployment: keep the existing Nginx configuration

The candidate workflow is **manual-only**: no push trigger is present. The pause
change is also proposed separately in PR #230; leaving that PR open does not
apply a pause to the live workflow. Do not describe production as paused without
checking its actual Actions configuration. This branch has not been deployed.

Every manual application deployment builds and seals the website in GitHub Actions,
uploads a checksummed artifact, and verifies it before changing application code.
The Droplet never runs CRA in the live directory. No Nginx edit, bootstrap command
or feature-variable activation is required for the existing `client/build` root.

Before merging, mirror the previous client `.env*` build settings into production
GitHub environment **variables**. The supported `REACT_APP_*` names are listed in
the website-build step. They are embedded in browser code; use restricted public
map keys, never server credentials. Compare API/socket origins, 2GIS, timezone,
next-day rules and meal-selection switches with the current site. Empty variables
can select defaults. The runner cannot read private `.env` files on the Droplet.

With `ATOMIC_WEBSITE_DEPLOY` unset or `0`, the publisher:

1. Copies the verified build to `.website/releases/COMMIT-RUN-ATTEMPT` and adds
   `client/build/website-releases` as a link to that public release directory.
   Existing files at that path cause a safe failure rather than being overwritten.
2. Fetches the candidate HTML and main bundle through the public website, comparing
   exact hashes. A wrong Nginx root, blocked symlink or HTML fallback fails before
   worker pauses, code changes or visible website publication.
3. Leaves the current website and all original `/static/` files intact while the
   API deployment runs. No client dependencies are installed on the Droplet.
4. Starts the isolated web API, verifies database, Redis and configured feature
   readiness, then switches the stable local gateway without restarting Nginx
   or the job owner. See [API handoff and qualification](deployment/API_HANDOFF.md).
5. Replaces public compatibility files using atomic same-directory renames, with `index.html`
   last. New HTML refers to immutable `/website-releases/COMMIT-RUN-ATTEMPT/` assets.
   Old tabs can still retrieve their old assets. A failed public marker, HTML or
   main-bundle check restores the previous public files and preserves the existing
   rollback target. An identical retry does not replace that target.

A build/upload/API-readiness failure does not replace the visible website. A
public post-publication failure can briefly expose the complete candidate before
restoring the prior shell. Individual entry-file replacements are atomic; the
set of manifest/service-worker/index files is not one filesystem transaction.
Hard-coded public image/icon URLs are updated too; files no longer in a candidate
are retained so previously loaded clients can still access them.

API releases now have independent code and dependencies. The old web process
remains until both the gateway and API report no active requests/connections.
An automatic rollback also drains a candidate that already received traffic.
Existing WebSockets can reconnect to the selected release during retirement;
this is not a promise that a socket transport never reconnects. No API change
restarts scheduled GPS/import work. Worker upgrades are separately qualified.
The candidate needs the one-time gateway/job-owner setup before it can run;
fixture tests are not production acceptance. Website-only rollback does not undo
API code, database writes or private configuration changes.

## Website rollback

For the default Nginx root, run as the deployment user from the production app
directory, after ensuring no deployment is in progress:

```bash
cd /home/matter/matter-delivery-tracker
node .github/scripts/website-release.mjs rollback-live "$PWD"
```

This restores the root files saved at the last successful publication. Confirm
the website, its referenced main bundle, fresh login, an existing open page and
the driver offline journey. HTTP fixtures do not certify browser/SW acceptance.

## Existing symlink-root installations

Keep `ATOMIC_WEBSITE_DEPLOY=1` if Nginx already uses `.website/current`. That mode
continues to use the original symlink publisher and rollback pointer. Its public
preflight must pass before application changes. Do not disable it while Nginx
still uses that root: the default publisher targets `client/build`, not that
symlink. Its candidate asset checks must pass for the unchanged root to be usable.

The required existing locations are:

```nginx
root /home/matter/matter-delivery-tracker/.website/current;
location ^~ /website-releases/ {
    alias /home/matter/matter-delivery-tracker/.website/releases/;
}
location ^~ /static/ {
    alias /home/matter/matter-delivery-tracker/.website/legacy-static/;
}
```

Keep all TLS, API, upload and Socket.IO settings. A fresh symlink-root installation
is optional: first run `bootstrap "$PWD"`, validate and reload the reviewed Nginx
configuration, run `check "$PWD/.website/current" https://matterapp.online`, and
only then set the variable to `1`. Default installations need none of these steps.
Its website rollback remains:

```bash
node .github/scripts/website-release.mjs rollback "$PWD"
node .github/scripts/website-release.mjs check "$PWD/.website/current" https://matterapp.online
```

## Recovery, retention and verification

Publishers fail closed on a concurrent `.website/publish.lock`. A killed host or
publisher can leave that lock and partially updated entry files. Inspect the
saved `live-previous.json` or symlink `current`/`previous` state before an operator
removes a stale lock and restores the last verified release. Automatic rollback
handles caught publication errors, not host loss or SIGKILL.

Monitor disk space: releases and incoming uploads are retained for diagnosis,
rollback and existing/offline browser sessions. No automated prune deletes them.
Review retention before removing assets; never remove a referenced release,
the default root's original static files or a bootstrap used by `legacy-static`.

`.github/workflows/website-release-checks.yml` runs Linux integrity, API-readiness
and real Nginx tests without production credentials or database access. Continuous
requests exercise the unchanged SPA root through prepare, publish, a failed health
check and rollback, including old-tab bundles. Local client builds separately
validate CRA's release-prefixed output. Live activation remains a production
acceptance step; fixture tests do not establish the serving host's configuration.

## Compact delivery popup and history release

The December 2026 popup candidate starts at the revision independently reported by the public website marker and API health, `21b702d93bd0a03178cacf34eedc43f241644739`. Its reader-first commit is `4de52d328a5c87fbba07de42e0e74d02c477ac7c`. The final website commit is the direct child on `codex/popup-history-release-20261202`. Pin that child's full SHA from the accepted candidate before building. The reader commit retains the baseline popup. The website commit retains the reader commit's API runtime byte for byte.

### What the popup reads

- The list opens `client/src/components/deliveries/DeliveryDetailModal.jsx`. Its local timing helper subtracts three hours from that row's deadline and formats in Asia/Dubai. The list and full-page helpers keep their baseline implementations.
- The authenticated `GET /api/deliveries/:id/history` uses `server/services/deliveryHistory.js`. It reads the saved timeline and explicitly linked, applied change receipts. It requires delivery access, enforces driver ownership, and exposes change receipts only to eligible administrators with delivery-change access. It never applies pending changes. Pagination binds each cursor to the delivery and revision. A changed revision requires a fresh first page.
- Current original proof URLs and tracker evidence travel separately from history. Recorded completion, capture, server receipt and recorded or estimated tracker arrival/departure have their own labels. A missing timestamp stays missing. Private handset receipts and raw GPS feeds keep their existing access boundaries. Older events without original proof or vehicle custody links remain incomplete.
- The only service-worker change is for this history URL and its capability check. It uses the network, purges cached history and leaves the delivery queue alone. An obsolete controller, missing endpoint or retrieval failure leaves the list row's proof available and shows the history state. An empty successful read has its own message.

### Promotion after release authorization

1. Confirm the two public revision markers still match the baseline and reserve the deployment window. If either revision has moved, compare the new serving source with the candidate before proceeding. Record both immutable candidate SHAs, artifact checksums, release IDs, the existing website mode and current API target. Keep the current production client build variables, gateway and job-owner configuration. The standard DigitalOcean action admits current `main` and publishes both API and website. Use an explicitly authorized operator path for these pinned artifacts. A dispatch of that action would select different code.
2. Build the reader-stage website from the reader commit in a clean checkout with the production build settings and `PUBLIC_URL=/website-releases/$READER_ID`. Release IDs use the full source SHA followed by numeric run and attempt IDs. Seal with `node .github/scripts/website-release.mjs seal client/build "$READER_ID"`. Package the API from the same commit with `git archive "$READER_SHA" server .github/scripts`. Verify both archive checksums before extraction, then verify the sealed build again. Use the existing deployment layout, API capacity checks, private shared paths and locking described in [API handoff](deployment/API_HANDOFF.md).
3. Use the baseline workflow's website preflight for the existing root mode, then its combined handoff: `node "$READER_RELEASE/.github/scripts/api-release.mjs" "$APP_ROOT" "$READER_ID" "$READER_BUILD" "$WEBSITE_MODE"`. This selects the ready API before publishing the old popup and history-aware worker. Verify that API health and the website marker report the reader-stage release, a signed-out GET is rejected, and an approved staff read can open and page existing history. Confirm restricted reads and the old popup still work. Keep this reader serving through the website switch.
4. Build, seal and verify a second website artifact at the exact final commit, with its own `$POPUP_ID` and immutable asset prefix. Promote only this website under the same deployment window. For the default root, run `node "$PUBLISHER" prepare-live "$APP_ROOT" "$POPUP_BUILD" "$POPUP_ID" "$ORIGIN"` followed by the same command with `publish-live`. For an existing symlink-root installation, use `node "$PUBLISHER" check "$APP_ROOT/.website/current" "$ORIGIN"` and then `node "$PUBLISHER" publish "$APP_ROOT" "$POPUP_BUILD" "$POPUP_ID" "$ORIGIN"`. Here `$PUBLISHER` is the verified reader-stage `website-release.mjs` and `$ORIGIN` is the current public website origin. Confirm website marker = popup ID, API health = reader ID, and check original photos, a multi-page history, focus and a previously open tab. No worker-job, queue, Android or database change is part of these two promotions.
5. To roll back the popup, restore the reader-stage website first using `rollback-live` or `rollback` for the established mode. Verify the restored website marker, immutable bundle and baseline popup. Keep the additive API reader available for existing and cached popup tabs. Retiring it is a separate decision once those clients no longer depend on it. Preserve release assets, proof, receipts and live associations throughout.

The broader assignment, completion, bag and offline release gates are maintained in the [merged PR #273 handoff](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/pull/273) and its [maintenance map](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/3e7be59127582f40554e1f0fdb3e74c88dfe74d2/docs/driver-audits/maintenance-map.md). Leave that release paused independently.

### Reproduce the candidate checks

Use lockfile-matched server and client dependencies. In a disposable host or container, start an isolated MongoDB 7 replica set at the loopback address below with a new database directory, confirm its process owns that listener and elect its primary. The integration test requires that URI, allocates a fresh random fixture database, and fails if setup is unavailable. Never point it at a shared server.

```sh
REPORTING_TEST_MONGO_URI='mongodb://127.0.0.1:27017/driver_reports_ci?directConnection=true' \
  node --test server/services/deliveryHistory.integration.mjs
node --test server/services/fleetDispatchWorker.test.js
npm --prefix server run traceability:check
node --test .github/scripts/api-handoff.test.mjs .github/scripts/website-release.test.mjs
CI=true TZ=America/Los_Angeles npm --prefix client test -- --watchAll=false --runInBand --runTestsByPath \
  src/components/deliveries/DeliveryDetailModal.test.js src/components/deliveries/TrackerVisitCard.test.js \
  src/pages/Deliveries.driverVehicle.test.js src/pages/Deliveries.matterImport.test.js \
  src/pages/DeliveryFiltersActivity.test.js src/utils/deliveryWindow.test.js
REACT_APP_API_URL=/api REACT_APP_SOCKET_URL=/ npm --prefix client run build
node server/tests/deliveryEvidence.browser.cjs
```

The browser fixture uses a loopback site, anonymous data, a real Chromium browser and intercepted provider/API responses. Set `PLAYWRIGHT_MODULE` and `PLAYWRIGHT_CHROMIUM_EXECUTABLE` when using an existing Playwright Core and Chromium installation. `EVIDENCE_SCREENSHOT_DIR` selects the screenshot directory. The Mongo/HTTP and service-worker tests separately exercise the authorized reader and cache behavior.
