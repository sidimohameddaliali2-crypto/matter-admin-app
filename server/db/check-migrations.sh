#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${DATABASE_URL:?Set DATABASE_URL to an empty, disposable Postgres database}"
if [ "$(psql "$DATABASE_URL" -XAtc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" != "0" ]; then
  echo "Refusing to run: the target database is not empty." >&2
  exit 1
fi
MATTER_DATABASE_URL="$DATABASE_URL" node migrate.js
MATTER_DATABASE_URL="$DATABASE_URL" node migrate.js
for file in tests/*.sql; do
  echo "Checking $file"
  psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f "$file"
done
