# Matter API integration

## Gallabox phone-to-current-subscription lookup

`POST /api/integrations/gallabox/subscription-lookup` is a read-only machine lookup.
It uses a dedicated server-only `GALLABOX_SUBSCRIPTION_LOOKUP_KEY` (32–256
characters), supplied in `X-API-Key`. No staff JWT, upstream MATTER token, delivery
API key or query-string key is accepted. Without configuration it returns 503.
Generate a new random 32-byte key privately, save it in the server's shared
environment and Gallabox's private header configuration, and do not commit or
share it. Configure it before the reviewed web release; a normal managed handoff
loads the shared environment without restarting the GPS/import job owner.

Gallabox API Call configuration:

```text
Method: POST
URL: https://matterapp.online/api/integrations/gallabox/subscription-lookup
Header: Content-Type: application/json
Header: X-API-Key: <dedicated private lookup key>
Body: {"phone":"{{recipient.phone}}"}
```

Synthetic success example (not a live lookup result):

```json
{"success":true,"data":{"customer_id":"42","subscription_id":"20","subscription_status":"active"},"source":"matter","checked_at":"2026-12-03T08:00:00.000Z"}
```

After a successful test, map `data.subscription_id` to Gallabox's subscription-ID
variable and `data.customer_id` to its customer-ID variable. Confirm the selector
syntax against the actual Gallabox response UI. Only continue on HTTP 200 with
`success:true`; clear any previously saved ID on failure. Route not-found results
and conflicts to staff review, never default to the first subscription.

Phone discovery uses **only the MATTER API**, including customers absent from the
internal delivery database. No internal Customer query, saved email or saved
subscription link is used. The verified `/subscriptions` list does not include
phones and no native upstream phone filter has been verified. Instead, reconcile
every list page and read its subscription details, matching exact normalized full
international/UAE-local numbers. Never match a last-nine-digits suffix or name.
This covers the MATTER subscription population, not registrations with no
subscription or a subscription detail with no usable phone.

The resulting phone-to-permanent-customer-ID index is private, process-local
memory for at most five minutes after a complete source scan. A configured
managed web API prepares it at startup and refreshes it every two minutes;
legacy GPS/import owners, local preview and unconfigured processes do not start
that timer. Shutdown clears the timer and aborts outstanding scan reads. Concurrent
cold requests share one scan. Nothing is stored in MongoDB or Redis; no addresses,
emails or complete profiles are retained in the index. New or changed source
phones appear on the next completed refresh; separate source reads are not an
atomic snapshot. A scan can itself take up to two minutes. Distinct permanent IDs
sharing a phone return 409. Multiple
subscriptions for one permanent customer are checked as that customer's renewals.
After discovery, read that permanent ID's subscriptions and current details again
on every lookup, verifying owner, requested phone, status and business dates.
No cached subscription ID is returned without these fresh reads. A changed
current phone invalidates the index and returns a conflict.

“Current” means exactly one standalone `active` or `paused` subscription whose
verified `starting_date` through `cycle_end_date` includes today in the shared
business timezone. Embedded upcoming plans, future/expired plans, cancelled-only
records and missing dates are not silently selected. This is not an entitlement
or delivery-eligibility decision: cancelled plans can still be owed deliveries.

Discovery is bounded to ten pages / 1,000 subscription details, with at most eight
simultaneous detail reads and a two-minute scan deadline. It runs outside the
Gallabox HTTP request. Without a usable index, the endpoint promptly returns
HTTP 503 `LOOKUP_PREPARING` with `Retry-After: 10` while the scan continues.
Existing valid indexes remain usable during refresh, but no partial index is
published and an expired index is never used as fallback. A failed refresh is
reported as a safe source error when no usable index remains. Current-customer verification is bounded
to three pages / 300 summary records and five active/paused details. Ignored
permanent-ID filters, duplicate IDs, changing totals, partial metadata and
mismatched identity fail closed. Fresh per-customer verification has an eight-second deadline;
outstanding work retains its concurrency slot until it actually settles. Keep
Gallabox's request timeout long enough for that verification where configurable.
Limits remain 60 authenticated calls/minute and two concurrent lookups per web
process; overlapping handoff processes have independent indexes and budgets.
`checked_at` describes the final result check, not an atomic directory snapshot.
Results are no-store and expose only permanent ID, subscription ID/status, source
and check time—no addresses, macros, staff tokens or raw provider errors.

HTTP outcomes: 400 invalid input; 401 wrong/missing key; 404 customer/current
subscription unavailable; 409 ambiguous/unverifiable identity or dates; 429 rate
limit; 502 invalid upstream response; 503 unconfigured/unavailable/bounded-limit;
504 deadline. This direct-source revision requires its own provider/live Gallabox
acceptance after the reviewed release. The URL, request body, private key and
`data.subscription_id` mapping are unchanged. Fixture tests send no
WhatsApp messages, mutate no customer/delivery records and start no background job.

Warm-up fix (4 December): a real authenticated production check returned
`LOOKUP_TIMEOUT` after 25.05 seconds on the previous request-bound scan. This is
evidence that the old cold-scan budget is insufficient, not a missing customer or
invalid Gallabox key. The revised managed-web-only warmer needs new live timing
acceptance. In Gallabox, handle `LOOKUP_PREPARING` by clearing any prior ID, waiting
ten seconds and retrying the same lookup (at most twelve warm-up retries, then
staff review). Other failures use the existing failure path; never continue with
a missing or previously saved ID. A web deploy can initially return preparing
while its new process builds the index. Preparation is separate from general API
health readiness and does not delay website availability or restart GPS/import jobs.

## Customer profile allergens (24 November 2026)

Website Customer Management displays the subscription detail's `allergens[].name` as red badges with white text in the macro/dietary profile card. Allergens have their own labelled section; `exclusions[].title` stays in Dietary Restrictions. No allergen names are inferred from exclusions or internal preferences. Missing or empty allergen arrays produce no badges and do not imply a verified allergy-free profile.

This applies to every selected website customer, not a specific subscription. Each profile reads `/api/matter/subscriptions/:id`, whose server handler fetches the corresponding Matter API detail. Internal customer/database allergy fields never supply these badges. Profile-switch coverage verifies different API allergen lists, an empty list and a missing list, even when internal allergy records exist.

## Customer Management labels (23 November 2026)

Customer type appears as a blue `New`/`Returning` badge in the profile header after the customer name, rather than inside Matter customer details. The header's subscription status and `Renews` badges are removed. The same type badge is retained on list cards; the dropdown remains below search.

Named customer tags appear as rounded badges to the left of the customer name in the profile header. Badge tints use Matter's supplied tag colour, with a blue fallback. Tags are no longer listed in the Matter customer details box; no placeholder badge is shown when there are no tags.

The staff screen titled **Customer Management** is `WebsiteSubscription.js` at `/website-subscriptions` (and `/:id`). Its Customer type dropdown sits directly below search, alongside a refresh control. It reads types, tags, source update time and upcoming plans directly from the existing Matter list/detail API, including subscribers without an internal customer match. Search also includes type and tag names; the Upcoming plan tab combines with the type filter and existing controls. Refresh reloads both list and selected profile. The older `/customers` logistics directory also displays captured labels as described below.

Customer Management captures `customer_type`, named `customer_tags` and `upcoming_plan` from every verified page of the Matter subscription list. Opening the page or using Refresh as an admin, super admin, manager or dispatcher invokes `POST /api/customers/matter-metadata/refresh` (also requires the existing customers permission). Other permitted readers see saved labels. Refreshes share an in-process request and have a one-minute success cooldown; no new scheduled job is enabled.

The snapshot is stored in `Customer.matterMetadata`, exposed by `GET /api/customers`. Match by saved permanent `matterCustomerId`, or an exact saved subscription link when no permanent ID exists. Multiple subscriptions for one permanent ID remain unresolved; names, email and phone do not assign these labels. Unlinked/manual customers remain available with type “Not provided.” The refresh neither creates customer/delivery records nor changes internal plans, addresses or entitlements.

`updated_at` is Matter's source update clock, not a plan start date. Older source responses cannot overwrite newer snapshots; concurrent requests also compare capture clocks and saved identity links at the write boundary. Unchanged snapshots generate no customer writes. Read the complete list instead of relying on `updated_since`, because an upcoming plan has its own update clock. Missing fields stay unknown or preserve previous supplied values; explicit null/empty values clear labels. Failed/partial pagination preserves saved data and produces an inline retry warning.

The Upcoming plan filter and badge use `upcoming_plan.starting_date` against today's Dubai calendar date (including today); a past start is excluded. Do not infer paid service from subscription status. Missing start dates remain explicitly unavailable. Customer type filtering combines with search and existing plan/status filters. Profiles show source update/capture times, type, tags, upcoming plan name, subscription and start date.

Scope check: this changes the existing logistics Customer Management page (`client/src/pages/Customers.js`) and MongoDB customer labels. It does not change the separate Customer Service components, Supabase directory, conversation identity, actions or reports; the shared Customer Service review pack remains applicable to that unchanged journey. Local acceptance covers persistence, pagination failures, identity/renewal ambiguity, date rules, filters, profiles and saved-data recovery. Live provider reads verified these list fields; deployment and real staff acceptance remain separate.

## Upcoming profile section (24 November 2026)

Website Customer Management includes a keyboard-accessible, collapsible **Upcoming** section below the customer header. The upcoming plan name and `starting_date` remain visible when collapsed. Expanding shows the nested subscription's plan/status, dates, meal and delivery counts, breakfast/snacks, calories/macros, red allergen badges, exclusions, delivery window, every supplied address and coordinate, delivery schedule/pauses, prices/discount/VAT and payments. Matter Core portions are labelled as food weights.

Every value comes from the selected current subscription response's `upcoming_plan`. The view does not fetch the scheduled ID directly, write data, or fill missing upcoming fields from current-plan/internal records. Empty and unavailable sections are explicit. Changing customers resets the disclosure. Current plan controls remain separate; the upcoming details have no pause or invoice actions.

This app reads live subscription/nutrition/delivery data from Matter's own
backend (the website people subscribe through) and, in one place, writes to
it (pausing a subscription's deliveries). It's the source of truth for a
customer's macros, meal plan, snacks/day, breakfast inclusion, delivery
address/window, and subscription status — the internal `Customer` collection
in this app never duplicates that data long-term; it only caches it and
cross-references it.

- External API base URL: `https://backend-v2.matternutrition.xyz/api/v1`
- Auth: static bearer token, not a per-user login
- Code: `server/services/matterApiService.js` (the only place that calls
  Matter directly), `server/routes/matterApi.js` (exposes a subset to the
  authenticated client app), `server/services/matterNutritionLookup.js`
  (stale-subscription-id fallback, see below)

## 1. Configuration

Set in `server/.env` (or `.env.local` to override):

```
MATTER_API_BASE_URL=https://backend-v2.matternutrition.xyz/api/v1
MATTER_API_TOKEN=<bearer token>
```

If either is missing, `matterApiService.client()` throws immediately
(`Matter API is not configured...`) rather than making a request with no
auth — every call site should expect that error and surface it, not retry.

## 2. Calling it from server code

Always go through `matterApiService` (default export, already instantiated —
`import matterApiService from '../services/matterApiService.js'`). Never call
`axios` against Matter directly from a route; the service centralizes auth,
the 15s timeout, and error-message formatting.

| Method | What it does | Cost |
| --- | --- | --- |
| `listSubscriptions({ page, pageSize, email, customerId, updatedSince })` | One page of subscriptions (list/summary fields only — no macros, no address detail) | 1 call |
| `getSubscription(subscriptionId)` | Full detail for one subscription — macros, plan, addresses, delivery_schedule, exclusions, everything | 1 call |
| `getSubscriptionNutritionByEmail(email)` | Macros/calories/snacks/plan/meal_frequency/breakfast_included/addresses/delivery_window/exclusions/name/phone for the subscription matching this email | 2 calls (list then detail), **cached 15 min** per email |
| `getSubscriptionNutritionBySubscriptionId(subscriptionId)` | Same shape, looked up directly by subscription id (for a customer manually linked via `Customer.matterSubscriptionId` because their internal email doesn't match Matter) | 1 call, **cached 15 min** per subscription id |
| `getSubscriptionPauses(subscriptionId)` | Current pause state for a subscription | 1 call |
| `createSubscriptionPause(subscriptionId, { pausedDays, chosenDays, reason })` | **Writes.** Reschedules real deliveries — 1-for-1 swap, `pausedDays`/`chosenDays` must be equal length. Sends a fresh `Idempotency-Key` per call | 1 call |
| `listAllSubscriptions()` | Pages through the whole subscription list (list-level fields only) | N calls (~1 per 100 subscriptions) |
| `findSubscriptionsWithDeliveryInRange(startDateKey, endDateKey)` / `findSubscriptionsWithDeliveryOnDate(dateKey)` | Every active/paused/cancelled-but-still-owed subscription with a scheduled delivery in that date range, per its own `delivery_schedule` | Expensive — full detail fetch for every candidate subscription, concurrency 20. On-demand only, never on page load |
| `listActiveCustomerContacts()` | name/email/phone/address for every active subscription | Expensive — full detail for every active subscription. On-demand only |
| `listActiveSubscriptionFinancials()` | `gross_paid`/`currency` per active subscription | Expensive, on-demand only |
| `listActiveSubscriptionAnalytics()` | plan name/created date/zone per active subscription | Expensive, on-demand only |

Anything marked "expensive" exists because Matter's list endpoint doesn't
carry the field you need — there's no bulk endpoint for macros, addresses, or
delivery schedule, so getting that data for many subscriptions means one
detail call per subscription. Don't call these from a request that runs on
every page load; they're meant for export buttons / admin-triggered reports.

### Error handling

```js
import matterApiService, { describeMatterApiError } from '../services/matterApiService.js';

try {
  const data = await matterApiService.getSubscription(id);
} catch (error) {
  const message = describeMatterApiError(error) || 'fallback message';
  // ...
}
```

`describeMatterApiError` turns Matter's `{ error: { code, message } }`
response shape into readable text, with two codes specifically handled:
`UNAUTHENTICATED` (bad/missing token) and `WRITE_NOT_ALLOWED` (pause writes
are currently restricted to a single pilot customer on Matter's side).

### Resolving "which address do I deliver to"

A subscription can have several saved addresses. Use
`selectBestAddress(subscription.customer_addresses)` — it picks the one
flagged `current_delivery_address: true`, falling back to the most complete
active/primary address if none is flagged. Don't just take
`customer_addresses[0]`.

### Stale `matterSubscriptionId` (subscription renewals)

When a customer renews, Matter can issue a **new** subscription id — the old
one then 404s. Don't call `getSubscriptionNutritionBySubscriptionId` directly
for a customer with a manual link; go through
`getNutritionForLinkedSubscription(subscriptionId, email)`
(`server/services/matterNutritionLookup.js`) instead. On a 404 it retries by
email, and if that finds a different (newer) subscription id, it relinks
every `Customer` still pointing at the dead id — so the next lookup goes
straight to the right one, with no manual re-linking needed in Customer
Management.

### Caching

`getSubscriptionNutritionByEmail`/`BySubscriptionId` cache their result in
Redis (`config/cache.js`, `cacheGet`/`cacheSet`) for 15 minutes — shared
across every browser tab/staff member, not per-session. Macro/plan data
changes on the order of days, not minutes, so this is safe; a customer who
edits their plan on Matter's site may take up to 15 minutes to show the new
values in Kitchen List. Cached on success only — a `null`/not-found result is
never cached, so a customer who gets a subscription mid-shift isn't locked
out.

## 3. Internal HTTP routes (for the client app)

Mounted at `/api/matter` (`server/routes/matterApi.js`), all behind the
normal staff JWT (`protect` — see `middleware/auth.js`), none of these are
public:

| Route | Maps to | Used by |
| --- | --- | --- |
| `GET /subscriptions` | `listSubscriptions` | Subscriptions list page |
| `GET /subscriptions/nutrition-by-email?email=` | `getSubscriptionNutritionByEmail` | Kitchen List/Counting nutrition enrichment |
| `GET /subscriptions/nutrition-by-subscription-id?subscriptionId=&email=` | `getNutritionForLinkedSubscription` | Same, for manually-linked customers |
| `GET /subscriptions/delivery-on-date?date=&dateTo=` | `findSubscriptionsWithDeliveryInRange` | Kitchen auto-populate-missing job |
| `GET /subscriptions/all` | `listAllSubscriptions` | Subscriptions list status tabs, Reports counts |
| `GET /subscriptions/financials` | `listActiveSubscriptionFinancials` | Subscription & Sales dashboard |
| `GET /subscriptions/analytics` | `listActiveSubscriptionAnalytics` | Customer Analytics & Reports |
| `GET /subscriptions/active-contacts` | `listActiveCustomerContacts` | Contacts export |
| `GET /subscriptions/:id` | `getSubscription` | Subscription detail view |
| `GET /subscriptions/:id/pauses` | `getSubscriptionPauses` | Subscription detail view |
| `POST /subscriptions/:id/pauses` | `createSubscriptionPause` | Skip-a-delivery-day flow (menu selection link) |

Every route responds `{ success, data }` on success and
`{ success: false, message, error }` on failure, with the upstream Matter
HTTP status forwarded when available (so a Matter 404 reaches the client as
a 404, not a generic 500).

### Background delivery imports (2026-11-20)

**Date-specific schedules (2026-12-04).** Import destinations come from each
`delivery_schedule` entry's `address_id`, resolved against `customer_addresses`,
and its own `delivery_window` in `Asia/Dubai`. An explicitly referenced deleted
address remains usable. The subscription-level current address/window describe
the route day and must not be substituted for missing date-specific values.
Duplicate dates, ambiguous/missing address IDs and missing windows stay unresolved.
Booking observations use the same dated values, retaining all original evidence.
This applies to hourly sales/deadline captures as well as imports: a new read
with missing dated fields remains unresolved and never falls back to route-day
values. Already stored observations remain unchanged. Delivery-comparison
resolution metadata uses the requested date and labels its proposal as dated.
Date-specific kitchen inputs (including nested preparation metadata) use the same
resolution and window. Kitchen fallback reads send the selected production date
to `GET /api/matter/subscriptions/kitchen-inputs`; fresh preparation inputs from
a different or unspecified date cannot substitute their route-day metadata.

The POST also accepts `{ "scope": "all_future" }`. The server chooses tomorrow
in Dubai as the first date and imports every finite active entry in current and
paid upcoming schedules. It discovers the roster once, imports four independent
customer calendars at a time, keeps each customer's dates and customer creation
serial, and retains database-enforced subscription/customer/date uniqueness.
Legacy/manual stop checks also run when an internal customer profile has to be
created. Existing-stop name refreshes preserve recorded proof and compare the
saved name, identity, operational revision and evidence fields at write time.
It drains all workers before releasing ownership on interruption. The Deliveries
control offers **Selected date** and **All future schedule dates**. Add
`scope=all_future` to the status query to restore the latest whole-schedule job;
the response includes `scope`, `kind` and the starting `date`. Normal date status
queries exclude scheduled reviews and whole-schedule jobs. Saved comparisons
and error examples are bounded to 100 each; totals remain complete.
If a queued request starts after Dubai midnight, discovery advances to the next
still-future day; `result.discoveryStart` records the actual start. Dates that
become current during processing are skipped. Inserts and name corrections recheck
eligibility after ownership checks and transaction setup, including transaction
retries; an all-future job cannot change today's stop after crossing midnight.
Matter v1.2 defines embedded
`upcoming_plan` records as paid and explicitly omits unpaid/cancelled upcoming
plans. Import eligibility follows that provider contract; booking payment
evidence is verified separately from its financial fields.

The retained background-job owner queues reviews for tomorrow at **09:00 and
20:00 Dubai**, independently of the legacy 06:00 import setting. Set
`MATTER_DELIVERY_REVIEWS_ENABLED=0` to disable these reviews. Each slot has a
persistent unique `scheduleKey`; startup catches up elapsed slots for the current
Dubai day, failed enqueueing is retried, and the common worker lease prevents
overlapping imports/reviews. Only tomorrow's pending/assigned Matter stops with
verified identities and no completion/photo evidence can change. Address, pin,
time and name changes retain the assignment, set a change flag and append an
old/new audit entry. An explicit paused schedule entry cancels the stop; an
absent subscription/date or failed lookup never does. A verified direct renewal
may update the subscription link for the same permanent customer while retaining
the immutable original import keys and booking evidence. A server-only immutable
`matterBookingLineage` entry is appended atomically with each verified direct
renewal; reporting validates the customer/date and complete replacement chain,
preserving original observations and their references. Normal delivery inputs
cannot supply that field, and ordinary delivery responses omit it. Blank provider
names never erase an existing name. Other identity conflicts
require dispatch review. Writes compare the operational revision, status,
assignment and proof fields, and include reporting events in the same transaction
when capture is enabled. Controlled review fields are cast before bulk/raw writes,
avoiding free-text address hooks that could clear a provider-confirmed pin. Renewal
identity changes and lineage appends remain atomic with reporting capture enabled
or disabled. Completed/in-progress/manual-cancelled stops remain
unchanged. The write callback rechecks tomorrow eligibility after awaited work
and on transaction retries; a review that crosses Dubai midnight stops with an
incomplete result and preserves the remaining stops. This release does not automatically restore a cancelled stop if the
customer later unpauses it; dispatch must review that case.
Automatic page synchronization applies the same current/future completion/photo
protections, including write-time proof checks. It defers identity changes on
observed bookings to the verified review path. Identity-changing writes also
require observation/lineage arrays to remain empty, so a concurrent first capture
cannot be bypassed even when it preserves `updatedAt`. Dispatcher pin edits record
their address binding transactionally. Reviews also recognize older map corrections
from the latest linked GPS-change receipt and timeline, provided no subsequent
address change occurred and the saved coordinates still match that receipt.
Only valid pins for the same address ID and address text override Matter's pin.
Driver/manual-map saves and propagation store that provenance on each delivery,
so an absent or failed optional Customer pin cache cannot erase the correction.
Pin propagation drops obsolete coordinate aliases. Dated destination/pin changes
clear `location`, `coordinates`, `latitude`/`longitude`, `lat`/`lng` and `mapsUrl`
alongside a superseded saved pin; the old values remain in the review timeline.
Customer-cache reuse requires the same nonempty address text and matching address
IDs (or both IDs absent for legacy rows). An unpinned new address therefore cannot
fall back to a different provider address whose formatted text happens to match.
Import matching checks permanent Matter customer identity before subscription or
contact heuristics, rejects conflicting/duplicate permanent links, and checks the
matched profile's legacy stops before creating a new customer/date obligation.
When a legacy profile has no permanent link, an exact saved subscription link
(including the provider's verified direct predecessor) or
verified email match persists it with a guarded update before importing. Changed
links and phone/name-only matches require review rather than claiming an identity
or creating a replacement profile. Renewals can then retain that internal profile
even when subscription/contact details change.
The separately approved historical
current-values override remains available without replacing booking identities.

Releasing only the managed web/API does **not** update the retained import/GPS
job owner. Schedule acceptance requires its separately approved release and live
09:00/20:00 execution checks. Local fixtures and a one-time import do not prove
those timers are active.

`POST /api/matter/import-deliveries` accepts `{ "date": "2026-11-22" }`
and now returns **202** with `{ success: true, data: { id, date, status,
progress } }`. It queues a request rather than waiting for every subscription
read and delivery write. Consumers of the old synchronous response must poll
for the final `result` instead of reading `created` from the POST response.

Use `GET /api/matter/import-deliveries/jobs/:id` for one attempt, or
`GET /api/matter/import-deliveries/status?date=YYYY-MM-DD` to restore the latest
attempt after a reload. All three routes require an active staff JWT and an
admin, super_admin, dispatcher or manager role. The Deliveries page polls and
checks progress every three seconds while a job is queued/running and every
60 seconds when idle or finished. A local submission restarts fast polling
without waiting for the idle timer; an earlier in-flight read cannot overwrite
the accepted queued job. Jobs started by another staff member are discovered
on the next idle check. Both polling endpoints are included in the generated
traceability catalog for route matching and error activity classification.
The page
quietly refreshes rows once per terminal job ID, without entering the page's
loading branch or starting another standardization request. The parent retains
handled job IDs through control remounts caused by manual refresh or errors.
If a quiet row refresh fails, the page retains the last loaded rows, selections
and import results/controls. An inline warning labels the sheet as the last
loaded version and offers a quiet sheet-refresh retry. A successful retry
clears that warning; initial/foreground loading errors retain the existing
full-page error behavior.
Delivery reads also carry increasing request IDs. Only the latest request for
the selected date may apply rows, prune selections or show errors. Foreground
loading ownership is tracked separately so a superseding quiet read can release
the spinner, and an older response cannot clear a newer foreground spinner.
Sunday meal records still follow the
existing Saturday/Sunday combined dispatch rules.

Jobs and their result/progress snapshots are retained in MongoDB's
`matterimportjobs` collection. Status is `queued`, `running`, `completed`,
`incomplete` or `failed`; phases are listing pages, checking calendars,
importing deliveries and finalizing. Calendar verification progress is not a
count of deliveries created. Results retain failures, skipped destinations,
missing delivery windows and review comparisons; finishing does not resolve
those cases or establish dispatch readiness.

The import worker checks MongoDB every five seconds. It first reads
`matterimportjobs` for either a queued job or a running job whose lease has
expired. When neither exists, the tick ends before taking the worker lease.
An idle tick makes zero job or lease writes and creates no audit entries.
This matters because the activity logger records attempted updates even when
they match no job. A job queued just after the read is eligible on the next
poll. Eligible jobs still go through the shared lease and conditional writes.

**Regression check.** Run `node --test server/services/matterImportJobService.test.js`
from the repository root. The test counts attempted writes during repeated idle
polls, then enqueues a job and verifies that the same worker completes it. The
Matter import worker PR check runs this suite alongside the index tests below
against a disposable MongoDB 7 instance.

**Production verification.** After rollout, confirm every import worker is
running the release containing this change. Observe a quiet period spanning
several five-second polls with no queued or expired job. In
`activity_audit_events`, filter that time window by `occurredAt` (UTC ISO
strings) and `record.type = MatterImportJob`. Expect zero new
`record_change_started` / `record_not_changed` pairs from idle polls.
Then follow the next staff-requested import by job ID and confirm its progress
and final status remain visible. Existing audit rows still occupy storage.

The model declares `{ status: 1, createdAt: 1 }` for oldest-queued claims and
`{ status: 1, leaseUntil: 1 }` for expired-running recovery. These use the
existing Mongoose schema/index initialization mechanism (`Job.init()` on the
enqueue path); no new production index-deployment command is introduced.
An isolated MongoDB 6.0 check seeded 20,000 completed jobs with no eligible
jobs, initialized the actual model, and explained the worker's findAndModify
claim and multi-update recovery commands without hints. Winning plans used
`status_1_createdAt_1` and `status_1_leaseUntil_1`, respectively; both examined
zero documents and zero keys, with no collection scan or blocking sort.

To repeat against a disposable local MongoDB only, set the test-only variable
`MATTER_IMPORT_TEST_MONGO_URI=mongodb://127.0.0.1:PORT/matter_import_index_test_local`
and run `node --test server/models/MatterImportJob.indexes.test.js` from the
repository root. The integration case refuses non-loopback/non-test database
names, does not load app environment files, and drops its synthetic database
on completion. It is skipped without that variable. This is isolated query-plan
evidence, not verification of deployed production indexes.

A unique active date key coalesces duplicate clicks. The import control mounts
only for the staff roles authorized by the endpoints; a denied status request
stops polling and displays a permission warning rather than suggesting a job
is running. Interrupted attempts display their last saved phase, processed
count and any available write/skip/failure counts, including known zero counts.
The recovery view also includes saved customer-creation, delivery-write-failure
and discovery-failure counts; missing counts remain unknown rather than zero.

A shared Mongo lease
serializes workers across PM2 processes; heartbeat and ownership checks fence
further work after ownership loss. Queued jobs survive restarts. A running
job whose lease expires is marked interrupted, retaining its last saved
progress; it is not silently resumed. Staff can retry using a new attempt,
which uses the existing delivery duplicate checks and leaves the old result
available. A failure between a database write and the next progress update
can leave the progress snapshot behind the actual delivery count, so retry
rechecks stored deliveries rather than trusting that count.

New imported deliveries carry server-owned immutable identities for the source
subscription/day (`matterImportKey`), internal customer/day
(`matterImportCustomerKey`) and, when available, permanent Matter customer/day
(`matterImportSourceCustomerKey`). Partial unique MongoDB indexes enforce the
existing one-stop-per-customer/day import rule at insertion, even when a paused
worker resumes after a replacement imports a renewed subscription. The
permanent identity also protects against an internal customer-link change.
The importer explicitly awaits all three indexes before processing new records;
an unavailable index blocks those writes rather than allowing an unprotected
insert. Only collisions on these identities count as already imported; other
write failures remain failures. Single and bulk manual HTTP requests strip
these keys, including nested/dotted paths and rename attempts, before writes.
Historical and manual/CSV rows without a key
are outside the partial index and still use the existing lookup checks. No
historical backfill or completed-record rewrite is performed.

The same complete counts snapshot is saved after each processed subscription
and before finalization, so interruption during finalization does not lose
already-imported, already-scheduled, failed or address/window skip counts.

The worker consumes explicitly queued requests and does not enqueue dates
on startup. `MATTER_IMPORT_ENABLED` still controls the separate daily/startup
schedule; when already enabled, it now queues requests through the same
worker. It remains disabled by default. If scheduled enqueueing fails, an
in-process retry retains that exact service date and backs off from one minute
to a maximum five-minute interval. A newer daily service date does not replace
the pending older date, and repeated attempts for the same date are coalesced.
Once MongoDB accepts a job it is durable; a retry not yet accepted by MongoDB
is held only by the running scheduler, not a separate durable journal.
The script-only
`runImportMatterDeliveriesOnce` helper still runs directly and must not be
used concurrently with the queue.

No new environment variables are needed. This changes delivery import
execution and its UI, not Customer Service topics, lookup results, provider
messages, cancellation authority or the saved API base URL. Incomplete
upstream discovery still creates no deliveries. This change does not
implement issue #12 reconciliation or authorize deployment or live testing.

## 4. Cross-referencing Matter subscriptions with internal customers

Matter has no concept of this app's internal `Customer` records — matching
one to the other (so Kitchen List can pull live macros for a customer who
only exists internally, or so a menu-selection sign-in can find a
subscription by email) is handled separately by
`server/services/customerMatchService.js` (manual link → email → phone →
name cascade) — see that file's own comments, not duplicated here.

## 5. Known gotchas (learned the hard way, keep in mind before changing this code)

- **`meal_frequency` vs `total_meals`**: `subscription.plan.meal_frequency` is
  the per-day meal count; `subscription.total_meals` is for the whole
  billing cycle. Don't divide the wrong one by days.
- **`cancelled` subscriptions can still be owed deliveries.** A `cancelled`
  status means the customer won't renew, not that service stopped — they're
  owed deliveries through `cycle_end_date`. Every place that filters by
  subscription status (`findSubscriptionsWithDeliveryInRange`, etc.) includes
  `cancelled` alongside `active`/`paused`, gated on `cycle_end_date`, never
  excluded outright.
- **`subscription_status: 'paused'` doesn't mean every day is skipped** — the
  per-day `delivery_schedule[].status` is the real source of truth for
  whether a specific date has an active delivery.
- **List rows can be sparser than detail.** The list/summary endpoint's
  `name`/`email` can be blank even when the full detail record has them —
  bulk matching code prefers `detail.data.name`/`detail.data.email`, falling
  back to the list row only if detail has nothing either.


## Matter-only kitchen and menu identity (2026-10-20)

Matter's permanent `customer_id` is the kitchen account identity. A subscription
ID identifies a billing cycle and may change on renewal; it is a current source
reference, not a customer account key. Email verifies menu sign-in and discovers
the permanent ID. Subsequent customer lookups use that ID against Matter.
Exactly one active subscription can resolve a renewal; ambiguous or missing
results stay unresolved, rather than selecting by array position/name/phone.

`MenuSelectionRecord` stores per-menu meal choices, skips, notes and explicit
kitchen adjustments, keyed by `weeklyMenuId + matterCustomerId`. It retains
`matterEmail` and the current `matterSubscriptionId` for traceability. New records
have no Internal Customer reference. The partial unique index prevents creating
a second kitchen account when a subscription renews. No Internal Customer
collection read, create, update or save is part of kitchen preparation, menu
sign-in/submission, assignment, selection viewing, editing or deletion.
Existing legacy fields remain stored for history and are not customer profiles.
The Internal Customer Management meal-profile endpoints remain separate legacy
admin features; kitchen and menu clients do not call them.

Matter supplies customer names, contact/address/window details, plan, nutrition
targets, daily meal/snack entitlements, breakfast inclusion, exclusions and dated
delivery eligibility. Local menus/recipes/portion tables and approved selection
adjustments supply the food calculations. Ordinary meal frequency includes
breakfast; Core main meals and extra breakfast use the existing separate rules.
Core protein/carbohydrate targets are food weights; its missing fat target is
normal, and final meal macros come from the approved weight lookup. Required
missing fields cannot be replaced with Internal defaults. Subscription detail's
`allergens: [{id, name}]` is the only customer-menu allergy source; `exclusions`
remains a separate preference list. An explicit empty allergen array means none
recorded. Missing or malformed allergen data is unavailable and blocks customer
meal selection/submission until Matter can be verified. Both the browser and
server check stored recipe/component metadata, including private ingredients;
customer-submitted flags cannot waive an allergen block. Internal Customer
allergy profiles are never queried or merged in this flow.

Kitchen Paper displays the Matter allergy labels alongside exclusions in
Excel and below exclusions in PDF and Word. Auto-assignment checks the dated
recipe and component tags against the recorded allergies before choosing a dish,
including in fallback pools. A conflicting saved choice stays visible for
review and blocks the production download.

Kitchen auto-assignment for Matter Core ignores dietary exclusions and still
checks recorded allergies on meals, breakfasts and snacks. For Matter Core,
only an allergy conflict in both scheduled snack pools can trigger the three
fallback snacks. Other plans also check dietary exclusions.

Legacy partner assignment based on Internal
Customer membership is disabled; these members need verified Matter accounts.

Customer menu links use the full subscription detail's nested `upcoming_plan`
for scheduled renewals. Its `starting_date` switches the dated meal allowance,
plan, exclusions and allergens; its active delivery calendar determines which
days can open. List summaries do not supply meal counts, and a scheduled plan's
standalone detail endpoint may return 404 before activation. Verify the nested
permanent customer ID and replacement link; unavailable or ambiguous inputs
must not be inferred from the current plan. A menu spanning two plans keeps one
customer/menu record, with authoritative `matterSubscriptionId` and
`isUpcomingPlan` saved on each selected or newly auto-assigned meal. Staff tags
show Selected upcoming plan or Auto assign upcoming plan. Submission rechecks
each dated allowance and allergy profile; browser subscription IDs are ignored.
Missing exclusions remain unavailable and block selecting/saving meals for
affected dates; only an explicit empty exclusion array means no exclusions.
Pause previews and confirmation route each day to its applicable subscription
and block resume dates with active deliveries on either plan. No live pause
writes were used to validate this behavior; scheduled pause acceptance remains
subject to Matter's API response.

`GET /api/matter/subscriptions/kitchen-inputs` requires staff authentication and
accepts `customerId` (permanent Matter ID), or email for discovery. It reads Matter
fresh and never relinks Internal records. A legacy selection's captured
subscription ID may help establish a missing identity only when Matter still
verifies it. Unlinked old selections cannot be recovered by guessing an Internal
name or email. A stored selection by itself is not proof of a currently active
Matter account or of service on a particular day.

A confirmed empty subscription lookup by permanent customer ID returns
`MATTER_SUBSCRIPTION_UNAVAILABLE` (404), keeping the identity separate from
subscription availability. This does not prove whether an account was cancelled
or expired. After a complete selected-date delivery roster is verified, a linked
account absent from that roster is marked not scheduled and excluded from the
incomplete-production warning. An outage, partial roster, or missing identity
cannot trigger this exclusion. A renewed account is included as soon as Matter
schedules delivery for that date; cancelled accounts still owed a scheduled
delivery remain included too.

Selections GET also checks approved recovery archives. A recreated unlinked alias
is omitted only when its retained Matter-linked selection exists and it adds no
meal choices, notes, or pauses beyond the archived copy. Reads never delete or
recreate records. A changed alias remains visible for staff review. Old processes
must still be updated to stop writing the legacy copies.

Preparation (`POST /api/menus/:id/auto-populate-missing`, `freshInputs: true`)
performs a complete Matter roster/detail read. The date's calendar status governs
eligibility. Incomplete discovery fails before preparation can be called complete.
The same source read returns `kitchenInputs`, `kitchenRoster`, and `rosterComplete`;
these are reused by permanent customer ID rather than fetching every customer a
second time. Assignment writes only MenuSelectionRecord. Exact legacy records
identified by Matter email or a still-valid captured subscription can receive
the verified permanent ID there; Internal customer records are never consulted.
Multiple matching selections require review, and existing skips are preserved.
The summary cache excludes the source payload.

Both kitchen date controls select the same day; reselecting it preserves loaded
selections. Immediate day downloads reuse that exact verified load version for
up to 60 seconds, including source timestamps and current local adjustments.
They still verify roster coverage and required portion inputs. Different dates,
older versions, failed refreshes and incomplete preparation require a fresh
Matter read. This is bounded request-local memory, not persistent/offline data.
Download progress/errors appear next to the buttons, and failures can be retried.

Address resolution is shared: one current address wins; without a current flag,
exactly one active address is allowed. Multiple candidates remain unresolved.
Address identity, written details and coordinates stay together. Unsupported
categories retain their source value with a null local location type.

`GET /api/matter/subscriptions/:id/delivery-comparison?date=YYYY-MM-DD` remains a
bounded, read-only dispatch/admin comparison of a saved delivery and Matter.
This separate delivery reconciliation endpoint may inspect Internal delivery and
profile records; it is not used by kitchen/menu customer lookup. It never applies
changes. Matter currently supplies no proven historical/future address/window
activation contract, so dated comparisons report UNKNOWN. Future cutoff behavior,
historical exceptions and live runtime/persistence verification remain separate
requirements before closing issue #11. No production migration/backfill or live
customer correction was performed for this change.

### Shared kitchen and delivery names/windows (2026-10-21)

`POST /api/matter/standardize-deliveries` takes `{ date: "YYYY-MM-DD" }`
and is restricted to admin, super admin, dispatcher and manager roles. The
delivery page calls it in the background on date selection/refresh. Saved rows
load immediately; changed rows are reloaded after synchronization. Requests for
the same date are coalesced and successful results reused for 60 seconds.

For today's/future Matter deliveries, a complete Matter date roster supplies
the name and delivery window. Matching uses the permanent
Matter customer ID, with an exact subscription link allowed for older rows.
Internal profiles supply identity links only. Ambiguous/missing accounts are
reported without guessing. Names use the same casing rule as kitchen output;
window minutes and Dubai date boundaries are preserved. Updates change only
name, scheduled time and Matter identity references, with concurrent edit/status
guards. In-flight records are retained. Owner explicitly approved replacing
completed historical names and scheduled times with current Matter values on
2026-10-21, starting with the week of October 12; earlier dates remain intact.
Historical views resolve the current full subscription by permanent
customer identity, not an expired subscription or name/email guesses. These are
current values, not evidence of a historical window. Stored early/late fields
and affected driver KPIs are refreshed when the scheduled time changes; actual
completion times are preserved. This synchronization does not apply address,
pin, driver or route changes.

### Subscription & Sales Dashboard (2026-10-21)

The dashboard and monthly Excel report use `GET /api/matter/sales-dashboard`
with inclusive Dubai `from`/`to` dates (maximum 400 days). Subscription/report
permissions are required. `POST /api/matter/sales-dashboard/refresh` verifies
the complete paginated list and full details for every returned subscription,
including paused subscriptions. Partial/failed source reads retain the prior
capture and return an error. Refreshes are coalesced for 60 seconds per process.
The page loads the saved report first and reuses a verification younger than
15 minutes; the explicit Refresh button requests a new source verification.

`MatterSalesSnapshot` preserves complete source observations. Unchanged source
data only updates its last-verification timestamp; changed data appends an
observation. Payment IDs are deduplicated by permanent customer ID across
subscriptions and observations. Observed receipts use payment date and currency,
not delivery date or `gross_paid` divided by calendar days. Accounts disappearing
from Matter do not erase observed payment history. Older accounts absent before
capture began cannot be reconstructed. Invalid, conflicting, non-AED and changed
payment-status records are reported for review rather than silently valued at
zero. Comparisons require capture coverage for both periods; seven-day trends
compare seven days against the preceding seven days.

Future pending deliveries can receive an independent `matterRevenue` capture:
subscription/customer IDs, source hash, capture time, plan, paid amount,
`total_deliveries`, currency and allocated unit value. Captures never replace an
existing allocation or backfill completed work from today's prices. Allocation
requires an unambiguous single active payment matching `gross_paid`; multiple
payments without entitlement allocation history, or an observed same-subscription
pricing change without an effective date, require review. Recognized allocated
revenue includes only completed deliveries with a valid pre-service capture.
Historical missing prices stay unavailable, distinct from a verified free plan.
Changing editable names, scheduled times or subscription links never rewrites
the financial capture. Ordinary delivery input cannot supply/overwrite captures,
and driver-facing delivery queries exclude them; only the authorized sales report
selects pricing information. New imports use a fresh saved capture where available;
an hourly background job and dashboard refresh collect source observations and
capture upcoming deliveries without depending on driver completion/network flows.

Active subscription counts and plan distribution come directly from Matter.
Subscription starts include only the last seven days through today and are
labeled as starts, including renewals, not first-time customers. The API does not
provide a complete renewal cohort, first-subscription history, or payment-to-plan
revision allocation contract. Renewal rate therefore remains explicitly
unavailable; the dashboard never infers 100% from absent expired subscriptions.

Additional completed deliveries beyond a captured paid entitlement are flagged
`additional-delivery-excluded`. They remain in delivery history and report
details, with a separate `additional` total, but do not increase included order,
completed-delivery, unpriced-delivery or revenue totals. Entitlement usage spans
the captured subscription period, including earlier completed deliveries outside
the selected report month. Failed/cancelled/pending deliveries do not consume
completion entitlement. A new pricing hash does not reset the allowance; a new
subscription has a separate allowance. Missing/conflicting period or entitlement
history requires review instead of granting extra paid deliveries. The dashboard
lists additional entries separately, and monthly exports include explicit flags,
excluded totals and an Additional deliveries worksheet. No delivery is deleted
or automatically billed for exceeding the allowance.

### Historical pricing verification from existing Matter records

The one-time August–October backfill uses `matterSalesHistory.js`. It reads
current subscriptions plus the historical subscription IDs already saved on
completed deliveries. A backfill requires a unique permanent customer/contract,
matching Matter service date in the returned delivery calendar, bounded cycle
dates, one active payment matching the paid amount, an integer delivery
entitlement and payment on/before the service date. A saved subscription link
cannot silently fall through to a newer renewal. Conflicting locally observed
pricing versions, multiple payments without separate entitlement allocation,
missing/ambiguous records and customer identity conflicts remain unresolved.

Verified backfills use `matterRevenue.state = verified-history`, with the actual
verification/capture time, exact service date, payment ID and an evidence hash.
They do not pretend the price was captured before service. Evidence is retained
in `matterhistoricalpricingevidence` and changes in
`matterhistoricalpricingbackfillaudits`; originals are backed up before applying.
Existing captured/verified prices are preserved. Only this evidence-backed state
can recognize historical revenue after a late verification; ordinary late
captures remain unavailable. Verified history also consumes the same subscription
entitlement, so additional deliveries remain excluded from paid totals.
