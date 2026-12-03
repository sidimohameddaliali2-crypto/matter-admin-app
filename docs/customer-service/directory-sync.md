# Customer and subscription directory refresh

Run the operator on the machine that already has authorized read-only access to Matter Nutrition. It uses the existing local MySQL reader to capture one repeatable-read snapshot of eligible users, subscription ownership and import evidence. It reads the paginated subscription API and verifies the subscription details and owners. Gallabox capture runs separately.

Sign in with the official Supabase CLI and link a private working directory to the existing Matter reporting project. Set `MATTER_DIRECTORY_SUPABASE_WORKDIR` to that working directory. Set `MATTER_DIRECTORY_API_CONFIG_PATH` to the existing private Matter API configuration file, or supply the existing `MATTER_API_BASE_URL` and `MATTER_API_TOKEN` to the operator. Keep all credentials on their owning machine.

Use the approved local read-only Python reader that accepts a query JSON file and a private output file. First run a comparison from the repository root.

```sh
node server/scripts/customerServiceSyncFromLocal.js --check "$MATTER_DIRECTORY_MYSQL_READER"
```

Use `--apply` for an authorized publication. It collects both sources again, stages the records privately, then commits the source snapshots, customer rows, directory manifest and revision in one database transaction. Existing delivery-only profiles retain their own dates. A failed comparison keeps the previous directory active. The receipt contains the generation, observation time and counts. Reload a newly registered account and an account with a changed subscription in the staff workspace and compare them with Nutrition Admin.

Recurring execution belongs on the approved source-enabled machine. A sleeping or offline source machine cannot publish a newer observation. Monitor the directory’s last successful timestamp separately from Gallabox capture.
