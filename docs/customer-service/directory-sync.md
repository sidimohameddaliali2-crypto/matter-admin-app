# Customer and subscription directory refresh

Workspace Users searches the published Nutrition roster, including eligible users with no subscriptions. Profile and ticket views read the same subscription API as Customer Management using the verified User ID. The directory status filter uses a complete API index cached for up to 30 seconds. Opening or refreshing a profile performs a new lookup. Source errors leave the account and its ticket history available.

When `CUSTOMER_SERVICE_LIVE_NUTRITION_ROSTER=true`, workspace search and account profiles read the same unfiltered, paginated list as Nutrition Admin's Customers page. The server uses the existing Nutrition integration's `CUSTOMER_SERVICE_NUTRITION_COOKIE` and current `CUSTOMER_SERVICE_NUTRITION_ACTION`. Activate this mode only with a renewable service-owned session authorized for that list. The action may change when Nutrition Admin releases a new build. An expired session, an invalid action or an incomplete roster returns an unavailable response. The server shares successful reads for one minute. An open Users view checks again each minute and on focus. Search uses the permanent row ID, including for people without subscriptions. Captured contact evidence still governs ticket linkage.

For the published directory mode, run the operator on the machine that already has authorized read-only access to Matter Nutrition. It uses the existing local MySQL reader to capture one repeatable-read snapshot of eligible users, subscription ownership and import evidence. It reads the paginated subscription API and verifies the subscription details and owners. Gallabox capture runs separately.

Sign in with the official Supabase CLI and link a private working directory to the existing Matter reporting project. Set `MATTER_DIRECTORY_SUPABASE_WORKDIR` to that working directory. Set `MATTER_DIRECTORY_API_CONFIG_PATH` to the existing private Matter API configuration file, or supply the existing `MATTER_API_BASE_URL` and `MATTER_API_TOKEN` to the operator. Keep all credentials on their owning machine.

Use the approved local read-only Python reader that accepts a query JSON file and a private output file. First run a comparison from the repository root.

```sh
node server/scripts/customerServiceSyncFromLocal.js --check "$MATTER_DIRECTORY_MYSQL_READER"
```

Use `--apply` for an authorized publication. It collects both sources again, stages the records privately, then commits the source snapshots, customer rows, directory manifest and revision in one database transaction. Existing delivery-only profiles retain their own dates. A failed comparison keeps the previous directory active. The receipt contains the generation, observation time and counts. Reload a newly registered account and an account with a changed subscription in the staff workspace and compare them with Nutrition Admin.

In published directory mode, roster freshness follows the last successful publication from the source-enabled machine. Subscription freshness follows the live API read.
