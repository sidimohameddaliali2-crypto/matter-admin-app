#!/usr/bin/env bash
set -euo pipefail
mobile_root=${1:?Provide the checked-out mobile repository}
cd "$(dirname "$0")/../.."
backend_root=$PWD
results=$(mktemp -d)
container_id=''
fixture_pid=''
cleanup() {
  if [[ -n $fixture_pid ]]; then kill "$fixture_pid" 2>/dev/null || true; fi
  if [[ -n $container_id ]]; then docker rm -fv "$container_id" >/dev/null; fi
  if [[ -s "$results/fixture.log" ]]; then tail -n 60 "$results/fixture.log"; fi
  rm -r "$results"
}
trap cleanup EXIT
container_id=$(docker run -d -p 127.0.0.1:27017:27017 mongo:7.0 --bind_ip_all --replSet reporting)
mongo() { docker exec "$container_id" mongosh --quiet --eval "$1"; }
for attempt in {1..30}; do
  if mongo 'quit(db.adminCommand({ping:1}).ok === 1 ? 0 : 1)'; then break; fi
  sleep 2
done
mongo 'quit(rs.initiate({_id:"reporting",members:[{_id:0,host:"127.0.0.1:27017"}]}).ok === 1 ? 0 : 1)'
for attempt in {1..30}; do
  if mongo 'quit(db.hello().isWritablePrimary ? 0 : 1)'; then break; fi
  sleep 2
done
mongo 'const h=db.hello(); const names=db.adminCommand({listDatabases:1,nameOnly:true}).databases.map(x=>x.name); quit(h.setName==="reporting" && h.isWritablePrimary && names.every(n=>["admin","config","local"].includes(n)) ? 0 : 1)'
export NODE_ENV=test
export REPORTING_TEST_MONGO_URI='mongodb://127.0.0.1:27017/driver_reports_ci?directConnection=true'
export EXPO_PUBLIC_API_URL='http://127.0.0.1:4011/api'
export EXPO_PUBLIC_SENTRY_DSN=''
export CI=true
cd server
node --require ./testing/loopback-only.cjs --test --test-reporter=tap services/driverSync.integration.test.js | tee "$results/server.tap"
for metric in fail cancelled skipped todo; do grep -qx "# $metric 0" "$results/server.tap"; done
grep -Eq '^# pass [1-9][0-9]*$' "$results/server.tap"
node --require ./testing/loopback-only.cjs scripts/driver-sync-fixture.js > "$results/fixture.log" 2>&1 &
fixture_pid=$!
for attempt in {1..30}; do
  if curl --fail --silent http://127.0.0.1:4011/__fixture__/info >/dev/null; then break; fi
  sleep 1
done
curl --fail --silent http://127.0.0.1:4011/__fixture__/info >/dev/null
cd "$mobile_root"
MATTER_DRIVER_E2E_URL=http://127.0.0.1:4011 node --require "$backend_root/server/testing/loopback-only.cjs" \
  node_modules/jest/bin/jest.js src/services/driverServer.integration.test.js --runInBand --no-watchman --json --outputFile="$results/mobile.json"
node -e 'const r=require(process.argv[1]); console.log(`Mobile-to-server tests: ${r.numPassedTests} passed, ${r.numFailedTests} failed, ${r.numPendingTests} skipped`); if (!r.success || !r.numTotalTests || r.numPassedTests !== r.numTotalTests) process.exitCode=1' "$results/mobile.json"
