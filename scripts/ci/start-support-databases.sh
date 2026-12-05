#!/usr/bin/env bash
set -euo pipefail
: "${RUNNER_TEMP:?RUNNER_TEMP must be set}"
: "${GITHUB_ENV:?GITHUB_ENV must be set}"
pg_bin="$(pg_config --bindir)"
pg_data="$RUNNER_TEMP/support-postgres"
docker run -d --name support-mongo -p 127.0.0.1:27017:27017 mongo:7 mongod --replSet support-ci --bind_ip_all
"$pg_bin/initdb" -D "$pg_data" -U gallabox_test --auth=trust
"$pg_bin/pg_ctl" -D "$pg_data" -l "$RUNNER_TEMP/support-postgres.log" -o "-p 65436 -h 127.0.0.1 -k $RUNNER_TEMP" -w start
psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 65436 -U gallabox_test -d postgres -c 'CREATE ROLE anon; CREATE ROLE authenticated;'
{
  echo 'CUSTOMER_SERVICE_TEST_ISOLATED=true'
  echo 'CUSTOMER_SERVICE_CLOUD_TEST=true'
  echo 'CUSTOMER_SERVICE_TEST_MONGODB_URI=mongodb://127.0.0.1:27017/matter_service_test?replicaSet=support-ci'
} >> "$GITHUB_ENV"
timeout 90 bash -c 'until docker exec support-mongo mongosh --quiet --eval "db.adminCommand({ping:1}).ok" >/dev/null 2>&1; do sleep 2; done'
docker exec support-mongo mongosh --quiet --eval 'rs.initiate({_id:"support-ci",members:[{_id:0,host:"127.0.0.1:27017"}]})'
timeout 90 bash -c 'until docker exec support-mongo mongosh --quiet --eval "quit(db.hello().isWritablePrimary ? 0 : 1)"; do sleep 2; done'
