# Accounts bag refund portal and daily reminders

## Current flow

Accounts receives at most one operational Brevo email per Dubai calendar day at accounts@matternutrition.xyz. The email summarizes the pending queue and opens /refund/portal#<capability>, with no staff login. The same active portal capability is reused across summaries. The portal lists all unpaid eligible collection requests with search and pagination. Jenniza chooses each refund, selects Credit/debit card or Bank account, enters its transaction reference, and explicitly confirms payment. The receipt and tracker retain Jenniza, the method/reference and the Accounts email-link source. No authenticated staff user ID is asserted by a no-login link, and no money is sent by the portal.

Eligible collections are collected/completed/delivered, request refund after collection, and do not record noBagsAvailable. Customers paid in either Collections or Bag Operations are excluded. Completion rechecks eligibility and paid status, then uses the existing expected version and unique customer deposit index. Old refunds remain readable without invented methods. Staff completion retains its signed-in actor.

## Daily email limit

RefundDailyDigest has a unique kind/dateKey index, one slot each for Accounts and Jana per Dubai day. Atomic leases coordinate manual requests and all PM2 instances. The server owns the stable UUID message key. The staff Email today's portal to Accounts button shares the automatic daily slot: repeated clicks cannot send another operational email that day. A requested portal invitation can be sent even with an empty queue and consumes today's Accounts slot. Explicit demo emails remain separate test actions and never run automatically.

The once-per-minute digest worker can send from 09:00 Dubai onward. Accounts receives one summary if there are pending refunds. If there are none at 09:00, the first eligible pending queue later that day can trigger the daily summary. New requests after that day's accepted summary remain visible immediately in the portal and appear in the next day's email. An empty queue does not trigger automatic emails.

Jana receives at most one daily Brevo email at the owner-confirmed jana@matternutrition.xyz, summarizing all requests still pending 48 hours or longer. The threshold uses collectionDetails.collectedAt, falling back to completedAt; assignment and follow-up notes do not restart the clock. Missing clocks are not invented. The summary includes total request count, up to 50 customer/ID/AED155/collection-time rows, and the staff tracker link for the complete queue. Cases completed before sending are excluded by a fresh unpaid query. A payment can still cross an in-flight provider submission; a notification does not prove the case is still pending when read.

Previously accepted per-refund emails on the same Dubai date consume the recipient's daily slot during migration. The former per-collection sender is no longer started; staff per-collection email endpoints also use the daily gate. Undelivered per-case Jana escalation records are cancelled with daily_digest_mode; accepted history is preserved.

## Adrian's 24-hour Slack reminder

A separate once-per-minute worker enrolls one durable adrian_24h stage per collection and sends once to directory-verified Adrian Fernandez (U047RL01DD1) after 24 elapsed hours while still pending. It rechecks eligibility/payment immediately before sending. There is no default-channel or webhook fallback. Existing SLACK_BOT_TOKEN needs chat:write; ENABLE_SLACK_NOTIFICATIONS=0 preserves a Slack pause. This integration's readiness must be verified on the live server; authorization in a connected chat plugin does not establish server bot permissions.

The message includes customer/ID, AED155, completed collection time and the staff tracker link. Neither Slack nor Jana's email contains an Accounts portal capability. Sent Slack stages do not automatically repeat. Known not-accepted/configuration failures defer 15 minutes. An uncertain Slack outcome or crash after attempting the send requires review rather than blind retries. No Slack deduplication guarantee is assumed.

## Capability and provider safeguards

The portal model and HMAC purpose differ from legacy single-record links. A single-record token cannot list or update the wider portal. Capabilities expire after seven days. Only their hash/derivation nonce are stored, excluded from ordinary reads; do not log them or copy real links into tickets/screenshots. API calls use a redacted token JSON field, no cookies or staff auth. Public entry points bypass staff stores/sockets/activity capture. The capability is in the fragment, not a request path or query. Responses are no-store/private, no-referrer, non-frameable and noindex. The API exposes customer name/ID, AED155, collection clock, version and only the selected completion receipt; it does not expose addresses, phones or staff permission objects.

Brevo calls reuse a stable UUID idempotencyKey. Uncertain retries stay within 20 minutes, below Brevo's documented 30-minute deduplication window, then require review. Daily slots are not replaced to work around uncertainty. Known rejected provider requests defer 15 minutes. Provider acceptance is not inbox-delivery confirmation. Staff can check Brevo/Slack readiness and inspect reminder state/error codes without credentials. Needs-review records are retained for investigation.

## Configuration

- Existing BREVO_API_KEY, verified BREVO_SENDER_EMAIL and optional BREVO_SENDER_NAME are reused.
- JWT_SECRET must be at least 16 characters. PUBLIC_APP_URL defaults to https://matterapp.online and accepts only a bare HTTPS origin.
- COLLECTION_REFUND_EMAILS_ENABLED=false pauses Accounts summaries/invitations.
- COLLECTION_REFUND_ESCALATIONS_ENABLED=false pauses Adrian reminders and Jana summaries.
- ENABLE_SLACK_NOTIFICATIONS=0 preserves the global Slack pause.
- Existing business date offset settings define Dubai day boundaries (default UTC+4), independent of server timezone.

## Demo and acceptance

/refund/portal?demo=1 lists two clearly labelled fictional pending refunds. Both can be completed and reset using only component state, with zero API/storage writes or messages. The earlier /refund/complete?demo=1 also opens this portal demo. Existing genuine single-record links remain scoped until expiry; no legacy access is silently broadened.

Fixtures cover portal scope/expiry, paid-customer and stale-write guards, destination/reference/Jenniza, multiple demo completions, 24h/48h clocks, cancellation, daily quotas under simultaneous/manual sends, Dubai midnight boundaries, migration-day quota, provider uncertainty and management guards. Build and deployment health do not prove inbox delivery or Slack delivery. Check the live server's bot scopes and Brevo sender separately. Do not invent overdue live cases or mark real refunds paid to prove a deployment.

## Admin corrections to refund requests

Admins and super admins can edit whether a collection requests a refund after collection, including an existing pending or completed collection that has no recorded completed refund. A correction reason is required. The dedicated /api/collections/:id/refund-request endpoint stores the old/new setting, staff actor, time and edit ID in collectionRequest.editHistory, and increments the shared refund version to invalidate stale payment forms. It cannot hide a Done refund, reopen a paid customer refund, cancel a collection, erase payment evidence or change the customer/address/schedule. Generic PUT/PATCH delivery edits cannot replace collectionRequest metadata; creation is unchanged. The collection list exposes the edit control only with the server admin capability and shows correction history. Pending portal/digest eligibility follows the corrected flag immediately; queued reminders are rechecked before delivery. Re-enabling a cancelled unsent reminder preserves any prior uncertain-attempt evidence.

## Historical collection reports

Admins can record a historical result against an open collection with its source sheet URL, driver, actual Dubai date/time and original photo. The previous schedule/driver/status and the real admin-entry clock are retained separately. Collected outcomes require a supplied time and photo; no-bag attempts can retain date-only precision and an explicit missing-photo reason. Date-only no-bag reports have no invented collectedAt/completedAt clock, are closed as completed with noBagsAvailable=true, and never become refund-eligible. Existing refund intent and QR bag custody remain unchanged. A missing historical no-bag record can be created for a verified internal customer without inventing an address, after checking for an existing open collection. A unique customer/date historical-report identity and expected updatedAt prevent duplicate or stale writes. Uploaded bytes are retained and read back to verify SHA-256 before the result is saved. Existing reporting-outbox writes are used; no driver report grading or native worker release is changed.


### Collection page controls (30 November 2026)

Collection and refund lists show the latest collection dates first. The page has no timed polling; staff use Refresh, filters or save an action to load updates. Open collections can be assigned or reassigned through the existing driver assignment action, with closed/archived collections protected.

Admins can cancel an unpaid refund from Refund tracking with a required reason, using the audited refund-request correction endpoint. Done refunds remain protected; cancelling removes the request from the Accounts portal and reminder eligibility without recording a payment.

Admins can preview and archive collections strictly before a Dubai cutoff date. Open requests become cancelled; completed results, photos and refund obligations are preserved. Archived requests are excluded from normal collection counts and lists, remain visible under Archived and can be restored with their previous status. The 28 November cutoff excludes that entire day and every later date. Generic delivery edits cannot overwrite archive metadata.


### Collection lifecycle correction (3 December 2026)

The current source disables automatic midnight changes to collection dates and driver assignments. The previous job selected the newly started day and moved assigned requests before the collection day began. The job is no longer started by this source, and its compatibility exports are no-ops. However, the [4 December live acceptance record](driver-audits/maintenance-map.md) found that the preserved legacy background owner still moved 14 assigned collections at Dubai midnight. Retiring that running timer requires the separate [collection-job repair procedure](deployment/API_HANDOFF.md#manual-retirement-of-the-obsolete-collection-mover); a normal web/API release does not establish that it stopped. Preserve the original records and assignment history while this gate remains open.

The intended behavior is that missed collections retain their date for staff review. Staff use Reschedule collection, with a required reason and current revision, to select today or a later Tuesday/Friday/Saturday in Dubai. Assignment is preserved and the driver receives the date change. Past-dated requests must be rescheduled before new assignment.

Collections are excluded from Saturday/Sunday meal combining. Driver schedules label the Dubai collection day with no fixed appointment time. Successful and no-bag results appear in driver history with the actual attempt clock. A no-bag result closes as completed with noBagsAvailable=true and does not enter refund tracking.

Driver results use the dedicated collection transition: assigned-driver ownership, open/unarchived state, successful proof-photo requirement, atomic revision/assignment checks, and replay receipts. Existing clients can omit an event ID; their first valid completion retains a stable legacy receipt. Generic meal completion, status completion and whole-record edits cannot forge collection outcomes or change customer identity. New web driver clients save the photo and replay instruction in one IndexedDB transaction, retaining the original attempt time and stable event ID. The photo/queue are cleared only after server confirmation. Rescheduled or reassigned requests keep rejected offline evidence for staff review.

Acceptance: creation preserves the chosen Dubai date; midnight does not alter date/driver; past-date assignment gives a reschedule instruction; explicit reschedule retains driver and logs a reason; Saturday/Sunday meals do not hide collections; assigned driver can submit proof online/offline; unassigned driver and archived/closed requests are rejected; retries do not duplicate outcomes; no-bag results do not create pending refunds; requested successful returns become Pending and staff cancellation/Done retain their existing audit controls. Fixture tests and website build are engineering verification. This checkout contains no native Android source, so APK behavior requires a separate live acceptance check; no real customer result or refund should be fabricated for testing.


Mixed route optimization retains normal meal deadlines and treats Collection dates as date-only buckets. Applying a route uses the same Collection access, active-driver, open/archive, date and preview-revision protections as direct assignment, with current transactional assignment receipts and structured history preserved. Driver unassignment also preserves closed/archived requests and fences concurrent completion. Central collection guards protect generic delivery edits, saved change requests and driver terminal actions; legacy packed-bag start cannot issue an outgoing meal bag for a pickup request.
