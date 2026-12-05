#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
mongo_name="backup-drill-mongo-$$"
pg_port="${DRILL_PG_PORT:-55439}"
pg_bin="${PG_BIN:-/usr/lib/postgresql/16/bin}"

pg_admin() {
  if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$(printf '%q ' "$@")"; else "$@"; fi
}

cleanup() {
  docker rm -f "$mongo_name" >/dev/null 2>&1 || true
  pg_admin "$pg_bin/pg_ctl" -D "$work/pg" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

docker run -d --name "$mongo_name" -p 127.0.0.1:27027:27017 mongo:7 mongod --replSet drill --bind_ip_all >/dev/null
for _ in $(seq 1 60); do docker exec "$mongo_name" mongosh --quiet --eval 'db.runCommand({ping:1}).ok' >/dev/null 2>&1 && break; sleep 1; done
docker exec "$mongo_name" mongosh --quiet --eval 'rs.initiate({_id:"drill",members:[{_id:0,host:"127.0.0.1:27017"}]})' >/dev/null
for _ in $(seq 1 60); do [ "$(docker exec "$mongo_name" mongosh --quiet --eval 'db.hello().isWritablePrimary')" = "true" ] && break; sleep 1; done
docker exec "$mongo_name" mongosh --quiet matter_fixture --eval '
  for (let i = 0; i < 500; i++) db.bags.insertOne({bagNumber: "B" + i, status: i % 3 ? "out" : "in"});
  db.bags.createIndex({bagNumber: 1}, {unique: true});
  for (let i = 0; i < 200; i++) db.deliveries.insertOne({driver: "synthetic-" + (i % 7), at: new Date()});
  db.deliveries.createIndex({driver: 1, at: -1});
  db.createCollection("emptycollection");' >/dev/null

chmod 755 "$work"
mkdir -p "$work/pg"
[ "$(id -u)" = 0 ] && chown postgres "$work/pg"
pg_admin "$pg_bin/initdb" -D "$work/pg" -U drill --auth=trust >/dev/null
pg_admin "$pg_bin/pg_ctl" -D "$work/pg" -o "-p $pg_port -k $work/pg -c listen_addresses=127.0.0.1" -l "$work/pg/server.log" start >/dev/null
psql -q -h 127.0.0.1 -p "$pg_port" -U drill -d postgres -c 'CREATE DATABASE source' -c 'CREATE DATABASE drill'
psql -q -h 127.0.0.1 -p "$pg_port" -U drill -d source <<'SQL'
CREATE SCHEMA gallabox_private;
CREATE TABLE gallabox_private.inbox_record (kind text, id text, body jsonb, PRIMARY KEY (kind, id));
CREATE INDEX inbox_record_kind_idx ON gallabox_private.inbox_record (kind);
INSERT INTO gallabox_private.inbox_record SELECT 'servicemessages', g::text, jsonb_build_object('n', g) FROM generate_series(1, 300) g;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY);
INSERT INTO supabase_migrations.schema_migrations VALUES ('20261107204719'), ('20261109120000');
SQL

export MONGODB_URI="mongodb://127.0.0.1:27027/matter_fixture?directConnection=true"
export DRILL_MONGODB_URI="mongodb://127.0.0.1:27027/?directConnection=true"
export SUPABASE_DB_URL="postgresql://drill@127.0.0.1:$pg_port/source"
export DRILL_DATABASE_URL="postgresql://drill@127.0.0.1:$pg_port/drill"

echo "== backup"
node "$here/backupDrill.js" manifest --store mongodb --out "$work/mongo.manifest.json"
docker exec "$mongo_name" mongodump --quiet --uri "mongodb://127.0.0.1:27017/matter_fixture" --archive --gzip > "$work/mongo.archive.gz"
node "$here/backupDrill.js" manifest --store postgres --out "$work/postgres.manifest.json"
pg_dump --format=custom --no-owner --no-privileges --dbname "$SUPABASE_DB_URL" --file "$work/postgres.dump"
(cd "$work" && sha256sum mongo.archive.gz postgres.dump > SHA256SUMS)

echo "== restore"
(cd "$work" && sha256sum --check --quiet SHA256SUMS)
docker exec -i "$mongo_name" mongorestore --quiet --uri "mongodb://127.0.0.1:27017/" --archive --gzip \
  --nsFrom 'matter_fixture.*' --nsTo 'restore_drill.*' --drop < "$work/mongo.archive.gz"
pg_restore --no-owner --no-privileges --exit-on-error --dbname "$DRILL_DATABASE_URL" "$work/postgres.dump"

echo "== verify"
node "$here/backupDrill.js" verify --manifest "$work/mongo.manifest.json" --uri DRILL_MONGODB_URI --db restore_drill
node "$here/backupDrill.js" verify --manifest "$work/postgres.manifest.json" --url DRILL_DATABASE_URL

echo "== negative control: a damaged restore must fail"
docker exec "$mongo_name" mongosh --quiet restore_drill --eval 'db.deliveries.deleteMany({driver: "synthetic-1"}); db.bags.dropIndex("bagNumber_1")' >/dev/null
psql -q -h 127.0.0.1 -p "$pg_port" -U drill -d drill -c "DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261109120000'"
if node "$here/backupDrill.js" verify --manifest "$work/mongo.manifest.json" --uri DRILL_MONGODB_URI --db restore_drill >/dev/null; then
  echo "FAIL: damaged Mongo restore passed"; exit 1
fi
if node "$here/backupDrill.js" verify --manifest "$work/postgres.manifest.json" --url DRILL_DATABASE_URL >/dev/null; then
  echo "FAIL: damaged Postgres restore passed"; exit 1
fi
echo "Backup drill fixture passed: both restores verified and both damaged restores were rejected."
