# Support workspace review

## Current candidate, 4 December 2026

**CHANGE PREPARED, Asia/Dubai.** PR #306 introduced the single inbox and exact account recovery and reached production in main `f3c8345cd4596cc6fa2d9cd993dfe14d2f23d523`. On 4 December the owner reported that support data stopped loading; authenticated checks reproduced HTTP 504 responses from both conversation and customer-list reads. The prepared `codex/support-read-regression-20261204` fix removes repeated roster and account-proof work without changing the identity rules below. The maintained Matter Change Register holds the current deployment and live-recovery receipts. MC-014 staff adoption and measured benefit remain unverified.

The current direction is F56 in the maintained [facts and constraints](https://docs.google.com/document/d/1CCDpZAO3ixXdjv853RWWdaFUt4Aw3oCYpEI0JbQ006o/edit). The supplied screenshots establish two visible inboxes and an account-link warning during a bag enquiry. They do not establish the exact upstream account or the live cause of that warning. A request for bag collection does not require a current subscription, and a saved support outcome does not dispatch a collection, issue a refund or send a message.

### One staff entry and preserved tools

With the workspace enabled, **Customers → Support workspace → Inbox** is the single customer-service inbox. The separate **Customer service** sidebar item is removed. Overview, Tickets, Users, Operations, Knowledge base and Settings remain within the same workspace.

| Existing entry or task | Prepared destination | Preserved context |
| --- | --- | --- |
| `/customer-service` or `/customer-service/chats` | `/customer-service/workspace/inbox` | Search parameters, selected conversation and URL fragment survive. The old `status=resolved` view maps to the closed inbox view. |
| A selected conversation with `request` or `reviewLink=1` | `/customer-service/workspace/tools/chats` | The exact conversation/request opens its existing advanced tools. This page has no second conversation queue and returns to the selected workspace conversation. |
| Legacy follow-up, customer history, review, summary or reporting links | The corresponding `/customer-service/workspace/tools/...` page | Existing filters, selected records and permissions remain in force. |
| Settings → Review and source tools | Quality reviews, Customer service reporting, and permitted Sources and team settings | The existing implementations remain available. Their Inbox links return to the canonical workspace. |
| Workspace feature disabled | Existing customer-service routes | The established feature-switch fallback remains available. |

### Account matching and source failures

The server first preserves the existing strict captured account proof. If that proof is absent, it may recover an account **during a read** from one original `gallabox_api` source-contact row with a valid observation, scope and native contact ID. Exact normalized phone/email evidence must identify one eligible account in the active, complete published Nutrition generation. Matching uses the current primary phone/email, telephone or WhatsApp number. Older profile and delivery identifiers can block a collision but cannot create a positive match on their own. A display name, message text, copied conversation label or subscription status cannot establish the account.

Recovery requires the full-source completion and reconciliation flags plus matching roster counts. It retains the exact opaque `user_id`, including leading zeros. Duplicate contacts, conflicting identifiers, stale/reassigned thread evidence, explicit review proofs and active manual link/unlink decisions prevent the new automatic recovery. Existing narrowly reviewed proof remains in its established review flow. Recovery does not edit the original contact, conversation, messages, stored account proof or hosted capture worker. A changed directory generation fails the request so the client can retry against one coherent publication.

The same matching rules run before inbox filtering and pagination, in permitted customer discovery, and in account checks used by tickets and operational reads. A recovered account enriches an already-permitted conversation. It does not grant access to unassigned sibling chats, bypass existing operation permissions or backfill historical tickets.

| Inbox state | Meaning and staff response |
| --- | --- |
| Customer and Account ID shown | The current permitted read verified an exact account. Subscriptions remain separate records and may be absent or ended. |
| Checking account | A verification read is still running. |
| Account check unavailable | The source or account read failed, or a complete published roster could not be verified. Refresh and retry. This is not proof that the customer is absent or unlinked. |
| Account needs review | Conflicting evidence, an explicit override or an unverified grouping needs the existing review flow. |
| Account not linked | The completed available check could not establish a verified account for the contact. Permitted staff can still create a ticket from a captured customer message. |

Roster publication, provider contact capture and live subscription lookup have different clocks. [Directory refresh](directory-sync.md) explains the remaining new-registration gap and why [PR #286](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/pull/286) is a separate provider dependency. This read repair does not make a source publication continuous or establish any particular real customer's identity.

### Verification and remaining gates

Capacity coverage now uses the actual canonical Inbox and customer-directory SQL, tracked schema/indexes, 10,000 fictional accounts, 10,010 contacts, 20,020 conversations and 160,000 messages, with separate shared-identifier and recorded-link-decision cases. It checks normal and Unlinked results, exact zero-prefixed IDs, unchanged source JSON and a bounded execution-plan row workload. Small identity fixtures alone do not establish usable read performance. An incomplete or inconsistent roster now stops profile expansion before identifier normalization; complete-roster matching and collision checks retain the same results. The full directory manifest remains a singleton: its subscription-to-customer evidence report is no longer projected into every materialized roster row. The resolver does not use those repeated copies. A separate wide-report fixture covers this payload-size dimension; record counts alone missed it. A fictional corpus matching the observed production record totals completed locally, so record counts alone do not establish the live timeout cause. Production component timings and the signed-in pages remain required evidence.

Inbox and directory recovery use singleton materialized lookups for exact identifier ownership, provider scope/contact-ID tuples and latest review decisions. The Inbox's captured-proof contact checks use the same bounded lookup pattern. Missing keys, empty scopes and present decisions with unknown operations retain their prior behavior. The Inbox query also disables JIT for its own read-only transaction, matching the directory query. These execution choices preserve account proof, filters and source records. The failed 4 December 15:04 Dubai production probe confirmed JIT was inactive; that setting alone did not establish recovery.

The normal API handoff runs `customerServiceDeploy.js --verify` on the isolated candidate before switching traffic. In addition to public health and the signed-out authentication boundary, it executes Inbox, Unlinked and customer-directory reads using an existing active linked staff membership, read-only transactions and a 15-second budget per read path. It starts no publisher, grants no permissions and prints only counts and timings. A failed probe prevents cutover. After release, verify the actual signed-in staff pages, selected account and reload; readiness is not staff acceptance.

If this gate fails, the release log names the failed health, staff-context or read phase and includes only safe status codes, elapsed time, budget and completed read counts. A failed read may also collect a separately bounded, nonexecuting plan summary: a query hash, estimated costs and row counts, fixed plan-node counts and JIT flags. A bounded structural projection uses only approved node types and repository-known CTE/index/relation names. The remaining part of the same three-second diagnostic budget now measures the materialized canonical matching component first, then the exact materialized native conversation grouping when time remains. Results contain only fixed component names, timing, status, counts, aggregate body bytes and a manifest-completeness boolean. These are post-failure reads and cannot pass, warm or extend the original read gate. SQL expressions, filters, raw plans, response bodies, account identifiers and credentials are omitted. A general readiness failure without a named phase is not evidence of a database timeout; retain the failed run and investigate the reported phase before retrying.

The isolated regression cases cover exact provider evidence, incomplete rosters, duplicate and conflicting identifiers, historical-only identifiers, reviewed proof and overrides, leading-zero IDs, selected legacy links, failures and retry, permission-scoped history and directory-generation changes. Final suite and compiled-browser results belong to the current PR/readiness record. Earlier numbers below are dated evidence for earlier candidates and must not be promoted to this revision.

The next gates are the final code review/PR, an approved deployment, authenticated checks of the reported contact and newly registered accounts, and a named staff trial with observed use and a compatible baseline. No live identity backfill, hosted-capture invocation, provider send or business action is part of this candidate. The shared review pack uses synthetic screenshots and marks the affected staff/release checks for retest.

## Preserved preparation record, 3 December 2026

**Change prepared, 3 December 2026, Asia/Dubai.** The repair candidate is on `codex/support-workspace-repair-20261203`, based on verified main `43b637647aefb543b343eb33f0387d26b61a96bc`. It repairs customer identity and connects the existing guided actions inside the approved workspace. The candidate is not deployed. Staff acceptance, live account reconciliation, operational execution adapters and measured benefit remain separate.

The 3 December product requirement is a usable guided working standard. Existing staff adoption is not assumed. The owner-approved FAQ/rulebook remain the policy baseline; document approval does not establish implementation or adoption. The dated correction is F55 in the maintained [facts and constraints](https://docs.google.com/document/d/1CCDpZAO3ixXdjv853RWWdaFUt4Aw3oCYpEI0JbQ006o/edit). [MC-012](https://docs.google.com/document/d/1XDL9cxCQPqS0o0PHoa_nldj3mfpHu3rOH_nsW0ThLoc/edit) remains the end-to-end operating handoff; MC-014 requires observed staff use and benefit evidence.

## Current repair

| Broken relationship or workflow | Candidate behavior | Limit |
| --- | --- | --- |
| A first ticket could be missing from customer history when a delegated assigner had no prior assignment or the form omitted `user_id`. | At creation the server verifies the source contact and current directory and stores the exact upstream ID, including leading zeros. Any submitted ID must match. | Unverified cases retain their source message. Customer profile access still requires the appropriate assignment or supervisory role. Existing tickets are outside this repair. |
| An old grouped chat anchor could be blank even when its native contact had a verified newer thread. | One strict native-contact proof is reused by Inbox, ticket account checks, Users and Profile. Recovery enriches only already-permitted threads. | Conflicting/stale evidence, multiple contact rows and navigation overrides cannot establish operational identity. Unassigned siblings remain inaccessible. |
| API subscription context could contradict the database owner. | Directory composition rejects that refresh and retains the previous snapshot. | This is a guard against a contradictory join, not a live-source accuracy certificate. |
| Profile history omitted resolved tickets and provided imprecise conversation continuation. | Profile retains all returned subscriptions, all-status ticket pages and exact-account conversation pages, including older closed chats. | It shows captured permitted records, not complete provider history or reconciled legacy identities. |
| The new ticket page left most guided work in the older screen. | Update, Follow up, Resolve, Reopen, ownership, follow-up completion and progress reuse existing validated commands directly inside the ticket. Source evidence and readable activity remain connected. | Saving an outcome is a staff record. Actual cancellation, refund, pause execution and customer sending remain separate integrations. |
| Refreshes could lose drafts, show stale identity or retain protected data after denied access. | Visible-tab refresh, abort/version checks, identity revalidation and draft retention handle ordinary updates and outages. Explicit 401/403/404 clears protected cached content. | Background reads do not establish current provider delivery or business-system status. |

Cancellation, refund and pause remain distinct. Cancellation-topic forms do not offer a refund completion as the cancellation outcome. The app explains that saving a cancellation or refund record does not execute it. The inspected repository and attached integration contract expose a pause endpoint, but do not establish a cancellation/refund/auto-renewal mutation contract. The existing pause call still needs action-level authority and a stable retry key before helpdesk execution. A cancelled subscription can still have remaining dated delivery entitlements.

## Reproduce the current isolated rehearsal

The workspace uses the Matter header and the Customers → Support workspace menu. Overview and Tickets show the upstream User ID under the subject and preserve leading zeros. Ticket and Inbox sidebars put the customer first. Subscription rows show active plans first, with a total and an expandable history. The ticket Activity tab orders linked messages and recorded staff events by time in Dubai.

Customer Service API and capture responses require an online authorization check. The driver service worker removes previously cached Customer Service entries during activation and keeps delivery data available offline.

Customer Service CI builds the client, runs the component and server suites, and exercises browser journeys against isolated fixtures. Its database tests use a disposable PostgreSQL database and a MongoDB replica set. Passing these checks establishes engineering behavior on synthetic records. Production version, staff access and real provider outcomes require separate evidence.

Install the locked client and server dependencies, then build the actual client with `REACT_APP_SUPPORT_WORKSPACE=true REACT_APP_SUPPORT_FIXTURE=true REACT_APP_API_URL=/api npm --prefix client run build`. Complete that build before starting the browser rehearsal; do not replace its assets while the browser is using them.

`server/scripts/supportWorkspaceLocalPreview.js` provides a disposable in-memory PostgreSQL fixture using the real support routes, existing authentication and canonical commands. It requires `CUSTOMER_SERVICE_TEST_ISOLATED=true`, rejects an existing database runtime and binds only to loopback. It loads no production configuration or provider worker. Its operational reads and one attachment use labelled fictional records. The local fixture's `/__preview/session` supplies a short-lived synthetic session, never a production account.

Run the browser journey from the repository root with an installed Playwright module and Chromium:

```sh
CUSTOMER_SERVICE_TEST_ISOLATED=true \
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.js \
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/absolute/path/to/chromium \
SUPPORT_SCREENSHOT_DIR=/tmp/matter-support-screenshots \
node server/tests/supportWorkspace.browser.mjs
```

The browser test uses the compiled app, real loopback HTTP, a real in-memory PostgreSQL transaction store, and two independent staff sessions. It verifies opaque identity, old-anchor recovery, attachment decoding, separate subscriptions, ticket intake, progress, guided records, reload, resolved history, reassignment, denied access and reopening. The current app's bundled Inter font loads normally; unrelated external Google-font styles use system fallback in the offline fixture, and service workers are blocked. No real provider/customer messages or operational mutations are made. Screenshots are explicitly fictional. Physical device, live-provider and actual staff checks are not replaced by this rehearsal.

The Customer Service PR workflow runs the server and client suites, isolated database checks and compiled desktop and mobile browser journeys. It retains screenshots of fictional support records.

## Current engineering verification, 3 December

- **77 server tests passed, no failures or skips:** identity, source directory composition/refresh, provider inbox, canonical PostgreSQL workspace and the local fixture's isolation/recovery checks.
- **219 client tests passed across 28 suites:** all support and customer-service component suites, including exact identity, separate subscriptions, profile pagination, access revocation, drafts, retry identity, stale reads and guided actions.
- **Optimized client build passed** using the locked dependencies, workspace enabled, local `/api` and the isolated fixture switch. The PR workflow additionally builds its release configuration.
- **Actual Chromium journey passed at 1440 × 1000 and 390 × 844:** existing staff token verification, grouped-anchor identity, decoded private fixture image, two separate subscriptions, source-message intake, persisted progress, guided cancellation record, reload, resolved history, sibling preservation, ownership transfer, an independent reviewer session, denied access and reopening. The mobile page has no horizontal overflow and the action date input fits its panel. The test reads saved records through the real HTTP API after commands.
- **External business actions remain absent:** the fixture's subscription stays active after a recorded cancellation outcome. All business POSTs are canonical support commands. The original app's unrelated local form-observer endpoint is unmounted; this rehearsal is not app-wide activity persistence evidence.
- **Independent review found and fixed** reviewer access from old blank anchors, exact history continuation, stale protected caches, account-refresh races, retained classification versions, confirmed command state after a failed GET, and fixture startup cleanup. `git diff --check` passed.

Fictional rendered evidence: [Inbox desktop](preview/20261203-repair/inbox-desktop.png), [guided cancellation record](preview/20261203-repair/cancellation-action-desktop.png), [customer history](preview/20261203-repair/customer-profile-desktop.png), [mobile action](preview/20261203-repair/cancellation-action-mobile.png) and [mobile Inbox](preview/20261203-repair/inbox-mobile.png). These images demonstrate the candidate implementation with synthetic data. They do not establish production or staff acceptance.

The next execution dependency is the owning subscription backend/service contract. Connected repository adapters and existing private implementation traces were searched; no supported cancellation, auto-renewal-off or money-moving refund contract was found. A missing API row or a 404 cannot prove cancellation. Reuse [existing issue #12](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/issues/12) for downstream dated eligibility, prepared output, dispatch and driver acknowledgement; this workspace repair does not close that issue. Real account reconciliation, historical ticket repairs and a permitted live-provider check remain separate before rollout.

## Earlier preparation reference

The following source/prototype reference and earlier fixture notes describe the 2 December preparation. Their engineering limitations are superseded only where the dated current verification below supplies new evidence.

The base matches the supplied audit and the checked upstream main commit, `3e7be59127582f40554e1f0fdb3e74c88dfe74d2`. The visual reference is the staff source download from the [approved prototype](https://matter-helpdesk-frappe-prototype.jjt0491.chatgpt.site/), supplied revision `37578ff5f68d6bf5b55e7aea5747ac5da924b112`. Downloaded ZIP SHA-256 is `594ac7f9eae2bacfc0c594768716f718cc5be207647ef158904b71b2a9c4505f`. The React translation includes the upstream Frappe Helpdesk and Frappe UI notices under `client/public/licenses/support`.

## Review the isolated path

For a standalone staff review, download [Matter-Helpdesk.zip](preview/Matter-Helpdesk.zip), extract it and open Matter-Helpdesk.html. The file embeds the React workspace and fictional records. It opens on Overview. Choose Inbox to review a delivery-change conversation, two linked tickets and a staff-only note. Demo drafts stay in the tab and never enter the provider transcript.

Use the existing fictional action fixture and existing-login preview. A disposable local PostgreSQL instance on 65436 and MongoDB on 60999 are prerequisites for the full HTTP rehearsal. The server integration test below uses an in-memory PostgreSQL instance and requires no listener.

1. Install the locked client and server dependencies. In `client`, run `REACT_APP_SUPPORT_WORKSPACE=true REACT_APP_SUPPORT_FIXTURE=true npm run build`. The fixture client checks the server's fictional marker. Failed API calls display an error and a retry control.
2. On the existing isolated fixture environment, start the action fixture with `CUSTOMER_SERVICE_TEST_ISOLATED=true CUSTOMER_SERVICE_ACTION_PREVIEW=true node server/scripts/customerServicePreview.js` if its fictional source manifest does not exist. Stop the fixture before starting the existing-login preview so its database can be copied.
3. From the repo root run `CUSTOMER_SERVICE_TEST_ISOLATED=true CUSTOMER_SERVICE_APP_LOGIN_PREVIEW=true node server/scripts/customerServicePreview.js`. It verifies the preserved fictional database copy, adds a synthetic account with two subscriptions and source messages, and binds to loopback. Use the existing preview staff login in its private manifest.
4. In **Customers → Support workspace → Inbox**, open **Fictional workspace account**, select a customer message and choose **Create ticket**. Pick a kind, topic, issue detail, owner and next action with a Dubai due time. Save progress and reload the ticket URL. Check Activity, the sibling request and the original chat status. Repeat with a non-supervisor to check permissions.
5. In Settings, add a type under an existing topic, create a ticket with it, then rename and archive the type. The ticket keeps the name and reviewed template recorded when staff classified it. Archived types remain available for historical filtering.

The DigitalOcean production website build and production API enable the workspace by default. The website switch is `REACT_APP_SUPPORT_WORKSPACE` in GitHub Actions variables. The web API switch is `CUSTOMER_SERVICE_SUPPORT_WORKSPACE` in its existing shared server configuration. Set both to `false` and deploy to disable the staff workspace.

For staging and local environments, set both switches to `true` to enable the workspace. Set both to `false` when deploying a staging API in production mode with the workspace disabled. Keep the fixture requirement for fictional builds. Set the GitHub Actions variable `REACT_APP_SUPPORT_SOURCE_URL` to the corresponding source revision available to staff and verify the link from Settings. The Customer Service PR checks exercise isolated ticket actions and compile the enabled workspace without live credentials.

## Routes and contracts

All workspace pages share the existing staff layout and login. Browser paths below are relative to `/customer-service/workspace`. API paths are relative to `/api/customer-service`.

| Browser path | Reads | Writes or handoff |
| --- | --- | --- |
| Root, `tickets` | Root redirects to Tickets. `GET /workspace/tickets` returns filtered, authorized counts and rows. `GET /owners` and `/requests/definitions` supply names and options. | New ticket opens Inbox. Customer ID, search, view, type, priority, sort and pagination travel in the URL. |
| `overview` | Ticket aggregates, `GET /request-follow-ups` and `GET /request-report`. Open work, staff-entered due times, workload and outcomes are permission scoped. | Count links open ticket views. The offline workflow examples open a source-linked date-change ticket and the bag customer’s profile. Staff using live data select their permitted conversation or customer. An overdue next action and an active policy warning are separate values. |
| `inbox` | `GET /conversations`, `/conversations/:id`, `/requests?queue=conversation`, `/workspace/conversations/:id/account`, `/customers/:customerId/context`. | `POST /requests` uses the selected captured message. Unresolved contacts can have message-linked tickets without a customer join. Split issues and Spam / Vendor use the original workflow. Staff reply delivery and chat status are managed in Gallabox. The isolated composer saves unsent drafts per staff member and source conversation. |
| `tickets/:requestId` | `GET /requests/:id`, `/requests/:id/insights`, permitted source history and revalidated account context. | Existing `POST /requests/:id/commands` handles the Actions tab, resolution, reopening, ownership, follow-ups, progress, priority and classification. Advanced request options retain their exact legacy handoff. |
| `users`, `users/:user_id` | `GET /customers`, `/customers/:customerId/context?conversationOffset=...` and all-status scoped ticket queries. The profile retains separate subscriptions and exact related operational profiles. | Conversation pages remain exact-account and staff scoped. Staff select a source-linked ticket before accessing operational records. |
| `operations` | `GET /workspace/tickets/:id/operations` with kind and a pagination cursor. The server checks the original app permission, permitted ticket and current verified account. | The versioned `link_operation` command persists a typed reference, source message, user, actor and time in support history. The adapter reads MongoDB. |
| `knowledge` | Searchable, explicitly preview-only staff instructions bundled with the client. | Approved operating articles need publication and an owner. |
| `settings` | `GET /requests/definitions` returns active form options, the full historical catalog, reviewed template mappings and policy activation states. | Supervisor-only `PUT /requests/definitions/ticket-types` uses a version and stable command ID. Reuse a reviewed template within the selected group. |

Supabase remains the support system of record. The catalog uses the existing canonical rules and command storage. The customer key remains an opaque string, including leading zeros. Gallabox contact IDs, conversation IDs, canonical customer IDs, Mongo IDs, staff subjects and subscription IDs retain their original meanings. Operational reads require a current matched contact plus a reconciled upstream user. Navigation overrides, unresolved contacts and conflicting evidence cannot establish that authority. Delivery and collection reads accept the exact upstream ID or a verified local customer reference when the operational row lacks an upstream ID. Bags require exact local customer IDs and recorded customer custody.

## Changed code

| Area | Files |
| --- | --- |
| Shell, routes, screens and scoped styling | `client/src/App.js`, `client/src/components/Layout.js`, `client/src/pages/support/` |
| Historical classification rendering and notices | `client/src/components/customerService/requestTopics.js`, `client/public/licenses/support/` |
| API, persistence and permissions | `server/routes/customerService.js`, `server/routes/customerServiceCustomers.js`, `server/models/ServiceRequest.js`, `server/config/customerServiceTopicTags.js`, `server/services/customerServiceRequests.js`, `customerServiceTicketTypes.js`, `customerServiceWorkspaceReads.js`, `customerServiceStaffAuth.js`, `customerServiceCloudDirectory.js`, `customerServiceCloudInbox.js` |
| Isolated fixture, tests and test-only dependency | `server/scripts/customerServiceAppLoginPreview.js`, `server/scripts/supportWorkspacePreviewRecords.js`, `server/services/customerServiceWorkspace.test.js`, `client/src/pages/support/SupportWorkspace.test.js`, `client/scripts/checkSupportWorkspaceStyles.cjs`, server package and lock files |
| Route inventory and handoff | `docs/traceability/ROUTES.md`, `docs/traceability/routes.json`, this document |

## Historical verification and remaining connections: 2 December

- The isolated PostgreSQL test exercises signed staff-token verification, permitted and denied reads, opaque user IDs, distinct subscriptions, saved evidence, sibling preservation, duplicate retries, version conflicts, historical types and unset priorities. The Mongo test boundary checks exact model filters, a wrong target, wrong-message rejection, a denied role and one saved link after a retry. Run `node --test server/services/customerServiceWorkspace.test.js` from the repository root after installing server dev dependencies.
- Across all 294 Customer Service server tests, 285 passed and nine returned the sandbox's loopback listener error. Every failing test returned `listen EPERM` for 127.0.0.1. The generated route inventory also passed its consistency check.
- An in-process React shell rehearsal exercised the real Express support routes and canonical PostgreSQL command transaction. All nine new view URLs mounted. The stable entry, Back, active navigation, mobile navigation dialog, Add type, ticket creation, saved progress and re-opening Activity passed. The six original Customer Service routes opened their original views. The rehearsal used synthetic staff and cached React/router packages, a DOM environment and an in-process transport. The rehearsal used React 19.2.6 and React Router DOM 7.18.0. A deployed session, browser layout engine and physical devices remain separate acceptance checks.
- Source comparisons at 1440 and 390 px checked 18 layout properties, including panel widths, chat padding, table spacing, detail tabs and responsive layout. The ticket row uses the approved 82 px density. Reproduce the checks with `node client/scripts/checkSupportWorkspaceStyles.cjs /path/to/extracted/prototype`. A side-by-side pixel review of both widths is outstanding. The local browser rejected the file URL, the sandbox denied loopback listeners, and several locked npm archives were unavailable. The production CRA build, HTTP refresh, native keyboard and touch review remain open.
- Run the client regression suite and `npm --prefix client run build` with the exact locked dependencies. Repeat the preview using a real staged staff login, a denied staff account and a permitted source/Mongo pair. Check current source freshness, the recorded join, the exact operational ID and actual legacy handoff. Check the current deployment workflow state and running release before rollout.
- Provider sends, delivery receipts, tag writes and provider automations have no new adapter. Operational mutations require an approved endpoint, existing staff grant, retry contract and verifiable source result. A collection request records intent. Verified physical receipt, bag custody and cross-day rescheduling need their own evidence.
- Historical tickets without a verified stored upstream ID are excluded from the account ticket filter. Any backfill requires separate reconciliation. Reviewed contact links with narrower proof stay in the existing review flow. Staff need approved articles before using the knowledge base as policy.
- The next acceptance step is for the repository maintainer to run the locked build and isolated browser review. Staff acceptance and updates to the existing staff review pack follow that review. This branch records engineering evidence only.
