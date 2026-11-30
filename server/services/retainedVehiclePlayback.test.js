import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import mongoose from 'mongoose';
import TruckoomGpsReceipt from '../models/TruckoomGpsReceipt.js';
import TruckoomTrackHistory from '../models/TruckoomTrackHistory.js';
import { readRetainedVehiclePlayback } from './retainedVehiclePlayback.js';

const date = '2026-11-26', vehicleNo = 'PLAYBACK-TEST', cacheId = vehicleNo + ':2026-11-25';
const now = new Date('2026-11-29T14:00:00Z');
const query = { date, vehicleNo };
const raw = (clock, latitude = 25) => ({ vehicleNumber: vehicleNo, latitude, longitude: 55, timestamp: clock });
const point = { latitude: 25, longitude: 55, gpsTime: new Date('2026-11-26T04:00:00Z') };
const firstClock = '26-11-2026 08:00:00 AM';
const laterClock = '26-11-2026 08:01:00 AM';
const cutoff = '2026-11-26T09:00:00.000Z';

function receipt(id, receivedAt, rows, vehicle = vehicleNo, vendorResult = 1) {
  const payload = Buffer.from(JSON.stringify({ shape: 'vehicle_scoped_history_rows', result: vendorResult, rows, excludedIdentityRows: 0 }));
  return { _id: id, kind: 'history', scope: { vehicleNo: vehicle, startDate: date + ' 00:00:00', endDate: date + ' 23:59:59' },
    requestStartedAt: new Date(Date.parse(receivedAt) - 2000), responseReceivedAt: new Date(receivedAt),
    encoding: 'gzip-json-v1', payloadSha256: createHash('sha256').update(payload).digest('hex'),
    payloadBytes: payload.length, payload: gzipSync(payload) };
}

function snapshotStore(receipts = [], cache = null) {
  const eligible = q => receipts.filter(row => row.scope.vehicleNo === q.vehicleNo && row.responseReceivedAt.toISOString() <= q.asOf)
    .sort((a, b) => a.responseReceivedAt - b.responseReceivedAt || a._id.localeCompare(b._id));
  return {
    next(q, state) {
      return eligible(q).find(row => !state || row.responseReceivedAt.toISOString() > state.time
        || (row.responseReceivedAt.toISOString() === state.time && row._id > state.id));
    },
    receipt: (q, id) => eligible(q).find(row => row._id === id),
    firstIdentical: (q, source) => eligible(q).find(row => row.payloadSha256 === source.payloadSha256),
    cache: () => cache,
  };
}
async function allPages(query, options) {
  let cursor;
  const pages = [];
  do {
    const page = await readRetainedVehiclePlayback({ ...query, ...(cursor && { cursor }) }, options);
    pages.push(page);
    assert.ok(pages.length < 50);
    cursor = page.nextCursor;
  } while (cursor);
  return pages;
}

test('plays all earlier immutable revisions with stable pagination, original clocks and duplicate receipts', async () => {
  const rows = [raw(firstClock), raw(firstClock), raw(laterClock), raw('bad'), raw(laterClock, 100),
    raw('25-11-2026 11:59:59 PM')];
  const store = snapshotStore([receipt('rev-a', '2026-11-26T05:01:00Z', rows), receipt('rev-b', '2026-11-26T06:01:00Z', rows),
    receipt('rev-c', '2026-11-26T07:01:00Z', [raw('26-11-2026 08:03:00 AM')]),
    receipt('rev-later', '2026-11-26T12:01:00Z', [raw(laterClock)])],
  { _id: cacheId, responseReceivedAt: new Date('2026-11-26T12:01:00Z'), points: [point] });
  const pages = await allPages({ ...query, asOf: cutoff, limit: '1' }, { store, now });
  assert.deepEqual([...new Set(pages.flatMap(p => p.sources.map(s => s.id)))], ['rev-a', 'rev-b', 'rev-c']);
  const points = pages.flatMap(p => p.points);
  assert.equal(points.length, 5);
  assert.equal(points[0].gpsTime, point.gpsTime.toISOString());
  assert.equal(points[0].recordedAt, '2026-11-26T05:01:00.000Z');
  assert.ok(points.some(p => p.gpsTime === null && p.qualityFlags.includes('missing_fix_clock')));
  assert.ok(points.some(p => p.qualityFlags.includes('invalid_coordinates')));
  assert.equal(pages.flatMap(p => p.sources).find(s => s.id === 'rev-b').duplicateOf, 'rev-a');
  assert.equal(new Set(points.map(p => p.id)).size, points.length);
  assert.equal(pages.at(-1).nextCursor, null);
});

test('legacy cache never substitutes request time for response time and detects changing pagination', async () => {
  const cache = { _id: cacheId, fetchedAt: new Date(cutoff), points: [point,
    { ...point, latitude: 26, recordedAt: new Date('2026-11-26T07:00:00Z') }] };
  const store = snapshotStore([], cache);
  const pages = await allPages(query, { store, now });
  assert.equal(pages[0].points[0].recordedAt, null);
  assert.deepEqual(pages[0].points[0].qualityFlags, ['missing_observation_receipt']);
  assert.equal(pages[0].sources[0].digestBasis, 'cache-projection');
  const historical = await readRetainedVehiclePlayback({ ...query, asOf: cutoff }, { store, now });
  assert.equal(historical.points.length, 1);
  assert.equal(historical.points[0].latitude, 26);
  const contextQuery = { ...query, asOf: cutoff, includeUnclocked: '1', limit: '1' };
  cache.points.push({ ...point, latitude: 27, recordedAt: new Date('2026-11-26T15:00:00Z') });
  const context = await allPages(contextQuery, { store, now });
  assert.equal(context.flatMap(page => page.points).length, 2);
  assert.equal(context[0].points[0].availability, 'unknown');
  assert.equal(context[0].points[0].recordedAt, null);
  assert.ok(context[0].points[0].qualityFlags.includes('missing_observation_receipt'));
  assert.equal(context[0].sources[0].fetchedAt, cutoff);
  await assert.rejects(readRetainedVehiclePlayback({ ...query, asOf: cutoff, cursor: context[0].nextCursor }, { store, now }), { status: 400 });
  const first = await readRetainedVehiclePlayback({ ...query, limit: '1' }, { store, now });
  await assert.rejects(readRetainedVehiclePlayback({ ...query, asOf: first.asOf, cursor: first.nextCursor }, { store, now }), { status: 400 });
  cache.points[1].longitude = 56;
  await assert.rejects(readRetainedVehiclePlayback({ ...query, cursor: first.nextCursor }, { store, now }), { status: 409 });
  await assert.rejects(readRetainedVehiclePlayback({ ...query, date: '2026-11-25', cursor: first.nextCursor }, { store, now }), { status: 400 });
});

test('integrity, wrong identity and malformed requests fail closed; future clocks carry uncertainty', async () => {
  const bad = receipt('rev', '2026-11-26T07:00:00Z', [raw(laterClock)]);
  bad.payloadSha256 = '0'.repeat(64);
  await assert.rejects(readRetainedVehiclePlayback(query, { store: snapshotStore([bad]), now }), /HASH_MISMATCH/);
  const mixed = receipt('mix', cutoff, [{ ...raw(firstClock), vehicleNumber: 'OTHER' }]);
  await assert.rejects(readRetainedVehiclePlayback(query, { store: snapshotStore([mixed]), now }), /Invalid retained/);
  const late = receipt('date', '2026-11-26T06:00:00Z', [raw('26-11-2026 11:00:00 AM')]);
  const p = await readRetainedVehiclePlayback(query, { store: snapshotStore([late]), now });
  assert.deepEqual(p.points[0].qualityFlags, ['future_fix_time']);
  const rejected = receipt('reject', cutoff, [raw(firstClock)], vehicleNo, 0);
  const rejectedPage = await readRetainedVehiclePlayback(query, { store: snapshotStore([rejected]), now });
  assert.equal(rejectedPage.sources[0].state, 'provider_rejected');
  assert.ok(rejectedPage.points[0].qualityFlags.includes('provider_response_rejected'));
  const unbound = { _id: cacheId, sourceReceipt: { receiptId: 'missing', sha256: bad.payloadSha256,
    responseReceivedAt: cutoff, kind: 'history' }, points: [point] };
  await assert.rejects(readRetainedVehiclePlayback(query, { store: snapshotStore([], unbound), now }), /Invalid retained/);
  for (const patch of [{ vehicleNo: { $ne: '' } }, { date: '2026-02-30' }, { limit: '5000' },
    { asOf: '2026-12-10T10:00:00Z' }, { inventory: '1' }, { cursor: 'made-up' }, { extra: '1' }]) {
    await assert.rejects(readRetainedVehiclePlayback({ ...query, ...patch }, { now }), { status: 400 });
  }
});

const uri = process.env.REPORTING_TEST_MONGO_URI;
test('Mongo projects only scoped vehicles, includes cache-only inventory and exact original binary payloads', { skip: !uri }, async t => {
  assert.equal(uri, 'mongodb://127.0.0.1:27017/driver_reports_ci?directConnection=true');
  await mongoose.connect(uri, { autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 5000 });
  t.after(() => mongoose.disconnect());
  const first = receipt('playback-first', '2026-11-26T07:00:00Z', [raw(firstClock)]);
  const second = receipt('playback-second', '2026-11-26T07:00:00Z', [raw(laterClock)]);
  const later = receipt('playback-later', '2026-11-26T12:00:00Z', [raw(laterClock)]);
  const other = receipt('playback-other', cutoff, [], 'PLAYBACK-OTHER');
  await TruckoomGpsReceipt.create([first, second, later, other]);
  await TruckoomTrackHistory.create([{ _id: cacheId, points: [point], fetchedAt: first.requestStartedAt,
    sourceReceipt: { receiptId: first._id, kind: 'history', sha256: first.payloadSha256, responseReceivedAt: first.responseReceivedAt } },
  { _id: 'ONLY-CACHE:2026-11-25', points: [point], fetchedAt: first.requestStartedAt },
  { _id: 'OTHER-DATE:2026-11-24', points: [point] }]);
  const pages = await allPages({ ...query, asOf: cutoff, limit: '1' }, { now });
  assert.deepEqual(pages.flatMap(p => p.sources.map(s => s.id)), [first._id, second._id, cacheId]);
  const inventory = await allPages({ date, asOf: cutoff, inventory: '1', limit: '1' }, { now });
  const vehicles = inventory.flatMap(p => p.vehicles);
  assert.ok(vehicles.some(v => v.vehicleNo === 'ONLY-CACHE' && v.cacheCount === 1));
  assert.ok(vehicles.some(v => v.vehicleNo === 'PLAYBACK-OTHER' && v.receiptCount === 1));
  assert.equal(vehicles.filter(v => v.vehicleNo === vehicleNo).reduce((n, v) => n + v.receiptCount, 0), 2);
  assert.equal(vehicles.some(v => v.vehicleNo === 'OTHER-DATE'), false);
  const empty = await allPages({ date: '2000-01-01', inventory: '1' }, { now });
  assert.deepEqual(empty.map(page => page.vehicles), [[]]);
});
