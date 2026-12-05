# Backup and restore runbook

This runbook covers the two databases the admin API depends on:

| Store | What lives there | Loss impact |
| --- | --- | --- |
| MongoDB Atlas (`MONGODB_URI`) | Deliveries, bags, collections, drivers, customers, refunds, menus, activity history | Operations stop; delivery proof and refund history lost |
| Supabase Postgres (`SUPABASE_DB_URL` and the Customer Service / Driver Reports connections) | Customer Service inbox (`gallabox_private`), Driver Reports read model, Supabase migrations, `auth`, `vault`, `pg_cron` jobs | Support inbox and driver evidence lost |

DigitalOcean Spaces (delivery photos, uploads) is **not** covered here; it needs its own versioning/replication decision.

A backup only counts once it has been restored and verified. The monthly drill below is the evidence.

## Targets (proposed, owner to confirm)

| | Target | Depends on |
| --- | --- | --- |
| RPO (max data lost) | 24 h with daily snapshots; minutes with Atlas continuous backup and Supabase PITR | Provider plan settings |
| RTO (time to restored service) | 4 h | A practised drill and a ready drill target |
| Retention | 7 days provider-native, 30 days independent copies | Provider plan, Spaces lifecycle rule |

## Layer 1: provider backups (check monthly)

**MongoDB Atlas.** Open the cluster's *Backup* tab and record the snapshot schedule, retention and whether continuous cloud backup (point-in-time) is on. Backup capability depends on the cluster tier (checked against Atlas docs on 5 December 2026): free M0 clusters have none unless the paid preview add-on is enabled; Flex clusters get daily snapshots, the last 8 kept, full-cluster restore only and no point-in-time; dedicated M10+ clusters get configurable snapshots plus optional Continuous Cloud Backup for point-in-time restore. See [Atlas backup docs](https://www.mongodb.com/docs/atlas/backup-restore-cluster/) and [Flex backups](https://www.mongodb.com/docs/atlas/backup/cloud-backup/flex-cluster-backup/).

**Supabase.** *Database → Backups* in the dashboard. Pro projects keep 7 days of daily backups; PITR is a paid add-on. Daily backups do not store passwords for custom roles and do not include Storage objects. **Deleting a project deletes its backups** ([Supabase backup docs](https://supabase.com/docs/guides/platform/backups)), which is why Layer 2 exists.

## Layer 2: independent nightly copy

Protects against a deleted project, a compromised provider account, or a bad write that is older than the provider's retention.

Run from a host that is not the production droplet (a scheduled GitHub Actions job or a small backup VM). It needs:

- `BACKUP_MONGODB_URI`: a dedicated Atlas user with only the built-in `backup` role (read-only).
- `BACKUP_SUPABASE_DB_URL`: the Supabase session-pooler or direct connection string. Use a `pg_dump` whose major version is at least the server's (`SHOW server_version;`).
- An S3-compatible bucket **separate from the uploads bucket**, with versioning and a 30-day lifecycle rule, and a key that can write but not delete.
- `mongodump` (MongoDB Database Tools), `pg_dump`, Node 22, and `npm ci --prefix server`.

```bash
set -euo pipefail
stamp=$(date -u +%Y%m%dT%H%M%SZ); out="backup-$stamp"; mkdir -p "$out"

MONGODB_URI="$BACKUP_MONGODB_URI" node server/scripts/backupDrill.js manifest --store mongodb --out "$out/mongo.manifest.json"
mongodump --uri "$BACKUP_MONGODB_URI" --readPreference=secondaryPreferred --archive="$out/mongo.archive.gz" --gzip

SUPABASE_DB_URL="$BACKUP_SUPABASE_DB_URL" node server/scripts/backupDrill.js manifest --store postgres --out "$out/postgres.manifest.json"
pg_dump --format=custom --dbname "$BACKUP_SUPABASE_DB_URL" --file "$out/postgres.dump"

(cd "$out" && sha256sum mongo.archive.gz postgres.dump > SHA256SUMS)
# Encrypt before upload (age, gpg, or SSE-C), then upload the folder to the backup bucket.
```

Notes:

- Connection strings are passed through environment variables, never on the command line, so they stay out of shell history and process lists.
- Manifests record per-collection/table counts, index names, the newest MongoDB `_id` time and applied Supabase migrations. They hold no customer data, but keep them with the backup.
- `mongodump` of a live cluster is not a point-in-time snapshot; writes during the dump cause small count drift. The drill allows for this with `--tolerance`.

## Monthly restore drill

Never restore into production during a drill. Use throwaway targets:

- **MongoDB:** a separate Atlas project/cluster (or a local `mongo:7` container for the independent copy). For a provider snapshot, use Atlas *Restore → to another cluster*.
- **Supabase:** *Database → Backups → Restore to a new project* for provider backups, or an empty Postgres/Supabase project for the independent copy. **Immediately disable `pg_cron` jobs and `pg_net` in the restored project** so it cannot send messages or call webhooks. Vault secrets are encrypted per project and must be re-entered if the copy is ever promoted.

Steps:

1. Pick the backup to test (alternate between last night's independent copy and a provider snapshot).
2. Check integrity: `sha256sum --check SHA256SUMS`.
3. Restore:
   ```bash
   mongorestore --uri "$DRILL_MONGODB_URI" --archive=mongo.archive.gz --gzip \
     --nsFrom '<prod-db>.*' --nsTo 'restore_drill.*' --drop
   pg_restore --no-owner --no-privileges --dbname "$DRILL_DATABASE_URL" postgres.dump
   ```
   (`pg_restore` into a plain Postgres will report errors for Supabase-only roles and extensions; restore into a Supabase project to get a clean result, or add `--schema gallabox_private` etc. to test just the application schemas.)
4. Verify against the manifest taken with that backup:
   ```bash
   node server/scripts/backupDrill.js verify --manifest mongo.manifest.json \
     --uri DRILL_MONGODB_URI --db restore_drill --tolerance 0.001 --max-lag-minutes 30
   node server/scripts/backupDrill.js verify --manifest postgres.manifest.json --url DRILL_DATABASE_URL
   ```
   `--uri`/`--url` take the **name** of the environment variable holding the connection string. Exit code `0` = pass, `1` = restore incomplete (the report lists what is missing), `2` = the check itself could not run. For a provider snapshot with no matching manifest, take a fresh manifest from production and allow drift for the time since the snapshot.
5. Smoke-test the app against the restore: point a local server at the drill databases with `LOCAL_PREVIEW_MODE=1` (no background jobs) and open a delivery, a bag and a Customer Service conversation.
6. Record the result in the drill log below, including how long steps 3 to 5 took (this is your measured RTO).
7. Delete the drill targets.

The commands in steps 2 to 4 are exercised on synthetic data by `bash server/scripts/backupDrillFixture.sh` (needs Docker and PostgreSQL 16 binaries). It restores both stores, verifies them, then damages each restore and confirms the check fails.

## Real incident: restoring production

Owner authorization is required before any production data change (see `AGENTS.md`).

1. Stop the damage: pause automatic deploys per the [API handoff](API_HANDOFF.md) and, if a job is corrupting data, stop the job owner process. Do not restart the gateway.
2. Choose the restore point: the newest backup **before** the incident. Note what will be lost between that point and now.
3. Restore to a **new** target first (new Atlas cluster / Supabase "restore to new project"), never over the live database.
4. Run the verify step and the app smoke test against the new target.
5. Cut over by changing `MONGODB_URI` / Supabase connection values in the shared server `.env`, then do a normal managed release so web candidates pick them up. The legacy job owner reads the same file but only on its own restart, which follows the job-owner procedure in the API handoff.
6. Re-enter Vault secrets and re-enable `pg_cron`/`pg_net` only once the new project is the live one.
7. Keep the damaged database read-only for investigation; do not delete it until the owner agrees.

## Drill log

| Date | Backup tested | Mongo verify | Postgres verify | Restore time | Operator | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-05 | Synthetic fixture only | pass | pass | under 1 min | Claude (PR) | Tooling check; first production drill still to do |
