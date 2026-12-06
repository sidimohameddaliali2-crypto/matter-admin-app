# Database (PostgreSQL)

This is the target relational schema for the move from MongoDB to the DigitalOcean Postgres 18 cluster. The migrations in `server/db/migrations/` are the single source of truth. This page explains why the schema is shaped the way it is, so a constraint is never relaxed without knowing what it protects.

Status: designed and checked in CI, not yet applied to any live database. Modules switch from Mongo to Postgres one at a time (order, loading and switching at the end).

## The big picture

```mermaid
flowchart LR
  HT["Hellotree platform<br/>(user id, subscription id)"]
  C["Customer"]
  A["Address"]
  S["Subscription<br/>(the meal plan for one cycle)"]
  SD["Plan day<br/>(what we owe that day)"]
  D["Delivery"]
  DR["Driver<br/>(staff who sign in)"]
  V["Vehicle"]
  B["Bag"]
  L["Deposit ledger"]
  ST["Other staff<br/>(admins, kitchen, ops)"]

  HT -- "gives each customer one user id" --> C
  HT -- "gives each plan a subscription id" --> S
  C -- "has many addresses, each from a date" --> A
  C -- "has many subscriptions" --> S
  S -- "renews into the next one" --> S
  S -- "owes one plan day per date" --> SD
  SD -- "is fulfilled by a delivery" --> D
  D -- "goes to one address" --> A
  DR -- "drives many deliveries" --> D
  DR -- "is assigned a vehicle" --> V
  D -- "carries bags" --> B
  C -- "pays and gets back deposits" --> L
  ST -- "changes plans and deliveries (logged)" --> S
```

Read it left to right: Hellotree creates the customer and the plan; the plan says what we owe each day; a delivery fulfils that day, a driver carries it, and bags and deposits are tracked on their own. Drivers and other staff share one `users` table, kept separate from customers.

## Changing the schema

1. Add a new file `server/db/migrations/<YYYYMMDDHHMMSS>_<what>.sql`. Never edit a migration that has been applied anywhere.
2. Update this page in the same pull request: the diagram if tables or links change, and the business-rules table for any new or changed constraint.
3. Add or adjust a check in `server/db/tests/` when you add a rule.
4. CI (`Database schema checks`) applies every migration to an empty Postgres 18 and runs the checks. It also fails a PR that changes a migration without changing this page.

Run the same check locally against an empty, throwaway database:

```sh
DATABASE_URL=postgresql://postgres@localhost:5432/scratch server/db/check-migrations.sh
TEST_PG_ADMIN_URL=postgresql://postgres@localhost:5432/postgres node --test server/db/*.test.js server/db/load/*.test.js
```

Applying migrations to a real database: `node server/db/migrate.js` (from `server/`, with `MATTER_DATABASE_URL` and `MATTER_DATABASE_CA_FILE`). It records each applied file and its SHA-256 in `schema_migrations`, applies only new files, each in its own transaction, and refuses to run if an applied file was edited or removed, or if the database already has tables but no `schema_migrations` (so it can never be pointed at the raw Mongo copy by mistake). `--status` lists what is pending without changing anything. `schema_migrations` is the runner's own bookkeeping, created by the runner, not by a migration.

Rolling back: until a module is switched over, Mongo remains its live source, so switching that module back is a flag change. After a module is live on Postgres, a fix is a new forward migration. Each migration is applied in one transaction (`psql -1`), so a failed apply leaves nothing behind. Code comments are not allowed in this repo, so a migration that cannot be reversed is listed here instead:

| Migration | Reversible? |
|---|---|
| `20261205160000_initial_schema` | Yes while no module uses Postgres: drop the database and switch the flag back |
| `20261205190000_data_exceptions` | Yes: drop `data_exceptions` and the `customers_code_is_real` constraint |
| `20261205200000_failed_stop_reports` | Yes: drop the four `failed_stop_*` columns and `delivery_evidence_failed_stop_complete` |
| `20261206090000_collection_off_schedule_reason` | Yes: drop `delivery_collections.off_schedule_reason` |

## Core entities

```mermaid
erDiagram
  customers ||--o{ subscriptions : "is on"
  customers ||--o{ customer_addresses : "delivers to"
  subscriptions ||--o{ subscription_days : "owes, day by day"
  subscriptions ||--o{ subscription_events : "history"
  subscriptions ||--o{ subscription_address_periods : "address from a date"
  customers ||--o{ deliveries : "receives"
  subscriptions ||--o{ deliveries : "fulfilled by"
  deliveries ||--o{ delivery_events : "timeline"
  deliveries ||--o{ delivery_bags : "uses"
  bags ||--o{ bag_events : "history"
  customers ||--o{ bag_deposit_ledger : "deposits"
  customers ||--o{ menu_selections : "chooses meals"
  weekly_menus ||--o{ menu_selections : "for week"
  users ||--o{ deliveries : "drives"
  users ||--o| employees : "pay and leave"
```

`users` are our staff and drivers (people who sign in). `customers` are the people we feed. They are separate tables on purpose: different sign-in, permissions, privacy rules and lifecycle. The upstream platform keeps them apart too (`users` for customers, `admins` for staff).

## Business rules and the constraint behind each

| Rule | Why | Enforced by |
|---|---|---|
| Customers, deliveries, bags and invoices are never hard-deleted | History, disputes and accounting need them (owner decision, 2026-12-05) | `forbid_delete()` row and TRUNCATE triggers; `archived_at` |
| Every Matter delivery belongs to a known customer | 3,521 deliveries in Mongo pointed at no customer | `deliveries.customer_id` FK + CHECK for company `Matter` (any letter case) |
| A customer's code can change; linked records follow | Codes change on merge; links use the permanent id | FKs on `customers.id`, code is a label |
| The upstream user id identifies a customer | It is the shared identity across systems (owner decision) | `customers.matter_user_id` UNIQUE; required unless `identity_source` is `legacy` or `manual` |
| A subscription is the meal plan for one cycle | Plan history must survive renewals | `subscriptions`, one row per upstream subscription, `replaces_matter_subscription_id` chain |
| A subscription, delivery or selection carries the same upstream user as its customer | Stops a plan or delivery being attached to the wrong person | composite FK `(customer_id, matter_user_id)` → `customers(id, matter_user_id)`, ON UPDATE CASCADE |
| A delivery or meal selection only uses a subscription of its own customer | Stops one customer's plan being fulfilled for another. Known gap: manual and legacy subscriptions have no `matter_subscription_id`, so deliveries cannot link to them yet | composite FK `(customer_id, matter_subscription_id)` → `subscriptions(customer_id, matter_subscription_id)` |
| Only tasks and bag collections carry a task type | Collections created by the app are `Collection` + `Bag Collection` | `deliveries` CHECK on `task_type` |
| Manual and legacy subscriptions need no upstream ids | Not every plan came from the upstream platform | `matter_subscription_id`, `matter_user_id` and `replaces_matter_subscription_id` are nullable unless `source = 'matter'` |
| `subscription_days` is what the customer is owed; deliveries fulfil it | Delivery jobs drifted from the plan in Mongo | separate tables; deliveries never replace day records |
| "Won't renew" and "stopped" are different | Upstream uses one ambiguous "cancelled" | `subscriptions.renews` vs `status = 'terminated'` + `terminated_at` |
| A missing upstream record never means cancelled | 404s and empty responses were read as "no subscription" | `subscriptions.sync_state` (`missing_upstream`), status left unchanged |
| Addresses change on a date, as a whole | Text, structure and pin drifted apart; past days lost their address | `customer_addresses` (new row per change), `subscription_address_periods` |
| One delivery per subscription, day and slot | Re-running an import must not duplicate | unique `(matter_subscription_id, service_date, slot)` |
| A delivered job keeps its subscription cycle | A sync once re-pointed completed deliveries to newer renewals | `keep_delivery_lineage()` trigger |
| A failed stop keeps the driver's reason and note, and the last report stays after a later delivery | Reasons were silently dropped in Mongo, so staff never saw why a stop failed; what happened afterwards is in the delivery history | `delivery_evidence.failed_stop_*` columns: reason limited to `kitchen`, `location`, `other`; note at most 1,000 characters; a report always has a reason and a time |
| A bag pickup outside Tuesday, Friday or Saturday says why | Pickups normally run on those three days, but emergency and customer-requested pickups happen on other days and must still reach the driver. Staff give a short reason so the exception is visible later | `delivery_collections.off_schedule_reason`: blank not allowed, at most 500 characters. The app requires it for a new pickup on another day (from Bag collections, Deliveries or the MCP tool) and writes a history entry naming who booked it and when; a reschedule or follow-up keeps its reason in the delivery history instead. Older pickups have none |
| Offline replays cannot overwrite newer changes | Driver and offline updates overwrote each other | `deliveries.version` (optimistic lock) |
| Deposits are a ledger | A stored balance cannot be audited | `bag_deposit_ledger`, append-only, signed amounts |
| History and money rows are append-only | Audit | `forbid_change()` row and TRUNCATE triggers on `subscription_events`, `bag_deposit_ledger` |
| A bag's `lifecycle_state` is its source of truth | Owner decision | `bags.lifecycle_state` CHECK (nullable until the backfill; then NOT NULL in a later migration) |
| Pay and leave live on one employee record | Owner decision | `employees` |
| Raw GPS points kept 60 days; daily route summaries forever | Owner decision; storage | A scheduled purge job (not a constraint) using the BRIN index on `recorded_at`; `vehicle_daily_routes` kept |
| Audit log holds human actions only | Owner decision | application rule in `server/observability/` (not a constraint) |
| A customer code names one real customer | 97 Mongo deliveries for 22 different people sat under the bare code `CUST-`, the Add Delivery form's default | `customers_code_is_real` CHECK (no blank or bare `CUST-`) |
| Data we cannot reconcile is tracked, not parked in files | Customers with no upstream account, ambiguous upstream matches and shared or broken codes need an owner and an outcome | `data_exceptions`: one open row per problem, closing needs `resolved_by`, `resolution`, `resolved_at`; never deleted |

## The upstream platform (Matter Nutrition, built by Hellotree)

Customer accounts and subscriptions are created in an external MySQL platform built by outside developers (Hellotree). We cannot change it, so we treat it as an untrusted upstream:

- Every payload lands unchanged in `upstream_inbox` first, with a unique `dedupe_key`. A translator maps it into our tables. Its schema never leaks into ours.
- Upstream ids are unique columns (`matter_user_id`, `matter_subscription_id`), never our primary keys.
- `source_updated_at` on synced rows: an update older than what we have is recorded as `stale` and skipped.
- A periodic full roster read reconciles what pushes missed.

Known upstream design problems (from its schema captured on 2026-11-01) and how we guard against each:

| Upstream problem | Our guard |
|---|---|
| `subscription.user_id` is nullable with no foreign key; draft checkouts create owner-less subscriptions | `matter_user_id` required on upstream subscriptions; owner-less drafts are not imported |
| Only 49 foreign keys across 120 tables | Declared FKs on every link between core entities (a few legacy text references, such as `delivery_bags.bag_code`, stay labels) |
| Money in `double`, `int` and even `varchar` | `numeric(12,2)` everywhere, currency column |
| Card tokens stored on subscription rows | We store no payment secrets |
| Phone and profile fields repeated on users, subscriptions and imports | Contact lives once, on `customers` |
| "Cancelled" flag, status id and termination time can contradict each other | `renews`, `status`, `terminated_at` with CHECKs |
| Day overrides record the admin as free text with a date only | `subscription_days.changed_by_user_id` + `changed_at` (upstream text kept separately) |
| Two "current address" pointers that disagree; API gives no effective date | Dated `subscription_address_periods` |
| `valid_till_date` and the API's cycle end disagree | One `cycle_end_date`, reconciled and flagged as `conflict` when sources disagree |
| Several overlapping change-request tables | One `subscription_events` history: requested vs effective vs failed |
| Stored balances next to their ledgers | Balances are sums of ledger rows |

### Customers the upstream platform does not know

Some customers predate the upstream platform (the February 2026 Excel import) or were added by hand. They are real customers and stay in `customers` with `identity_source` `legacy` or `manual`, which is the only case where `matter_user_id` may be empty. A customer who stops ordering is archived (`archived_at`), never deleted.

Anything we cannot settle automatically goes into `data_exceptions` instead of a spreadsheet:

| `kind` | Example |
|---|---|
| `no_upstream_account` | An active customer with no upstream user, kept as `legacy` until someone confirms |
| `ambiguous_upstream_match` | Email and phone point at different upstream users |
| `shared_customer_code` | One code used for several people (the `CUST-` bucket) |
| `bad_customer_code` | A code made from an email address |
| `unknown_customer` | A delivery whose customer code matches no customer |

`status` is `open`, `resolved` (fixed) or `accepted` (left as is on purpose, with the reason in `resolution`).

Field mapping from the upstream schema into `subscriptions`:

| Our column | Upstream source |
|---|---|
| `matter_subscription_id` | `subscription.id` |
| `matter_user_id` | `subscription.user_id` = `users.id` (API `customer_id`) |
| `replaces_matter_subscription_id` | API `replaces_subscription_id` (MySQL `upcoming_for_subscription_id`, reversed) |
| `plan_name`, `preset_plan_name` | `plans.title`, `preset_plans.title` |
| `plan_length_days`, `days_per_week` | `plan_days.number`, `days_per_week` |
| `cycle_end_date` | `valid_till_date` (API `cycle_end_date`) |
| `amount_paid`, `vat_amount`, `bag_deposit` | `amount`, `vat_amount`, `bag_price` |
| `subscription_days.status` | `is_active` / `is_paused` / `is_resumed` flags, collapsed to one value |

Not copied: card tokens, coupon internals, `pending_renewal_payload`, repeated phone numbers, and body metrics (height, weight, date of birth).

## Conventions

- Primary keys keep the Mongo `_id` (24 hex, domain `object_id`), because the Android app and stored links use it. New rows get the same shape from `new_object_id()`.
- Fixed value lists are `text` + CHECK. Times are `timestamptz`; business days (Asia/Dubai) are `date`.
- jsonb only where the shape is genuinely free (evidence, raw payloads, UI blobs), never for anything we filter or join on.
- Every table with `updated_at` has a touch trigger.
- Archiving a delivery frees its subscription day and slot, and its import keys, for a replacement (as deleting it did in Mongo).
- Single-document state (such as `MealCreationState`, `MatterSalesSnapshot`) lives in `app_state`; TTL caches (such as `KitchenProductionSnapshot`) in `cache_entries`. Customer Service and driver-audit tables stay in Supabase.

## Module switch order

Mongo stays the live source for a module until that module is switched. There are no dual writes: until the switch, Postgres holds a rehearsal copy that can be rebuilt at any time. Modules move in this order, so a module only references tables that are already in Postgres:

| Module (`PG_MODULES` name) | Tables | Before it can switch |
|---|---|---|
| `people-fleet` | `users`, `driver_profiles`, `user_push_tokens`, `employees`, `employee_deductions`, `leave_requests`, `vehicles`, `fuel_logs`, `incidents` | Every reader of the User model (about 86 files, including `populate('driver')` and friends) reads through the new module code; a home for driver KPIs (see below) |
| customers | customers, addresses, subscriptions and their child tables | Merge customers that share one `matterCustomerId`, link plans made outside Hellotree, load the `CUST-` bucket as `LEGACY-UNSPLIT` with a `data_exceptions` row, keep pre-Hellotree customers as `identity_source` `legacy` |
| menus | menu items, weekly menus, presets, selections | |
| partners | partners, spaces, members, invoices | |
| deliveries | deliveries and their child tables, handoffs | `Delivery.deleteMany` in `routes/deliveries.js` becomes archiving |
| bags | bags, events, refunds, stock counts | |
| events | events, Yellowblock | |
| operations | GPS, audit log, outbox, jobs, leases, caches | |

Then Mongoose is removed, a final Mongo export is archived, and Atlas is shut down.

Customer ids must match `^[1-9][0-9]*$` before the customers load. Correcting a subscription id is blocked once one of its deliveries is done, by design.

### Loading a module

`node server/db/load/load.js <module> --yes` reads the raw Mongo copy (`LOAD_SOURCE_URL`, the `matter_prod` database: one table per collection, `id` + `doc` jsonb in canonical Extended JSON) and writes the real tables in `LOAD_TARGET_URL` (both TLS-verified with `LOAD_CA_FILE`). Without `--yes` it only prints which databases it would use. It:

1. refuses unless the target's migrations are current and the module's tables are empty;
2. copies the module's collections into the `mongo_raw` schema of the target, with helper functions that read Extended JSON (`mongo_raw.oid`, `ts`, `day`, `num`, `txt`, `bool`, `plain`);
3. runs `server/db/load/<module>.sql` and the module's checks (row counts and totals, in `load/definitions.js`) in one transaction, and rolls everything back if any check or constraint fails.

Business dates (licence expiry, hire date, deduction date) are the Asia/Dubai day of the Mongo timestamp. A reference to a staff member who no longer exists becomes empty, as `ON DELETE SET NULL` would have done, and the loader prints how many. Drop the `mongo_raw` schema once the whole move is done.

What `people-fleet` does not carry over, and why:

- `kpi` on users: a cache the KPI job recomputes. The module's code change adds a place for it.
- The `drivers` collection: one 2025 record from a model that no longer exists.
- `profile.vehicleId`: unused; `vehicles.assigned_driver_id` is the link.
- `location.receivedAt`, and `location.lastUpdated` when `recordedAt` exists.
- Repeated push tokens: one row per user and token, keeping the newest.
- Permissions: a user whose permissions were never customised gets `NULL` (role defaults); otherwise the list of permissions that were on.
- Pay and leave on the user (`profile.baseSalary`, `joiningDate`, `deductions`, `vacation`) move to that person's `employees` row, created from the user (same id) if they had none.

### Switching a module

The code for a module merges with its switch off, so production does not change. The switch, with the owner's go-ahead:

1. Stop the server (a downtime window is acceptable).
2. Re-copy the module's collections from Mongo into `matter_prod`, then load into the production database.
3. Add the module to `PG_MODULES`, start the server and spot-check.

Rolling back: before reopening, remove the module from `PG_MODULES` and restart; Mongo was not touched. After reopening, Mongo misses the writes made since, so rolling back also needs those rows copied back into Mongo, which needs the owner's go-ahead.

The app connects with `MATTER_DATABASE_URL` (no TLS settings in the URL) and `MATTER_DATABASE_CA_FILE`, the cluster's CA certificate; certificates are always verified. Local databases may skip TLS.
