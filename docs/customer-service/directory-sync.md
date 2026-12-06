# Customer and subscription directory refresh

## Current account-read candidate, 4 December 2026

**CHANGE PREPARED, Asia/Dubai.** The 4 December implementation adds read-time account recovery against the existing canonical Supabase directory. Its first release exposed a read-capacity regression; the prepared follow-up preserves these matching rules while eliminating repeated whole-roster and account-proof scans. Current deployment and authenticated recovery receipts belong to the maintained Matter Change Register. The original direction is F56 in the maintained [facts and constraints](https://docs.google.com/document/d/1CCDpZAO3ixXdjv853RWWdaFUt4Aw3oCYpEI0JbQ006o/edit). Engineering verification is separate from MC-012 operating acceptance and MC-014 measured staff benefit. See the [workspace routing, account states and capacity checks](support-workspace.md#current-candidate-4-december-2026).

### Three independent source clocks

| Source | What advances it | What it does not establish |
| --- | --- | --- |
| Published Nutrition roster | A successful, reconciled full publication from the authorized source machine | Continuous coverage of users registered after the publication, or a saved Gallabox contact link |
| Gallabox contact and conversation capture | The existing hosted capture worker | A refreshed Nutrition roster or current subscription entitlement |
| Subscription API | A new lookup by verified upstream User ID, with the directory status index cached for up to 30 seconds | The identity of an unresolved contact, physical collection or an executed refund |

Publishing the roster does not rewrite `servicesourcecontacts` or captured conversation identity. The new fallback addresses that separation during reads. It keeps strict existing captured proof first. Where no such proof exists, it requires exactly one original `gallabox_api` contact, its native ID/scope and observation time, and an unambiguous exact normalized phone/email match to the current primary Nutrition profile. Current telephone and WhatsApp-number fields also participate. Saved historical profile and delivery identifiers only block collisions. Names, message wording and subscription state are not identity evidence.

Automatic recovery requires exactly one ready manifest, its successful observation and active generation, full-directory/reconciled/source-pages-exhausted flags, and source/customer totals that agree with the published roster. A numeric or inconsistent upstream account key cannot supply authority. The exact string `user_id` is preserved, including leading zeros. Reviewed proof, an active manual link/unlink override, duplicate contact rows, conflicting identifiers and stale or reassigned thread evidence block new automatic recovery.

This is a read-only match. It does not change source contact rows, messages, existing proof, worker ownership or historical tickets. The inbox applies the same identity before counting/filtering/pagination. Scoped customer discovery and ticket/operation checks retain the existing staff authorization and reject a directory-generation change during the request. A match on an assigned conversation does not expose its unassigned sibling conversations.

Identifier ownership is aggregated once per normalized phone or email before contact matching, then consumed through one exact kind/value lookup. An identifier shared by multiple accounts still blocks recovery, including collisions with historical or ineligible profiles. This avoids expanding every contact against every matching alias. Each match carries its original unique contact evidence through the aggregation, avoiding a second join that could repeatedly scan the contact set. Latest reviewed decisions use an exact contact-ID lookup; an absent decision remains distinct from a present decision with a missing or unknown operation. The capacity fixture covers unique identifiers, large shared-identifier groups and recorded link decisions, with exact results, a query-work limit and unchanged source records.

Inbox and customer-directory reads consume a single materialized lookup keyed by the exact provider scope/contact-ID tuple. Inbox captured-proof contacts and their latest decisions also use exact-key lookups. Empty or missing keys retain the prior unmatched semantics, and Inbox recovery remains limited to native Gallabox contacts after the existing captured-proof checks. Both queries disable JIT only within their read-only transaction; no global database setting or identity rule changes.

### Unavailable and unmatched are different results

An unavailable manifest, failed account request or failed source check must display **Account check unavailable**, with refresh/retry. When no established captured proof exists, missing completeness evidence or mismatched roster totals also make the account check unavailable. Existing strict captured proof retains its prior validation path. An unavailable check is not evidence that the account does not exist. A completed check against an available complete population with no verified match displays **Account not linked**. Contradictory or explicitly reviewed evidence uses **Account needs review**. A customer can have a valid account with no current subscription and still need support or bag collection. Staff may retain the captured message in an unlinked ticket without inventing a customer join.

The specific contact in the 4 December screenshots still requires an authenticated comparison of its original provider identifiers and current Nutrition account. Screenshot activity alone does not prove the exact account, a missing source row or the cause of an unlinked state.

### Future registrations and PR #286

[PR #285](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/pull/285) introduced the full eligible Nutrition roster and live subscription context. [PR #286](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/pull/286) prepares a separate hosted roster path behind `CUSTOMER_SERVICE_LIVE_NUTRITION_ROSTER`. Its recorded provider check found no supported all-customer resource at `GET /api/v1/customers` with the integration configuration. That flag remains off until a supported authenticated source and complete pagination are verified.

The contact-read candidate does not depend on enabling PR #286 and does not close its provider gap. The canonical read validates the published manifest independently of that API flag. It now avoids profile expansion and identifier ownership work when the existing completeness check fails; it does not relax completeness or publish a replacement roster. The complete report is read from its one manifest row rather than copied into every account row during proof processing. Global subscription-link evidence remains in the source manifest and is unchanged. Newly registered users still require a subsequent authorized full roster publication. Captured unmatched contacts can then be evaluated against that new complete generation without altering original capture evidence. The source-enabled owner must verify a new account and a changed-subscription account against Nutrition Admin after any authorized publication.

## Prepared hosted contact observation, 4 December 2026

**CHANGE PREPARED; hosted activation blocked.** The repository's hosted-capture
helper saves native conversations and messages but previously omitted their
source-contact observations. The prepared correction obtains the current native
contact with the existing bounded `GET contacts/{id}` reader during each selected
capture job. That reader checks the exact account and contact ID. One scoped
contact lookup is shared within a worker run, including failures, then discarded
before the next run. The existing 12-job and 35-second selection limits remain.

Only that complete current contact observation supplies the saved phone, email
and multiplicity flags. Partial discovery fields and historical message sender
phones cannot establish current contact authority. An empty current identifier
clears a retained older value; multiple current values retain an ambiguity flag.
Existing source-contact IDs, saved account IDs, reviewed proofs and staff link or
unlink decisions are preserved. The observation is committed with its page through
the existing hosted transaction and revision history. A failed or mismatched
contact GET leaves that job's source records and page checkpoint intact for the
existing retry path. Duplicate scoped source-contact rows also stop the job.

Ordinary queued work can therefore populate a missing contact when the current
provider record is available. The existing complete-roster and exact-identifier
read proof must still pass before an account is linked. Recent/open discovery and
the normal refresh schedule bound which contacts receive work; this change does
not establish complete historical coverage or repair a particular live customer
by itself.

The scheduler targets the separately deployed Supabase `gallabox-capture` Edge
Function. Its deployed source, entry point and version are not in this repository
and have not been verified for this candidate. An API or web merge cannot activate
the helper change. Before hosted activation, the source owner must provide the
existing function package, verify its integration and provider contact-read
permissions, and review the deployment through its existing publisher. Acceptance
requires one ordinary captured contact and its exact account read, retained
source/review history, and a failed-provider retry. No manual backfill, checkpoint
reset or additional collector is part of this preparation.

Local verification on 4 December used fictional provider responses and the tracked
PostgreSQL schema in PGlite. The missing-contact cases failed before the correction.
After the correction,
`node --test services/customerServiceHostedCapture.test.js services/customerServiceGallabox.test.js`
passed 37 tests with no failures or skips. These checks cover a missing contact on
an already-saved message page, current versus historical phone precedence, empty
and multiple current identifiers, partial discovery during a contact-read failure,
exact account scope, collisions and retained reviewed decisions. The existing
native PostgreSQL integration fixture also models the additional current-contact
GET; running that fixture and activating the actual hosted function remain
separate gates.

## Existing publication procedure

Workspace Users searches the published Nutrition roster, including eligible users with no subscriptions. Profile and ticket views read the same subscription API as Customer Management using the verified User ID. The directory status filter uses a complete API index cached for up to 30 seconds. Opening or refreshing a profile performs a new lookup. Source errors leave the account and its ticket history available.

An empty verified subscription response may report either zero pages or one empty
page, as accepted by the existing Gallabox subscription reader. Both conventions
mean an available source with no returned subscriptions. Extra pages, continuation
links, inconsistent counts, duplicate subscriptions and mismatched exact customer
IDs still make the source unavailable. This compatibility correction is covered
by synthetic account and directory regressions. It does not prove the cause of a
particular live account's unavailable result or establish provider completeness,
and it neither links contacts nor changes customer records. The existing staff
screen and journey remain applicable; release/provider acceptance stays separate.

Run the operator on the machine that already has authorized read-only access to Matter Nutrition. It uses the existing local MySQL reader to capture one repeatable-read snapshot of eligible users, subscription ownership and import evidence. It reads the paginated subscription API and verifies the subscription details and owners. Gallabox capture runs separately.

Sign in with the official Supabase CLI and link a private working directory to the existing Matter reporting project. Set `MATTER_DIRECTORY_SUPABASE_WORKDIR` to that working directory. Set `MATTER_DIRECTORY_API_CONFIG_PATH` to the existing private Matter API configuration file, or supply the existing `MATTER_API_BASE_URL` and `MATTER_API_TOKEN` to the operator. Keep all credentials on their owning machine.

Use the approved local read-only Python reader that accepts a query JSON file and a private output file. First run a comparison from the repository root.

```sh
node server/scripts/customerServiceSyncFromLocal.js --check "$MATTER_DIRECTORY_MYSQL_READER"
```

Use `--apply` for an authorized publication. It collects both sources again, stages the records privately, then commits the source snapshots, customer rows, directory manifest and revision in one database transaction. Existing delivery-only profiles retain their own dates. A failed comparison keeps the previous directory active. The receipt contains the generation, observation time and counts. Reload a newly registered account and an account with a changed subscription in the staff workspace and compare them with Nutrition Admin.

Roster freshness follows the last successful publication from the source-enabled machine. Subscription freshness follows the live API read.
