import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile, unlink } from 'node:fs/promises';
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
import { captureFleetProofReceipt } from './fleetProofReceipt.js';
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
  const deniedStaff = id();
  const viewer = id();
  const adminWithoutAudit = id();
  const users = [
    { _id: admin, role: 'admin', profile: { firstName: 'Fixture Operator' } },
    { _id: driverA, role: 'driver', profile: { firstName: 'Fixture Driver A' } },
    { _id: driverB, role: 'driver', profile: { firstName: 'Fixture Driver B' } },
    { _id: deniedStaff, role: 'admin', permissionsConfigured: true, permissions: { deliveries: false, delivery_changes: true } },
    { _id: viewer, role: 'viewer', permissionsConfigured: true, permissions: { deliveries: true, delivery_changes: true } },
    { _id: adminWithoutAudit, role: 'admin', permissionsConfigured: true, permissions: { deliveries: true, delivery_changes: false } },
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
    const multipart = body instanceof FormData;
    if (body && !multipart) headers['content-type'] = 'application/json';
    if (key) headers['idempotency-key'] = key;
    const response = await existingFetch(base + path, { method, headers, body: multipart ? body : body && JSON.stringify(body) });
    if (path.split('?')[0].endsWith('/history')) {
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.equal(response.headers.get('vary'), '*');
    }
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
    const forbidden = await request(`${route(row)}/history`, { subject: deniedStaff });
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.json.data, undefined);
    for (const subject of [viewer, adminWithoutAudit]) {
      const limited = await readHistory(row, '', { subject });
      assert.deepEqual(limited.coverage, { timeline: 'complete' });
      assert.ok(!JSON.stringify(limited).includes('Explicit hidden link'));
    }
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

  await t.test('distinguishes absent, empty and unreadable saved timelines without repairing legacy records', async () => {
    const fixtures = [
      { fields: {}, coverage: 'unavailable', total: null },
      { fields: { timeline: null }, coverage: 'unavailable', total: null },
      { fields: { timeline: [] }, coverage: 'complete', total: 0 },
      { fields: { timeline: 'unreadable' }, coverage: 'error', total: null },
    ];
    for (const { fields, coverage, total } of fixtures) {
      const row = { _id: id(), driver: driverA, notes: 'Original fixture note', ...fields };
      await Delivery.collection.insertOne(row);
      const data = await readHistory(row, '', { subject: driverA });
      assert.deepEqual(data.coverage, { timeline: coverage });
      assert.deepEqual(data.events, []);
      assert.deepEqual(data.pageInfo, { total, nextCursor: null });
      assert.deepEqual(await Delivery.collection.findOne({ _id: row._id }), row);
    }
  });

  await t.test('returns only the observed time and accuracy bound to this delivery, camera proof and handset position', async () => {
    const observedAt = '2026-10-18T20:03:08.000Z';
    const cameraAt = '2026-10-18T20:03:05.000Z';
    const submittedAt = '2026-10-18T20:03:21.000Z';
    const deliveredTime = new Date('2026-10-18T20:05:00.000Z');
    const receivedAt = new Date('2026-10-18T20:07:00.000Z');
    const accuracyMetres = 18.5;
    function cameraDelivery() {
      const _id = id();
      const actorId = String(driverA);
      const incoming = {
        photoUrl: 'https://example.invalid/camera.jpg', photoSource: 'camera', photoCapturedAt: cameraAt,
        timestamp: submittedAt, location: { lat: 25, lng: 55 },
        cameraBinding: { orderId: String(_id), actorId, capturedAt: cameraAt },
        handsetFix: { version: 1, observedAt, accuracyMetres },
      };
      const row = {
        _id, driver: driverA, deliveredTime, timeline: [], notes: 'Unrelated saved note',
        proof: { ...incoming, photoCapturedAt: new Date(cameraAt), timestamp: new Date(submittedAt), receivedAt },
      };
      row.fleetProofReceipt = captureFleetProofReceipt(row, incoming, actorId, {
        actor: { _id: driverA, role: 'driver' }, handsetLocation: incoming.location,
      });
      assert.ok(row.fleetProofReceipt?.handsetFix);
      row.fleetProofReceipt.handsetFix.observedAt = new Date(observedAt);
      return row;
    }
    const valid = cameraDelivery();
    const wrongOrder = { ...valid, _id: id() };
    const replacedPhoto = cameraDelivery();
    replacedPhoto.proof.photoUrl = 'https://example.invalid/replacement.jpg';
    const movedPhone = cameraDelivery();
    movedPhone.proof.location.lng = 54;
    const alteredFix = cameraDelivery();
    alteredFix.fleetProofReceipt.handsetFix.accuracyMetres = 1;
    const legacy = cameraDelivery();
    delete legacy.fleetProofReceipt;
    const rows = [valid, wrongOrder, replacedPhoto, movedPhone, alteredFix, legacy];
    await Delivery.collection.insertMany(rows);
    const readSavedRows = () => Delivery.collection.find({ _id: { $in: rows.map(row => row._id) } }).sort({ _id: 1 }).toArray();
    const before = await readSavedRows();
    for (const row of rows) {
      const data = await readHistory(row, '', { subject: driverA });
      assert.deepEqual(data.currentEvidence.phoneGpsFix, row === valid ? { observedAt, accuracyMetres } : null);
      assert.equal(data.currentEvidence.delivery.deliveredTime, deliveredTime.toISOString());
      assert.deepEqual(data.currentEvidence.proof, {
        photoUrl: row.proof.photoUrl, photoSource: 'camera', photoCapturedAt: cameraAt,
        timestamp: submittedAt, receivedAt: receivedAt.toISOString(), location: row.proof.location,
      });
      assert.deepEqual(data.events, []);
      const body = JSON.stringify(data);
      assert.doesNotMatch(body, /"(?:fleetProofReceipt|handsetFix|cameraBinding|sha256|photoCaptureSha256|handsetSha256|cameraReceiptBound|completionDriverId|handsetLocationBound)"/);
      const receipt = row.fleetProofReceipt;
      if (receipt) {
        for (const hash of [receipt.photoCaptureSha256, receipt.handsetSha256, receipt.handsetFix.sha256]) {
          assert.ok(!body.includes(hash));
        }
      }
    }
    assert.deepEqual(await readSavedRows(), before);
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
    const savedPlan = await optimize('optimize');
    assert.deepEqual(savedPlan.json.data, { modifiedCount: 1, handoffsCreated: 0 });
    const planRetry = await optimize('optimize');
    assert.deepEqual(planRetry.json.data, { ...savedPlan.json.data, replayed: true });
    assert.equal((await optimize('optimized-no-change')).json.data.modifiedCount, 0);
    const unassign = () => request('/deliveries/unassign-driver', {
      method: 'PATCH', body: { deliveryIds: [row.id] }, key: 'unassign',
    });
    assert.equal((await unassign()).status, 200);
    assert.equal((await unassign()).status, 200);
    assert.equal((await optimize('optimized-no-change')).json.data.replayed, true);
    const laterReplay = await optimize('optimize');
    assert.deepEqual(laterReplay.json.data, planRetry.json.data);
    assert.equal((await Delivery.findById(row.id).lean()).driver, null);
    const history = await readHistory(row);
    assert.equal(history.pageInfo.total, 4);
    assert.deepEqual(history.events.map(event => event.kind), ['driver_unassigned', 'driver_reassigned', 'driver_reassigned', 'driver_assigned']);
    assert.ok(history.events.every(event => event.actor.name === 'Fixture Operator' && event.operationId));
    assert.equal(history.events.find(event => event.operationId.startsWith('optimizer')).newValues.driver.name, 'Fixture Driver A');
  });

  await t.test('a changed route plan cannot reuse a saved key or partially apply a missing stop', async () => {
    const first = await create({ notes: 'Original note', proof: { photoUrl: 'https://example.invalid/legacy.jpg' } });
    const second = await create({ notes: 'Second fixture' });
    const beforeSecond = await Delivery.collection.findOne({ _id: second._id });
    const beforeFirst = await Delivery.collection.findOne({ _id: first._id });
    const plan = (driver, ids, key) => request('/deliveries/optimize-routes/apply', {
      method: 'POST', key, body: { routes: [{ driverId: driver, stops: ids.map((deliveryId, routeOrder) => ({ deliveryId, routeOrder })) }] },
    });
    assert.equal((await plan(driverA, [first.id, String(id())], 'missing-stop')).status, 409);
    assert.deepEqual(await Delivery.collection.findOne({ _id: first._id }), beforeFirst);
    assert.equal((await plan(driverA, [first.id, first.id], 'duplicated-stop')).status, 400);
    assert.deepEqual(await Delivery.collection.findOne({ _id: first._id }), beforeFirst);
    const saved = await plan(driverA, [first.id], 'bound route');
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    assert.equal((await plan(driverB, [first.id, second.id], 'bound route')).status, 409);
    assert.equal((await plan(driverB, [second.id], 'bound route')).status, 409);
    assert.deepEqual(await Delivery.collection.findOne({ _id: second._id }), beforeSecond);
    const after = await Delivery.collection.findOne({ _id: first._id });
    assert.deepEqual(after.proof, beforeFirst.proof);
    assert.equal(after.notes, beforeFirst.notes);
    assert.equal(String(after.driver), String(driverA));
    assert.equal(after.routeOrder, 0);
    assert.equal(after.timeline.length, beforeFirst.timeline.length + 1);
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
    const replay = await assign([unchanged, changed], driverA, 'lost batch assignment');
    assert.equal(replay.status, 200);
    assert.deepEqual(replay.json.data.assignment, first[0].json.data.assignment);
    assert.equal(replay.json.data.assignment.driverId, String(driverA));
    assert.deepEqual(replay.json.data.assignment.deliveryIds.slice().sort(), [unchanged.id, changed.id].sort());
    assert.equal(replay.json.data.deliveries.find(row => row._id === unchanged.id).driver._id, String(driverB));
    assert.equal(events.length, beforeAssignReplay);
    assert.equal(String((await Delivery.findById(unchanged._id).lean()).driver), String(driverB));

    const empty = await create({});
    const savedUnassignment = await unassign([empty, changed], 'lost batch unassignment');
    assert.equal(savedUnassignment.status, 200);
    assert.equal((await assign([empty], driverB, 'new assignment')).status, 200);
    const beforeUnassignReplay = events.length;
    const replayUnassignment = await unassign([empty, changed], 'lost batch unassignment');
    assert.equal(replayUnassignment.status, 200);
    assert.deepEqual(replayUnassignment.json.data.assignment, savedUnassignment.json.data.assignment);
    assert.deepEqual(replayUnassignment.json.data.assignment.deliveryIds, [changed.id]);
    assert.equal(replayUnassignment.json.data.assignment.driverId, null);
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
  await t.test('each completion path binds the original camera and preserves custody through photo replacement', async () => {
    for (const [index, path] of ['status', 'bag-assignment', 'complete'].entries()) {
      const bagId = 'BAG-00998' + index;
      const scheduledTime = new Date('2026-01-14T20:05:00Z');
      const row = await create({ driver: driverA, status: 'assigned', scheduledTime, notes: 'Keep original note',
        gpsLocation: {lat:25.11,lng:55.12}, trackerVisitGpsBaseline:{recordedAt:schedule,evidence:{source:'fixture'}} });
      const before = await Delivery.collection.findOne({_id:row._id});
      const clock = new Date('2026-01-14T19:59:00Z').toISOString();
      const photoUrl = 'https://example.invalid/original.jpg';
      const photo = {photoUrl, photoCapturedAt:clock, photoSource:'camera', timestamp:clock,
        cameraBinding:{orderId:row.id,actorId:String(driverA),capturedAt:clock}};
      const bag = {bagId,bagIds:[bagId],bagAcquisitions:[{orderId:row.id,bagId,method:'qr',scannedAt:clock}]};
      const send = (key, proof) => request(route(row)+'/'+path, {
        method:path === 'complete' ? 'POST' : 'PATCH', key, subject:driverA, body:{status:'delivered',proof}
      });
      const first = await send('bound-camera', {...photo,...bag});
      assert.equal(first.status,200,JSON.stringify(first.json));
      const recorded = await Delivery.collection.findOne({_id:row._id});
      assert.equal(recorded.fleetProofReceipt?.actorId,String(driverA));
      assert.deepEqual(recorded.fleetProofReceipt.receivedAt,recorded.proof.receivedAt);
      assert.equal(recorded.proof.photoCapturedAt.toISOString(),clock);
      assert.deepEqual(recorded.gpsLocation,before.gpsLocation);
      assert.deepEqual(recorded.trackerVisitGpsBaseline,before.trackerVisitGpsBaseline);
      assert.deepEqual(recorded.proof.bagIds,[bagId]);
      assert.equal(recorded.proof.bagAcquisitions[0].method,'qr');
      const movement = await Bag.collection.findOne({bagId});
      assert.equal(movement.history.length,1);
      const originalHistory = recorded.timeline;
      assert.equal((await send('bound-camera',{...photo,...bag})).status,200);
      assert.deepEqual(await Delivery.collection.findOne({_id:row._id}),recorded);
      assert.deepEqual(await Bag.collection.findOne({bagId}),movement);

      const replacement = {photoUrl:'https://example.invalid/replacement.jpg',photoSource:'upload',
        bagIds:[],bagAcquisitions:[],photoCapturedAt:'2040-01-14T19:59:00Z'};
      assert.equal((await send('new-upload',replacement)).status,200);
      const updated = await Delivery.collection.findOne({_id:row._id});
      assert.deepEqual(updated.proof.images,[replacement.photoUrl]);
      assert.equal(updated.proof.photoCapturedAt,undefined);
      assert.equal(updated.fleetProofReceipt,null);
      assert.deepEqual(updated.bagAssignment,recorded.bagAssignment);
      assert.deepEqual(updated.proof.bagScanCodes,recorded.proof.bagScanCodes);
      assert.deepEqual(updated.proof.bagIds,recorded.proof.bagIds);
      assert.deepEqual(updated.proof.bagAcquisitions,recorded.proof.bagAcquisitions);
      assert.deepEqual(updated.timeline.slice(0,-1),originalHistory);
      assert.deepEqual(updated.trackerVisitGpsBaseline,before.trackerVisitGpsBaseline);
      assert.equal(updated.notes,before.notes);
      assert.deepEqual(await Bag.collection.findOne({bagId}),movement);
    }
  });

  await t.test('multipart completion preserves the uploaded bytes and the first acknowledged URL', async t => {
    const row = await create({driver:driverA,status:'assigned'});
    const bytes = Buffer.from('anonymous upload fixture');
    const form = new FormData();
    form.append('proofImages',new Blob([bytes],{type:'image/png'}),'fixture.png');
    const uploaded = await request(route(row)+'/complete',{method:'POST',key:'multipart',subject:driverA,body:form});
    assert.equal(uploaded.status,200,JSON.stringify(uploaded.json));
    const filename = uploaded.json.data.delivery.proof.photoUrl;
    assert.match(filename,/^proofImages-[0-9]+-[0-9]+\.png$/);
    const fixtureFile = new URL('../uploads/'+filename,import.meta.url);
    t.after(()=>unlink(fixtureFile));
    assert.deepEqual(await readFile(fixtureFile),bytes);
    const stored = await Delivery.collection.findOne({_id:row._id});
    const replay = await request(route(row)+'/complete',{method:'POST',key:'multipart',subject:driverA,body:{}});
    assert.equal(replay.status,200);
    assert.deepEqual(await Delivery.collection.findOne({_id:row._id}),stored);
    assert.deepEqual(stored.proof.images,[filename]);
    assert.equal(stored.proof.photoSource,'unknown');
    assert.ok(stored.proof.receivedAt instanceof Date);
  });

  await t.test('overdue assigned collections persist both outcomes through the real route and retry after a lost response', async () => {
    const originalCapture = process.env.MATTER_REPORTING_CAPTURE_ENABLED;
    try {
      for (const capture of ['0', '1']) for (const noBagsAvailable of [false, true]) {
        process.env.MATTER_REPORTING_CAPTURE_ENABLED = capture;
        const scheduledTime = new Date(Date.now() - 2 * 86400000);
        const row = await create({ type: 'Collection', driver: driverA, status: 'assigned', scheduledTime });
        const body = { eventId: `collection-fixture-${randomUUID()}`, occurredAt: new Date().toISOString(),
          expectedScheduledTime: scheduledTime.toISOString(), noBagsAvailable,
          ...(noBagsAvailable ? {} : { photoUrl: 'https://example.invalid/original-collection.jpg' }) };
        const feed = await request('/deliveries/driver/today', { subject: driverA });
        assert.equal(feed.status, 200);
        assert.ok(feed.json.data.deliveries.some(stop => stop._id === row.id));
        assert.equal((await request(route(row) + '/collect', { subject: driverB, method: 'POST', body })).status, 403);
        const outcome = await request(route(row) + '/collect', { subject: driverA, method: 'POST', body });
        assert.equal(outcome.status, 200, JSON.stringify(outcome.json));
        const stored = await Delivery.collection.findOne({ _id: row._id });
        assert.equal(stored.status, noBagsAvailable ? 'completed' : 'collected');
        assert.equal(stored.scheduledTime.toISOString(), scheduledTime.toISOString());
        assert.equal(String(stored.driver), String(driverA));
        assert.equal(stored.collectionDetails.noBagsAvailable, noBagsAvailable);
        assert.equal(stored.collectionDetails.attemptedAt.toISOString(), body.occurredAt);
        if (noBagsAvailable) assert.equal(stored.collectionDetails.collectedAt, null);
        else assert.equal(stored.collectionDetails.collectedPhotoUrl, body.photoUrl);
        const refreshed = await request('/deliveries/driver/today', { subject: driverA });
        assert.ok(!refreshed.json.data.deliveries.some(stop => stop._id === row.id));
        const recovered = await request(route(row), { subject: driverA });
        assert.equal(recovered.status, 200);
        assert.equal(recovered.json.data.delivery.status, stored.status);
        const watermark = await readReportingWatermark();
        const retry = await request(route(row) + '/collect', { subject: driverA, method: 'POST', body });
        assert.equal(retry.status, 200); assert.equal(retry.json.duplicate, true);
        assert.deepEqual(await Delivery.collection.findOne({ _id: row._id }), stored);
        assert.equal(await readReportingWatermark(), watermark);
        const changedOutcome = await request(route(row) + '/collect', { subject: driverA, method: 'POST', body: { ...body, noBagsAvailable: !noBagsAvailable } });
        assert.equal(changedOutcome.status, 409);
      }
    } finally { process.env.MATTER_REPORTING_CAPTURE_ENABLED = originalCapture; }
  });

  await t.test('Dubai overnight filters preserve exact boundary and millisecond classifications on old records', async () => {
    const scheduledTime = new Date('2026-01-14T20:05:00Z');
    const offsets = [-10800001, -10800000, 0, 1];
    const rows = [];
    for (const offset of offsets) {
      rows.push(await create({driver:driverA,status:'delivered',scheduledTime,
        deliveredTime:new Date(+scheduledTime+offset),lateMinutes:0,earlyMinutes:0}));
    }
    const priorDay = await create({driver:driverA,status:'delivered',
      scheduledTime:new Date('2026-01-14T19:59:59Z'),deliveredTime:new Date('2026-01-14T20:00:01Z')});
    for (const [filter,index] of [['early',0],['late',3]]) {
      const list = await request('/deliveries/late-early?startDate=2026-01-15&endDate=2026-01-15&type='+filter);
      assert.equal(list.status,200);
      assert.deepEqual(list.json.deliveries.filter(row=>rows.some(source=>source.id===row._id)).map(row=>row._id),[rows[index].id]);
      assert.ok(!list.json.deliveries.some(row=>row._id===priorDay.id));
    }
    const read = await request('/deliveries/timing-records?start=2026-01-15&end=2026-01-15');
    assert.equal(read.status,200);
    assert.deepEqual(rows.map(row=>read.json.data.records.find(record=>record._id===row.id)?.timing),['early','on','on','late']);
  });

});
