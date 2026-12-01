import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import Delivery from '../models/Delivery.js';
import DeliveryChange from '../models/DeliveryChange.js';
import Handoff from '../models/Handoff.js';
import Bag from '../models/Bag.js';
import User from '../models/User.js';
import deliveryRoutes from '../routes/deliveries.js';
import deliveryChangeRoutes from '../routes/deliveryChanges.js';
import { applyStoredDeliveryChange } from './applyDeliveryChange.js';
import { inspectReportingMongoTopology, readReportingWatermark } from './reportingOutbox.js';

const uri = process.env.REPORTING_TEST_MONGO_URI;
const id = () => new mongoose.Types.ObjectId();
const schedule = new Date('2026-12-01T02:00:00.000Z');
const requestSecret = 'fixture-delivery-history-signing-key';

test('delivery history through authorized routes on a disposable replica database', { skip: !uri, timeout: 45000 }, async t => {
  assert.equal(uri, 'mongodb://127.0.0.1:27017/driver_reports_ci?directConnection=true');
  const dbName = `delivery_history_fixture_${randomUUID().replaceAll('-', '')}`;
  await mongoose.connect(uri, { dbName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    assert.equal(mongoose.connection.name, dbName);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  assert.deepEqual(await inspectReportingMongoTopology(), { topology: 'replica_set', supported: true, writable: true });
  for (const model of [Delivery, DeliveryChange, Handoff, Bag, User]) await model.createCollection();

  const env = { JWT_SECRET: requestSecret, MATTER_REPORTING_CAPTURE_ENABLED: '0' };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const admin = id();
  const driverA = id();
  const driverB = id();
  const users = [
    { _id: admin, role: 'admin', profile: { firstName: 'Fixture Operator' } },
    { _id: driverA, role: 'driver', profile: { firstName: 'Fixture Driver A' } },
    { _id: driverB, role: 'driver', profile: { firstName: 'Fixture Driver B' } },
  ];
  await User.collection.insertMany(users.map(user => ({ ...user, isActive: true })));

  const create = fields => Delivery.create({
    customerId: `fixture-${randomUUID()}`, customerName: 'Fixture Customer',
    scheduledTime: schedule, ...fields,
  });
  const addChange = fields => DeliveryChange.create({
    customerId: fields.customerId, customerName: 'Fixture Customer',
    scheduledDate: new Date('2026-12-01T00:00:00.000Z'), ...fields,
  });
  const events = [];
  const app = express();
  app.use(express.json());
  app.set('io', { emit: (...args) => events.push(args) });
  app.use('/api/deliveries', deliveryRoutes);
  app.use('/api/delivery-changes', deliveryChangeRoutes);

  // Allow only the loopback API traffic in this fixture. Provider calls fail
  // the request before transport, including a regressively coupled GET.
  const existingFetch = globalThis.fetch;
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const providerCalls = [];
  t.mock.method(globalThis, 'fetch', url => {
    providerCalls.push(String(url));
    throw new Error('Provider calls are disabled in this fixture');
  });
  const request = async (path, { method = 'GET', subject = admin, body, key } = {}) => {
    const headers = {};
    if (subject) headers.authorization = `Bearer ${jwt.sign({ id: String(subject) }, requestSecret)}`;
    if (body) headers['content-type'] = 'application/json';
    if (key) headers['idempotency-key'] = key;
    const response = await existingFetch(base + path, { method, headers, body: body && JSON.stringify(body) });
    return { status: response.status, json: await response.json() };
  };
  const route = row => `/deliveries/${row._id}`;
  const readHistory = async (row, suffix = '', opts) => {
    const response = await request(`${route(row)}/history${suffix}`, opts);
    assert.equal(response.status, 200, JSON.stringify(response.json));
    return response.json.data;
  };

  await t.test('reads all explicitly linked sources without side effects and pages across concurrent appends', async () => {
    const row = await create({
      driver: driverA, status: 'delivered',
      timeline: [
        { status: 'driver_assigned', notes: 'Assigned to Fixture Driver A', timestamp: schedule },
        { status: 'driver_assigned', notes: 'Assigned to Fixture Driver A', timestamp: schedule },
        { status: 'delivered', notes: 'Status updated to delivered', timestamp: schedule },
      ],
      proof: { images: ['https://example.invalid/current.jpg'], location: { lat: 25.01, lng: 55.01 }, photoCapturedAt: schedule },
      trackerVisit: { status: 'no_tracker', assignmentEvidence: 'dated_unconfirmed' },
    });
    await addChange({
      customerId: row.customerId, status: 'applied', appliedAt: schedule, appliedOrderIds: [row._id],
      changes: { notes: 'Explicit hidden link' },
    });
    await addChange({
      customerId: row.customerId, status: 'applied', appliedAt: schedule,
      changes: { notes: 'Same customer without delivery linkage' },
    });

    const anon = await request(`${route(row)}/history`, { subject: null });
    assert.equal(anon.status, 401);
    const other = await request(`${route(row)}/history`, { subject: driverB });
    assert.equal(other.status, 403);
    const owned = await readHistory(row, '', { subject: driverA });
    assert.deepEqual(owned.coverage, { timeline: 'complete' });
    assert.equal(owned.events.length, 3);

    const first = await readHistory(row, '?limit=2');
    await Delivery.updateOne({ _id: row._id }, { $push: { timeline: {
      status: 'delivered', timestamp: new Date(Date.parse(first.readThrough) + 1000),
    } } });
    const second = await readHistory(row, `?cursor=${first.pageInfo.nextCursor}`);
    assert.equal(first.pageInfo.total, 4);
    assert.equal(second.revision, first.revision);
    const combined = first.events.concat(second.events);
    assert.equal(new Set(combined.map(event => event.id)).size, 4);
    assert.ok(combined.some(event => event.newValues.notes === 'Explicit hidden link'));
    assert.ok(!combined.some(event => event.kind === 'picked_up'));
    assert.ok(!Object.hasOwn(combined.find(event => event.kind === 'delivered'), 'proof'));
    assert.equal(first.currentEvidence.trackerVisit.assignmentEvidence, 'dated_unconfirmed');
    assert.equal(first.currentEvidence.proof.images[0], 'https://example.invalid/current.jpg');
    assert.equal((await Delivery.findById(row._id).lean()).proof.location.address, undefined);
    assert.deepEqual(providerCalls, []);
  });

  await t.test('records ordinary assignments, reassignments, optimizer saves and unassignments once', async () => {
    const row = await create({});
    const assign = (driverId, key) => request('/deliveries/assign-driver', {
      method: 'PATCH', body: { deliveryIds: [row.id], driverId }, key,
    });
    const first = await assign(driverA, 'assign A');
    assert.equal(first.status, 200, JSON.stringify(first.json));
    assert.equal((await assign(driverA, 'assign A')).status, 200);
    assert.equal((await assign(driverB, 'assign B')).status, 200);
    const optimize = key => request('/deliveries/optimize-routes/apply', {
      method: 'POST', body: { routes: [{ driverId: driverA, stops: [{ deliveryId: row.id, routeOrder: 2 }] }] }, key,
    });
    assert.equal((await optimize('optimize')).status, 200);
    assert.equal((await optimize('optimize')).json.data.replayed, true);
    assert.equal((await optimize('optimized-no-change')).json.data.modifiedCount, 0);
    const unassign = () => request('/deliveries/unassign-driver', {
      method: 'PATCH', body: { deliveryIds: [row.id] }, key: 'unassign',
    });
    assert.equal((await unassign()).status, 200);
    assert.equal((await unassign()).status, 200);
    assert.equal((await optimize('optimized-no-change')).json.data.replayed, true);
    const history = await readHistory(row);
    assert.equal(history.pageInfo.total, 4);
    assert.deepEqual(history.events.map(event => event.kind), ['driver_unassigned', 'driver_reassigned', 'driver_reassigned', 'driver_assigned']);
    assert.ok(history.events.every(event => event.actor.name === 'Fixture Operator' && event.operationId));
    assert.equal(history.events.find(event => event.operationId.startsWith('optimizer')).newValues.driver.name, 'Fixture Driver A');
  });

  await t.test('lost batch responses never overwrite later assignments on initially unchanged rows', async () => {
    const unchanged = await create({ driver: driverA, status: 'assigned' });
    const changed = await create({});
    const assign = (rows, driverId, key) => request('/deliveries/assign-driver', {
      method: 'PATCH', body: { deliveryIds: rows.map(row => row.id), driverId }, key,
    });
    const unassign = (rows, key) => request('/deliveries/unassign-driver', {
      method: 'PATCH', body: { deliveryIds: rows.map(row => row.id) }, key,
    });
    const first = await Promise.all([
      assign([unchanged, changed], driverA, 'lost batch assignment'),
      assign([changed, unchanged], driverA, 'lost batch assignment'),
    ]);
    assert.deepEqual(first.map(response => response.status), [200, 200]);
    assert.equal((await readHistory(changed)).events.length, 1);
    assert.equal((await readHistory(unchanged)).events.length, 0);
    assert.equal((await assign([unchanged], driverB, 'new driver')).status, 200);
    assert.equal((await assign([unchanged], driverA, 'lost batch assignment')).status, 409);
    const beforeAssignReplay = events.length;
    assert.equal((await assign([unchanged, changed], driverA, 'lost batch assignment')).status, 200);
    assert.equal(events.length, beforeAssignReplay);
    assert.equal(String((await Delivery.findById(unchanged._id).lean()).driver), String(driverB));

    const empty = await create({});
    assert.equal((await unassign([empty, changed], 'lost batch unassignment')).status, 200);
    assert.equal((await assign([empty], driverB, 'new assignment')).status, 200);
    const beforeUnassignReplay = events.length;
    assert.equal((await unassign([empty, changed], 'lost batch unassignment')).status, 200);
    assert.equal(events.length, beforeUnassignReplay);
    assert.equal(String((await Delivery.findById(empty._id).lean()).driver), String(driverB));
    assert.deepEqual((await readHistory(empty)).events.map(event => event.kind), ['driver_assigned']);

    const rivals = [await create({}), await create({})];
    const competing = await Promise.all(rivals.map(row => assign([row], driverA, 'reused batch key')));
    assert.deepEqual(competing.map(response => response.status).sort(), [200, 409]);
    assert.equal(await Delivery.countDocuments({ _id: { $in: rivals.map(row => row._id) }, driver: driverA }), 1);
  });

  await t.test('creation ignores client-supplied history on single and bulk deliveries', async () => {
    const fields = {
      type: 'Task', customerId: 'fixture-new', customerName: 'Fixture New',
      address: 'Fixture address', scheduledTime: schedule.toISOString(),
      gpsLocation: { lat: 25.1, lng: 55.1 },
      timeline: [{ status: 'delivered', actor: { id: String(driverA) }, operationId: 'forged' }],
    };
    const single = await request('/deliveries', { method: 'POST', body: fields });
    assert.equal(single.status, 201, JSON.stringify(single.json));
    const bulk = await request('/deliveries/bulk', { method: 'POST', body: { deliveries: [
      { ...fields, customerId: 'fixture-new-bulk' },
    ] } });
    assert.equal(bulk.status, 201, JSON.stringify(bulk.json));
    for (const saved of [single.json.data.delivery, ...bulk.json.data.deliveries]) {
      assert.equal((await readHistory(saved)).events.length, 0);
    }
  });

  await t.test('both apply routes capture outcomes and an explicit replay stays tied to its delivery', async () => {
    const first = await create({ driver: driverA, notes: 'Existing note' });
    const second = await create({ driver: driverA, notes: 'Existing note' });
    const a = await addChange({ customerId: first.customerId, changes: { notes: 'Revised note' } });
    const b = await addChange({ customerId: second.customerId, changes: { scheduledTime: '09:30' } });
    const applyA = () => request(`/delivery-changes/${a.id}/apply`, { method: 'POST', body: {} });
    assert.equal((await applyA()).status, 200);
    assert.equal((await applyA()).status, 200);
    const unauthorizedReplay = await request(`/delivery-changes/${a.id}/apply`, { method: 'POST', subject: driverA, body: {} });
    assert.equal(unauthorizedReplay.status, 400);
    assert.ok(!unauthorizedReplay.json.change);
    assert.equal((await request(`/delivery-changes/apply/${b.id}`, { method: 'POST', body: {} })).status, 200);
    await assert.rejects(applyStoredDeliveryChange(a.id, { deliveryId: second._id }), { statusCode: 409 });
    const an = await readHistory(first);
    const bn = await readHistory(second);
    assert.equal(an.events.length, 1);
    assert.equal(bn.events.length, 1);
    assert.equal(an.events[0].source.linkedChangeId, a.id);
    assert.equal(bn.events[0].source.linkedChangeId, b.id);
    assert.equal(an.events[0].actor.name, 'Fixture Operator');
    assert.equal(an.events[0].oldValues.notes, 'Existing note');
    assert.equal(an.events[0].newValues.notes, 'Revised note');
    assert.equal(bn.events[0].newValues.scheduledTime, '2026-12-01T05:30:00.000Z');
    assert.deepEqual((await readHistory(first, '', { subject: driverA })).events[0].newValues, {});
  });

  await t.test('generic edit receipts are atomic with capture on and off; existing proof remains protected', async () => {
    const row = await create({ driver: driverA, notes: 'Existing note', trackerVisit: { status: 'no_tracker' },
      proof: { images: ['existing.jpg'] } });
    const put = (body, key) => request(route(row), { method: 'PUT', body, key });
    const originalSave = DeliveryChange.prototype.save;
    const beforeEmits = events.length;
    const fail = t.mock.method(DeliveryChange.prototype, 'save', function (...args) {
      if (this.changes.get('notes')?.newValue === 'rollback') throw new Error('Fixture receipt failure');
      return originalSave.apply(this, args);
    });
    for (const enabled of ['0', '1']) {
      process.env.MATTER_REPORTING_CAPTURE_ENABLED = enabled;
      const baseVersion = await readReportingWatermark();
      assert.equal((await put({ notes: 'rollback' }, `rolled back ${enabled}`)).status, 500);
      assert.equal((await Delivery.findById(row._id).lean()).notes, 'Existing note');
      assert.equal((await readHistory(row)).events.length, 0);
      assert.equal(await readReportingWatermark(), baseVersion);
    }
    assert.equal(events.length, beforeEmits);
    fail.mock.restore();

    assert.equal((await put({
      notes: 'New details', driver: String(driverA), proof: { images: ['forged.jpg'] },
      trackerVisit: { status: 'matched' }, timeline: [{ status: 'forged' }], reportingVersion: 999,
      changeReason: 'Private fixture change reason',
    }, 'edit')).status, 200);
    assert.equal((await put({ notes: 'New details' }, 'edit')).status, 200);
    assert.equal((await request(route(row), { method: 'PATCH', body: { gpsLocation: { lat: 25.12, lng: 55.12 } } })).status, 200);
    const history = await readHistory(row);
    assert.equal(history.pageInfo.total, 2);
    assert.ok(history.events.every(event => event.kind === 'delivery_edited'));
    assert.equal(history.events[0].newValues.gpsLocation.lat, 25.12);
    assert.deepEqual(history.currentEvidence.proof.images, ['existing.jpg']);
    assert.equal(history.currentEvidence.trackerVisit.status, 'no_tracker');
    assert.ok(history.events.some(event => event.notes === 'Private fixture change reason'));
    const driverHistory = await readHistory(row, '', { subject: driverA });
    assert.ok(!driverHistory.events.some(event => event.notes === 'Private fixture change reason'));
    process.env.MATTER_REPORTING_CAPTURE_ENABLED = '0';
  });

  await t.test('driver completion rolls bag custody, proof, history and reporting back together', async t => {
    const originalSave = Delivery.prototype.save;
    const transitions = [
      { path: 'status', method: 'PATCH', enabled: '0', bagId: 'BAG-009971' },
      { path: 'complete', method: 'POST', enabled: '1', bagId: 'BAG-009972' },
      { path: 'bag-assignment', method: 'PATCH', enabled: '0', bagId: 'BAG-009973' },
    ];
    for (const { path, method, enabled, bagId } of transitions) {
      process.env.MATTER_REPORTING_CAPTURE_ENABLED = enabled;
      const row = await create({ driver: driverA, status: 'assigned' });
      await Bag.collection.insertOne({
        bagId, lifecycleState: 'outbound', location: 'driver', status: 'assigned',
        condition: 'good', assignedTo: { driver: driverA }, custodyVersion: 1, history: [],
      });
      const beforeVersion = await readReportingWatermark();
      let bagMovedInsideTransaction = false;
      const fail = t.mock.method(Delivery.prototype, 'save', async function (options) {
        if (String(this._id) === row.id && this.status === 'delivered') {
          const bag = await Bag.collection.findOne({ bagId }, { session: options.session });
          bagMovedInsideTransaction = bag.lifecycleState === 'with_customer';
          throw new Error('Fixture delivery write failed after bag handover');
        }
        return originalSave.call(this, options);
      });
      const submit = idempotencyKey => request(`${route(row)}/${path}`, {
        method, subject: driverA, key: idempotencyKey,
        body: { status: 'delivered', bagId, proof: { photoUrl: 'https://example.invalid/new.jpg' } },
      });
      assert.equal((await submit(`driver-${path}`)).status, 500);
      assert.equal(bagMovedInsideTransaction, true);
      fail.mock.restore();
      const saved = await Delivery.findById(row._id).lean();
      assert.equal(saved.status, 'assigned');
      assert.equal(saved.proof?.photoUrl, undefined);
      assert.equal(saved.timeline.length, 0);
      assert.equal((await Bag.collection.findOne({ bagId })).custodyVersion, 1);
      assert.equal(await readReportingWatermark(), beforeVersion);

      const completed = await submit(`driver-${path}`);
      const replayed = await submit(`driver-${path}`);
      assert.equal(completed.status, 200, `${path}: ${JSON.stringify(completed.json)}`);
      assert.equal(replayed.status, 200, `${path}: ${JSON.stringify(replayed.json)}`);
      if (path === 'bag-assignment') {
        assert.equal(completed.json._id, row.id);
        assert.equal(completed.json.status, 'delivered');
        assert.equal(completed.json.proof.photoUrl, 'https://example.invalid/new.jpg');
        assert.deepEqual(completed.json.proof.bagIds, [bagId]);
        assert.equal(replayed.json.deliveredTime, completed.json.deliveredTime);
      }
      assert.equal((await Bag.collection.findOne({ bagId })).history.length, 1);
      assert.equal((await readHistory(row)).events.length, 1);
    }
    process.env.MATTER_REPORTING_CAPTURE_ENABLED = '0';
  });

  await t.test('offline replay preserves original completion and old event semantics after replacement', async () => {
    const row = await create({ driver: driverA, status: 'assigned' });
    const complete = (operationId, photoUrl) => request(`${route(row)}/status`, {
      method: 'PATCH', subject: driverA, body: {
        status: 'delivered', operationId, proof: { photoUrl, images: [photoUrl], photoSource: 'upload' },
      },
    });
    const first = await complete('offline-first', 'https://example.invalid/first.jpg');
    assert.equal(first.status, 200, JSON.stringify(first.json));
    const replay = await complete('offline-first', 'https://example.invalid/retry.jpg');
    assert.equal(replay.status, 200);
    assert.equal(replay.json.delivery.deliveredTime, first.json.delivery.deliveredTime);
    assert.equal(replay.json.delivery.proof.photoUrl, 'https://example.invalid/first.jpg');
    assert.equal((await complete('offline-replacement', 'https://example.invalid/replacement.jpg')).status, 200);
    const history = await readHistory(row);
    assert.equal(history.events.length, 2);
    assert.ok(history.events.every(event => event.kind === 'delivered' && !Object.hasOwn(event, 'proof')));
    assert.equal(history.currentEvidence.proof.photoUrl, 'https://example.invalid/replacement.jpg');
  });
});
