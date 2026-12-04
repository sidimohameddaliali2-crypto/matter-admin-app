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
node --require "$backend_root/server/testing/loopback-only.cjs" --input-type=module - "$results/mobile.json" <<'NODE'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const results = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const finalCase = 'standalone manual collection preserves its original entry clock after restart and a lost server response';
assert.ok(results.testResults.flatMap(suite => suite.assertionResults)
  .some(result => result.title === finalCase && result.status === 'passed'));
const read = async (path, token) => {
  const response = await fetch(`http://127.0.0.1:4011${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, 200, `Staff visibility read failed: ${path}`);
  return response.json();
};
const info = await read('/__fixture__/info');
const state = await read('/__fixture__/state');
assert.equal(info.bagId, 'BAG-00523');
assert.equal(state.bags.length, 1);
const [saved] = state.bags;
assert.equal(saved.bagId, info.bagId); assert.equal(saved.custodyVersion, 2);
assert.equal(saved.lifecycleState, 'collected'); assert.equal(saved.location, 'driver');
assert.equal(saved.assignedTo.driver, info.driverA.id);
assert.equal(saved.assignedTo.customer.customerId, 'fixture-customer-0007');
assert.equal(saved.returnedAt, undefined); assert.equal(saved.history.length, 1);
const [original] = saved.history;
assert.equal(typeof original.eventId, 'string'); assert.ok(original.eventId.length > 0);
assert.equal(original.eventType, 'collect'); assert.equal(original.acquisition, 'manual');
assert.equal(original.occurredAtSource, 'manual_entry'); assert.equal(original.scannedAt, undefined);
assert.equal(original.physicalScan, false); assert.equal(original.assignedBy.user, info.driverA.id);
assert.ok(Date.parse(original.occurredAt) >= Date.parse(info.occurredAt));
assert.ok(Date.parse(original.timestamp) >= Date.parse(original.occurredAt));
assert.equal(state.requests.filter(request => request.method === 'PATCH' && request.path === `/api/bags/${info.bagId}/return`).length, 2);
const collection = state.deliveries.find(delivery => delivery._id === info.collection.id);
assert.equal(collection.status, 'assigned'); assert.equal(collection.collectionRefund?.status, undefined);
assert.deepEqual(collection.bagReturnReceipts || [], []);
const workspace = await read('/api/bag-operations', info.admin.token);
assert.equal(workspace.success, true);
const matches = workspace.data.bags.filter(bag => bag.bagId === info.bagId);
assert.equal(matches.length, 1);
const [listed] = matches;
assert.equal(listed._id, saved._id); assert.equal(listed.driverId, info.driverA.id);
assert.equal(listed.customerId, 'fixture-customer-0007');
assert.equal(listed.lifecycleState, 'collected'); assert.equal(listed.location, 'driver');
assert.equal(listed.custodyVersion, 2); assert.equal(listed.historyCount, 1);
const detail = await read(`/api/bag-operations/bags/${saved._id}`, info.admin.token);
assert.equal(detail.success, true); assert.equal(detail.data._id, saved._id);
assert.equal(detail.data.custodyVersion, 2); assert.equal(detail.data.assignedTo.driver, info.driverA.id);
assert.equal(detail.data.assignedTo.customer.customerId, 'fixture-customer-0007');
assert.equal(detail.data.bagId, info.bagId); assert.equal(detail.data.location, 'driver');
assert.equal(detail.data.lifecycleState, 'collected'); assert.equal(detail.data.returnedAt, undefined);
assert.deepEqual(detail.data.history, saved.history);
console.log('Mobile receipt staff visibility: authenticated Bag Operations list and detail preserve the original manual event, holder, clock and one custody movement; no warehouse receipt.');
NODE
