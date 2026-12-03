# Customer Service integration

Customer Service is a new, separate page at `/customer-service/chats`. The existing Customers, Complaints, Reports, menus, delivery and other pages remain in place. Staff continue to use the app's existing login.

| Screen | Route | Preserved information |
| --- | --- | --- |
| Inbox | `/customer-service/chats` | Captured conversations, source messages/media, customer context, linked history and independent issues. |
| Follow-ups | `/customer-service/problems` | Accountable owner, next action, internal deadline, optional customer promise, waiting, saved outcomes and reopening. |
| Customers | `/customer-service/customers` | Existing identities, linked conversations and source history. |
| Reviews | `/customer-service/reviews` | Existing independent handling reviews and their audit history. |
| Summary | `/customer-service/summary` | Request outcomes, follow-up/review workload, response metrics and source coverage. |
| Reporting | `/customer-service/reporting` | Canonical request reports and evidence drilldowns; a permission-checked link opens the existing delivery Reports page. |

The optional private investigation-reporting package from the local development preview is not copied into this public repository. This integration does not replace the existing delivery reports or publish private evidence archives.

## Storage and permissions

The server consumes the canonical Supabase archive and workflow in `gallabox_private`. IDs, source payloads, reviews and archived revisions stay there. No customer history is imported into a second application store, and this module starts no capture job, local publisher or provider-send service. Chat closure remains separate from issue resolution.

Page access uses the existing `customer_service` app permission, now also shown in the existing permissions editor. Each API request separately checks the active native account, an exact saved Matter-login link, active canonical staff membership and the applicable action grants. A generic administrator/page permission does not manufacture workflow authority.

`customerServiceAdminMount.js` verifies canonical writer ownership and the reviewed multi-issue index before enabling CS routes. Connection failure returns CS-only 503 responses while the rest of the app remains available. Startup never runs migrations, creates accounts or edits permissions.

## Release setup

The existing protected DigitalOcean deployment workflow is retained. Its `production` environment requires the owner's normal approval. `MATTER_CS_RUNTIME_B64` is an encrypted environment secret containing a base64 JSON object with the already verified canonical credentials (`projectRef`, `actualRegion`, `databasePassword`) and its verified `ca` certificate. Do not put the value in Git, logs or client variables.

After dependency installation and the client build, the workflow explicitly runs `node server/scripts/customerServiceDeploy.js --apply`. It:

1. Saves server-only credentials/CA under `server/.private/customer-service` with restrictive permissions and retains a backup of the original `.env.local`.
2. Adds only the three CS connection settings, preserving existing login, MongoDB and operational configuration.
3. Verifies the canonical runtime and multi-issue index without a migration or collector startup.
4. During initial setup, adds the new page permission only to active eligible existing accounts with exact, active canonical login/membership links. Role-default and explicitly configured access to every other page is preserved. A private initialization marker prevents future deployments from undoing a later administrator page-access revocation. Passwords, roles, workflow grants and source ownership are unchanged. A private before/after receipt supports review and rollback.

No database migrations are run by deploy or application startup. The reviewed `20261109120000_gallabox_request_issue_keys.sql` replaces only the single-origin unique index with `(originMessageId, originIssueKey-or-primary)` protection. It must be reviewed/applied separately and verified before deployment. Preserve all sibling requests when rolling back; never delete them to recreate an old uniqueness constraint.

## Verification and ongoing maintenance

Use `docs/customer-service/review-pack-maintenance.md` during affected changes. Keep the shared materials and existing staff inputs/history current in place. Synthetic engineering checks, actual staff acceptance and real provider behaviour are separate evidence.

Run the client suite/build, server service suite and explicitly isolated database suites. The destination integration tests use the actual mount plus the existing login router, and cover permitted/denied identities, multiple issues, saved outcomes, persistence, migration preservation and recovery. Do not run fictional write tests against the canonical live archive.

Local engineering verification does not approve unconfirmed company policies or claim a real refund/delivery happened. Recorded references are internal evidence; operational execution and provider capture remain independently verified paths.

## Prepared ticket workflow, 3 December 2026

The support workspace at `/customer-service/workspace/tickets/:requestId` now
uses the existing guided action form and canonical request commands inside the
ticket. The source page and advanced legacy options remain available. See
[`support-workspace.md`](support-workspace.md) for the complete workspace and
[`release-20261111.md`](release-20261111.md#support-workspace-guided-actions-candidate-3-december-2026)
for the dated engineering check and required retests.

Owner correction, 3 December 2026 (Asia/Dubai): the app must guide a repeatable
way of working; an adopted staff operating standard must not be assumed. This is
MC-012 engineering preparation. It does not advance the operational register to
READY FOR TRIAL, USED IN OPERATIONS or BENEFIT VERIFIED. MC-014 benefit remains
unverified. The owner-approved 7 November FAQ/rulebook remain the policy sources;
the new surface adds no eligibility thresholds or automatic policy approval.

| Staff step | Saved result and check |
| --- | --- |
| Review the customer and evidence | The exact verified `user_id` is shown only after the account check succeeds. Account/context reads revalidate on focus and ticket changes. Unavailable subscription sources are not displayed as current. Message attachments use their original conversation authorization. |
| Work on ticket: Update or Follow up | The existing `work` command records the action code, registry version, conditional details, next step, Dubai due time and waiting state. An optional promised customer update remains separate from the internal due time. |
| Resolve | The selected outcome must satisfy the existing required fields and evidence rules. Sensitive cancellation/refund and food-quality outcomes retain `closeSensitive`. Pending embedded follow-ups or policy exceptions block closure. Saving a generic answer cannot complete unfinished operational work. |
| Reopen ticket | A reason, related customer message and non-terminal next action are required. Prior outcome evidence and history remain available. Reopening excluded work requires an explicit customer classification and eligible owner. |
| Change owner or request reassignment | Assignment authority can select an eligible staff `userId` with a reason. An ordinary accountable owner records a transfer request. A saved assignment does not establish recipient acceptance. |
| Record follow-up completion or a progress note | Embedded follow-ups require completion evidence. Progress records a next step, due time, waiting team and reason. These are internal records and do not send a team or customer message. |

### Record completion separately from execution

| Customer intent | Guided record | Execution boundary |
| --- | --- | --- |
| Cancel a subscription | Current Cancellation detail offers cancellation checks, a completed-cancellation outcome, decisions and follow-up. It excludes the cash-refund outcome. | No cancellation endpoint is evidenced in the repository. The form does not cancel a subscription or remove delivery entitlements. |
| Refund a payment | Current Refund Status/Refund Not Received details offer approval/processing checks and a processed-refund outcome. Required fields include amount, currency, transaction reference, authorization, processing and customer-informed confirmations. | Recording a reference does not issue money or prove funds were received. Cancellation remains separate. |
| Pause selected dates | The existing pause action family records requested/applied dates and the result. | This workspace does not call the separate Matter pause route. Its action permissions and retry identity need verification before integration. |
| Stop recurring payment or auto-renewal | The existing Auto/Recurring Payment detail retains its billing family. | No auto-renewal-off command is added or implied. |

The action registry and stored legacy family IDs are unchanged. The distinction
between cancellation and refund narrows the current workspace choices; it is
not a new server authorization rule. The existing server can accept an outcome
supported by a customer/staff source message or an entered attributable
reference. That is staff-recorded evidence, not an independent readback from
the subscription or payment system. Staff must inspect the actual completion
source before recording it. Automatic cancellation/refund eligibility,
calculated refund amounts and externally verified execution are not established
by these forms.

### Persistence and recovery

Accepted commands preserve source/request IDs and append actor, time and
before/after history in canonical Supabase. The guided form submits the exact
request version and registry version. It keeps its actor/conversation/request
scoped draft and stable retry identity in session storage after a failed save.
Duplicate in-flight submissions are blocked; a stale version requires review.
Auxiliary ownership, progress and follow-up forms retain input while mounted;
they do not claim the guided form's reload persistence.

A transient failed refresh retains the mounted ticket and draft with a visible error. A
successful command's returned version and status remain visible if its
follow-up read fails, until a read at the same or newer version arrives. This is
confirmation of the saved case state, not evidence of an external operation.
After a failed ticket read, mutation controls stay disabled until access is
revalidated; the retained inputs become editable again after a successful
retry. Classification edits keep the request version reviewed when opened and
survive intervening reads, so a newer server version causes a conflict rather
than silently replacing input or accepting an unreviewed version.
An explicit denied or missing-record response clears protected cached data;
it is not treated as a transient source outage.
