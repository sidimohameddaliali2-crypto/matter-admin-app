# Customer and subscription directory refresh

Workspace Users searches the published Nutrition roster, including eligible users with no subscriptions. Profile and ticket views read the same subscription API as Customer Management using the verified User ID. The directory status filter uses a complete API index cached for up to 30 seconds. Opening or refreshing a profile performs a new lookup. Source errors leave the account and its ticket history available.

## Hosted roster candidate

The Customer Service reader behind `CUSTOMER_SERVICE_LIVE_NUTRITION_ROSTER=true` uses the same server-side Matter API client and bearer configuration as Customer Management. Each web process shares a complete roster read for one minute. An open Users view checks again each minute and on focus. Search and profile history use the permanent Nutrition User ID. A ticket link also requires the existing contact evidence and staff permission. Failed or incomplete reads return an unavailable response.

The proposed Nutrition API contract is `GET /api/v1/customers?page=1&page_size=100`. The provider must expose the eligible population behind **All Customers**, including people with no subscription history. Use stable User ID ordering and exclude deleted and anonymized users before pagination and counting. Grant the existing Matter integration read access to this resource. Return `customer_id` (the permanent User ID), `name`, `email`, `phone`, and the two null lifecycle fields `deleted_at` and `anonymized_at`. Use the subscription API's `data` array and `meta` envelope with `page`, `page_size`, `total_records`, `total_pages`, and `next_page`. An empty roster has zero pages. The last page has a null next page.

Production activation requires a successful read from the deployed Nutrition API using the existing server token. Compare the roster count and a recent registration with All Customers. Verify the registration has no subscription history, appears in workspace Users, and still opens by its exact User ID on reload without running the local publisher.

## Published directory

For the published directory mode, run the operator on the machine that already has authorized read-only access to Matter Nutrition. It uses the existing local MySQL reader to capture one repeatable-read snapshot of eligible users, subscription ownership and import evidence. It reads the paginated subscription API and verifies the subscription details and owners. Gallabox capture runs separately.

Sign in with the official Supabase CLI and link a private working directory to the existing Matter reporting project. Set `MATTER_DIRECTORY_SUPABASE_WORKDIR` to that working directory. Set `MATTER_DIRECTORY_API_CONFIG_PATH` to the existing private Matter API configuration file, or supply the existing `MATTER_API_BASE_URL` and `MATTER_API_TOKEN` to the operator. Keep all credentials on their owning machine.

Use the approved local read-only Python reader that accepts a query JSON file and a private output file. First run a comparison from the repository root.

```sh
node server/scripts/customerServiceSyncFromLocal.js --check "$MATTER_DIRECTORY_MYSQL_READER"
```

Use `--apply` for an authorized publication. It collects both sources again, stages the records privately, then commits the source snapshots, customer rows, directory manifest and revision in one database transaction. Existing delivery-only profiles retain their own dates. A failed comparison keeps the previous directory active. The receipt contains the generation, observation time and counts. Reload a newly registered account and an account with a changed subscription in the staff workspace and compare them with Nutrition Admin.

In published directory mode, roster freshness follows the last successful publication from the source-enabled machine. Subscription freshness follows the live API read.
