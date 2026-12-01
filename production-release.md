# Compact delivery popup production release

Verified 2 December 2026 in Asia/Dubai. The public host is matterapp.online. The website and API serve intentionally different source commits.

| Component | Serving release ID |
| --- | --- |
| Previous production baseline | `21b702d93bd0a03178cacf34eedc43f241644739-46687903933-3` |
| Authenticated history reader API | `4de52d328a5c87fbba07de42e0e74d02c477ac7c-20261201222127-3` |
| Compact popup website | `6a706ae6b9ceae27b566d5e0376b7b20a88ea6a9-20261201222127-1` |

## Production evidence

- The public website marker, index HTML, service worker and main bundle matched the sealed popup artifact. API health reported the reader release, ready, with MongoDB connected. The host receipt matched both public versions.
- Stage 1 retained the baseline popup. An existing authorized staff session read two unique events across two cursor pages for one delivery. The delivery and revision matched across both pages and the count matched the total. A signed-out request received HTTP 401 with private, no-store caching and Vary: *. Another existing delivery returned a complete authorized history with zero events.
- Stage 2 published only the website. The live popup matched the saved deadline minus three hours in Asia/Dubai, the recorded completion clock and the resulting on-time classification. Camera capture, receipt and tracker check were compared separately with their saved fields. The enlarged photo loaded and its original link resolved to the saved proof.
- The popup showed recorded missing tracker linkage on one delivery. On a second delivery it identified the sampled GPS visit as an estimate and matched the reader's actual arrival and departure. The reader had a departure that the earlier list row did not yet contain.
- An existing delivery with an explicitly empty timeline showed zero events. A temporary read block confined to the QA tab produced the distinct retrieval-failure message. Retry returned to the genuine empty result. The separate absent-timeline warning was fixture-tested; the production spot check used an explicitly empty timeline. Cursor pagination was exercised live at page size one. The six-item popup's Load more control remains covered by the candidate browser fixture.
- Closing the popup restored focus, the selected list filter and a nonzero scroll position. Opening the full-page link on a record safe for the baseline detail read rendered the existing tracking timeline, location and grid layout. The full-page source is byte-identical to the serving baseline.
- The baseline staff list issues an automatic standardization request. The observed response reported zero updated deliveries. Subsequent QA tabs blocked this automatic business write. No delivery edits, test records, historical corrections or staff trial were part of the release.

## Recovery and scope

The first two reader attempts failed private readiness before public cutover. The operator discarded those processes while the baseline continued serving. The server-only packaging recipe omitted existing shared client modules and the generated route inventory. The successful archive used the exact reader commit for `server`, `.github/scripts`, `client/package.json`, `client/src/constants` and `docs/traceability/routes.json`. The non-server file inventory was compared with the retained production release, and the corrected modules were imported from the archive before handoff. Earlier artifacts remain in this evidence branch's history.

The reader handoff committed with retirement complete. The default-root website publisher recorded the reader-stage website as its rollback target. No live rollback was necessary. The final checks found no pending handoff or release locks. The documented website rollback restores the reader-stage website and retains the reader API for open tabs.

The source branch `codex/popup-history-release-20261202` remains pinned to the popup commit. Current main was neither released nor modified. Its DigitalOcean workflow remains manual-only. The broader assignment, completion, bag, offline and Android release remains deferred in [PR #273](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/pull/273). This receipt records engineering validation on the live service. Staff acceptance has not been observed.
