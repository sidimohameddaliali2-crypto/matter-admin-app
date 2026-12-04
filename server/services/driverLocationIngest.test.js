import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { locationBatch, ingestDriverLocations } from './driverLocationIngest.js';

// These tests use dependency fixtures only. A missing fixture must never open a
// connection to MongoDB, an API, or any other deployed service.
net.Socket.prototype.connect = function () { throw new Error('Network disabled in driver-location fixture tests'); };

const driver = 'a'.repeat(24);
const other = 'b'.repeat(24);
const actor = { _id: driver, role: 'driver' };
const now = new Date('2026-12-04T10:00:00.000Z');
const point = (clientId = 'point-1', changes = {}) => ({
  clientId, runId: 'run-1', latitude: 25.123, longitude: 55.123,
  recordedAt: '2026-12-01T01:20:30.000Z', accuracy: 12, speed: 4, heading: 90, ...changes,
});

function fixture({ omit = new Set(), bulkFailure } = {}) {
  const rows = new Map();
  const model = {
    async bulkWrite(operations, options) {
      assert.equal(options.ordered, false);
      const conflicts = [];
      for (const { updateOne: op } of operations) {
        const previous = rows.get(op.filter._id);
        if (previous && previous.fingerprint !== op.filter.fingerprint) { conflicts.push({code: 11000}); continue; }
        if (!previous && !omit.has(op.update.$setOnInsert.clientId)) rows.set(op.filter._id, structuredClone(op.update.$setOnInsert));
      }
      if (bulkFailure) throw bulkFailure;
      if (conflicts.length) throw Object.assign(new Error('duplicate'), {code: 11000, writeErrors: conflicts});
    },
    find(query) {
      return { lean: async () => [...rows.values()].filter(row => query._id.$in.includes(row._id) && String(row.driver) === String(query.driver)) };
    },
  };
  // ObjectId survives here by string conversion; structuredClone would turn it
  // into an opaque object, unlike actual BSON retrieval.
  const write = model.bulkWrite;
  model.bulkWrite = async (ops, options) => write(ops.map(op => ({updateOne: {...op.updateOne,
    update: {$setOnInsert: {...op.updateOne.update.$setOnInsert, driver: String(op.updateOne.update.$setOnInsert.driver)}}}})), options);
  return { rows, model };
}

test('canonical points retain observation and first receipt clocks through exact replay', async () => {
  const {model, rows} = fixture();
  const first = await ingestDriverLocations(driver, actor, {points:[point()]}, {model, now});
  const replay = await ingestDriverLocations(driver, actor, {points:[point()]}, {model, now:new Date(+now + 60_000)});
  assert.deepEqual(first.acknowledgedClientIds, ['point-1']);
  assert.deepEqual(replay.acknowledgedClientIds, ['point-1']);
  assert.equal(rows.size, 1);
  const row = [...rows.values()][0];
  assert.equal(+row.recordedAt, Date.parse(point().recordedAt));
  assert.equal(+row.receivedAt, +now);
});

test('the same opaque client ID in different drivers cannot acknowledge or replace another driver', async () => {
  const {model, rows} = fixture();
  await ingestDriverLocations(driver, actor, {points:[point()]}, {model, now});
  await assert.rejects(ingestDriverLocations(other, actor, {points:[point()]}, {model, now}), {statusCode:403});
  await ingestDriverLocations(other, {_id:other,role:'driver'}, {points:[point('point-1',{latitude:26})]}, {model, now});
  assert.equal(rows.size,2);
  assert.equal([...rows.values()].find(row=>row.driver === driver).latitude,25.123);
});

test('changed evidence under an existing identity returns conflict and preserves the original', async () => {
  const {model, rows} = fixture();
  await ingestDriverLocations(driver, actor, {points:[point()]}, {model, now});
  await assert.rejects(ingestDriverLocations(driver, actor, {points:[point('point-1',{latitude:26})]}, {model, now}), {statusCode:409});
  assert.equal([...rows.values()][0].latitude,25.123);
});

test('a mixed conflict batch acknowledges only actually stored siblings', async () => {
  const {model} = fixture();
  await ingestDriverLocations(driver, actor, {points:[point()]}, {model, now});
  const result = await ingestDriverLocations(driver, actor, {points:[point('point-1',{latitude:26}),point('point-2')]}, {model, now});
  assert.deepEqual(result, {acknowledgedClientIds:['point-2'],conflictingClientIds:['point-1']});
});

test('readback is the acknowledgement authority even after a nominal successful bulk write', async () => {
  const {model} = fixture({omit:new Set(['missing'])});
  const result = await ingestDriverLocations(driver, actor, {points:[point('saved'),point('missing')]}, {model, now});
  assert.deepEqual(result.acknowledgedClientIds,['saved']);
});

test('uncertain write errors never manufacture an acknowledgement', async () => {
  const {model,rows} = fixture({bulkFailure:Object.assign(new Error('connection interrupted'),{code:91,writeErrors:[]})});
  await assert.rejects(ingestDriverLocations(driver,actor,{points:[point()]},{model,now}),/connection interrupted/);
  assert.equal(rows.size,1); // client must retain and retry this uncertain outcome
});

test('parallel identical requests converge on one immutable record', async () => {
  const {model,rows} = fixture();
  const results = await Promise.all(Array.from({length:5},()=>ingestDriverLocations(driver,actor,{points:[point()]},{model,now})));
  assert.equal(rows.size,1);
  assert.ok(results.every(result=>result.acknowledgedClientIds[0] === 'point-1'));
});

test('batch duplicates with identical evidence collapse, conflicting duplicates fail before any write', () => {
  assert.equal(locationBatch({points:[point(),point()]},driver,now).length,1);
  assert.throws(()=>locationBatch({points:[point(),point('point-1',{runId:'different'})]},driver,now),{statusCode:409});
});

for (const [name,value] of [
  ['empty',[]], ['oversized',Array.from({length:101},(_,i)=>point('p'+i))],
  ['bad coordinate',[point('p',{latitude:Infinity})]], ['bad longitude',[point('p',{longitude:181})]],
  ['negative accuracy',[point('p',{accuracy:-1})]], ['negative speed',[point('p',{speed:-1})]],
  ['invalid heading',[point('p',{heading:360})]], ['missing time',[point('p',{recordedAt:null})]],
  ['time without zone',[point('p',{recordedAt:'2026-12-01T01:20:30'})]],
  ['invalid calendar day',[point('p',{recordedAt:'2026-11-31T01:20:30.000Z'})]],
  ['future time',[point('p',{recordedAt:'2026-12-04T10:06:00.000Z'})]],
  ['bad identity',[point('../other')]],
]) test('rejects '+name+' before persistence',()=>assert.throws(()=>locationBatch({points:value},driver,now),{statusCode:400}));

test('an explicit offset is normalized without substituting server receipt time', () => {
  const [row] = locationBatch({points:[point('p',{recordedAt:'2026-12-01T05:20:30.123+04:00'})]},driver,now);
  assert.equal(row.recordedAt.toISOString(),'2026-12-01T01:20:30.123Z');
  assert.equal(row.receivedAt,now);
});
