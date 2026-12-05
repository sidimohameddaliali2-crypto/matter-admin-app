#!/usr/bin/env bash
# Applies every migration in order to an EMPTY database, then runs the
# business-rule checks. For CI and local use only; never point it at a live database.
# Usage: DATABASE_URL=postgres://... server/db/check-migrations.sh
set -euo pipefail
cd "$(dirname "$0")"
: "${DATABASE_URL:?Set DATABASE_URL to an empty, disposable Postgres database}"
if [ "$(psql "$DATABASE_URL" -XAtc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" != "0" ]; then
  echo "Refusing to run: the target database is not empty." >&2
  exit 1
fi
for file in migrations/*.sql; do
  echo "Applying $file"
  psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f "$file"
done
for file in tests/*.sql; do
  echo "Checking $file"
  psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f "$file"
done
