import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import test from 'node:test';
import FleetAssignmentReceipt from '../models/FleetAssignmentReceipt.js';
import User from '../models/User.js';
import Vehicle from '../models/Vehicle.js';
import { readFleetTrackerBinding } from '../services/fleetDispatchStore.js';
import { inspectReportingMongoTopology, readReportingChanges, readReportingWatermark } from '../services/reportingOutbox.js';
import truckoomApiService from '../services/truckoomApiService.js';
import dispatcherFleet from './dispatcherFleet.js';
import drivers from './drivers.js';
import externalReporting from './externalReportingApi.js';
import truckoom from './truckoomApi.js';
import users from './users.js';
import vehicles from './vehicles.js';

const uri = process.env.REPORTING_TEST_MONGO_URI;
const actor = 'a'.repeat(24);
const admin = 'b'.repeat(24);
const viewer = 'c'.repeat(24);
const denied = 'd'.repeat(24);
const first = '1'.repeat(24);
const second = '2'.repeat(24);
const third = '3'.repeat(24);
const outside = '4'.repeat(24);
const van = '5'.repeat(24);
const bike = '6'.repeat(24);
const trackedBike = '7'.repeat(24);
const inactiveHolder = '8'.repeat(24);
const otherRoleHolder = '9'.repeat(24);
const privateVanAlias = 'fixture-tracked-van';
const privateBikeAlias = 'fixture-tracked-bike';
const staffSecret = 'synthetic-dispatcher-fleet-staff-secret';
const command = (kind, ...pairs) => ({ kind, pairs: pairs.map(([driverId, sourceVehicleId]) => ({ driverId, sourceVehicleId })) });

const bearer = id => ({ authorization: 'Bearer ' + jwt.sign({ id }, staffSecret) });

async function request(router, method, routePath, { path = routePath, params = {}, body, headers = {} } = {}) {
  const route = router.stack.find(layer => layer.route?.path === routePath && layer.route.methods[method]);
  assert.ok(route, method + ' ' + routePath);
  const req = { method: method.toUpperCase(), path, body, params, headers, get(name) { return this.headers[name.toLowerCase()]; } };
  const res = {
    code: 200,
    headers: {},
    locals: {},
    set(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; },
    sendStatus(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
  for (const middleware of [...router.stack.filter(layer => !layer.route), ...route.route.stack]) {
    let passed = false;
    await middleware.handle(req, res, () => { passed = true; });
    if (!passed) break;
  }
  return res;
}

function useEnv(t, entries) {
  const before = Object.fromEntries(Object.keys(entries).map(name => [name, process.env[name]]));
  Object.assign(process.env, entries);
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

const syntheticUser = (id, role, alias = null) => ({
  _id: new mongoose.Types.ObjectId(id), role, isActive: true, email: id + '@example.invalid',
  password: 'fixture-not-used-for-login', profile: { firstName: 'Fixture', truckoomVehicleNo: alias, vehicleType: 'car' },
});

test('the authorized Dispatch save powers Fleet, Live Tracking and the sequenced reporting receipt', { skip: !uri, timeout: 55_000 }, async t => {
  assert.equal(uri, 'mongodb://127.0.0.1:27017/driver_reports_ci?directConnection=true');
  const dbName = `fleet_assignment_fixture_${randomUUID().replaceAll('-', '')}`;
  await mongoose.connect(uri, { dbName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    assert.equal(mongoose.connection.name, dbName);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  assert.deepEqual(await inspectReportingMongoTopology(), { topology: 'replica_set', supported: true, writable: true });
  useEnv(t, {
    JWT_SECRET: staffSecret,
    DELIVERY_API_KEYS: 'reporting:synthetic-reporting-key,ordinary:synthetic-ordinary-key',
    MATTER_REPORTING_API_CLIENTS: 'reporting',
    MATTER_REPORTING_CAPTURE_ENABLED: '1',
    MATTER_DISPATCH_FLEET_ENABLED: '1',
    MATTER_DISPATCH_FLEET_OPERATORS: [actor, admin, viewer].join(','),
    MATTER_FLEET_LINK_SECRET: 'synthetic-local-review-secret'.repeat(2),
    MATTER_DISPATCH_FLEET_ROSTER: JSON.stringify({
      driverIds: [first, second, third],
      assets: [
        { sourceVehicleId: van, vehicleClass: 'van', trackerAlias: privateVanAlias },
        { sourceVehicleId: bike, vehicleClass: 'bike', trackerAlias: null },
        { sourceVehicleId: trackedBike, vehicleClass: 'bike', trackerAlias: privateBikeAlias },
      ],
    }),
  });
  await User.collection.insertMany([
    syntheticUser(actor, 'dispatcher'), syntheticUser(admin, 'super_admin'), syntheticUser(viewer, 'viewer'),
    syntheticUser(denied, 'dispatcher'), syntheticUser(first, 'driver', privateVanAlias), syntheticUser(second, 'driver'),
    syntheticUser(third, 'driver'), syntheticUser(outside, 'driver', 'fixture-unmanaged-old'),
    { ...syntheticUser(inactiveHolder, 'driver'), isActive: false },
    syntheticUser(otherRoleHolder, 'viewer'),
  ]);
  await Vehicle.create([
    { _id: van, vehicleId: 'FIXTURE-VAN', plateNumber: 'V-001', type: 'van', status: 'active', assignedDriver: first },
    { _id: bike, vehicleId: 'FIXTURE-BIKE', plateNumber: 'B-001', type: 'bike', status: 'idle', assignedDriver: second },
    { _id: trackedBike, vehicleId: 'FIXTURE-TRACKED-BIKE', plateNumber: 'B-002', type: 'bike', status: 'active' },
  ]);

  const staffHeaders = id => ({ ...bearer(id), 'x-matter-fleet-actor': id });
  const dispatch = (body, headers = staffHeaders(actor)) => request(dispatcherFleet, 'post', '/', { headers, body });
  const options = headers => request(dispatcherFleet, 'get', '/options', { headers });
  const reporting = (id, key) => request(externalReporting, 'get', '/fleet-assignments/:id', {
    path: '/fleet-assignments/' + id, params: { id }, headers: { 'x-api-key': key },
  });
  const fleet = id => request(vehicles, 'get', '/:id', { params: { id }, headers: bearer(actor) });
  const editFleet = (id, body, headers = bearer(admin)) => request(vehicles, 'put', '/:id', { params: { id }, headers, body });
  const updateTracker = (vehicleNo, driverId, fleetAssignment, headers = bearer(admin)) => request(truckoom, 'put', '/vehicles/:vehicleNo/driver', {
    params: { vehicleNo }, headers, body: { driverId, ...(fleetAssignment && { fleetAssignment }) },
  });
  const editDriver = (id, body) => request(drivers, 'put', '/:id', { params: { id }, headers: bearer(admin), body });
  const driverMapping = async id => (await User.findById(id).select('profile').lean()).profile;
  const review = async (input, headers) => {
    const res = await dispatch({ phase: 'review', command: input }, headers);
    assert.equal(res.code, 200, res.body?.message);
    return { phase: 'commit', command: input, operationId: res.body.data.operationId, reviewProof: res.body.data.reviewProof };
  };

  assert.equal((await options({})).code, 401);
  assert.equal((await options(staffHeaders(viewer))).code, 403);
  assert.equal((await options(staffHeaders(denied))).code, 404);
  assert.equal((await options({ ...bearer(actor), 'x-matter-fleet-actor': denied })).code, 403);
  assert.equal((await options({ ...staffHeaders(actor), 'sec-fetch-site': 'cross-site' })).code, 403);
  const roster = await options(staffHeaders(actor));
  assert.equal(roster.code, 200);
  assert.equal(roster.headers['Cache-Control'], 'private, no-store');
  assert.deepEqual(roster.body.data.map(row => [row.id, row.type, row.driverId, row.available]), [
    [bike, 'bike', second, true], [trackedBike, 'bike', null, true], [van, 'van', first, true],
  ]);
  assert.ok(!JSON.stringify(roster.body).includes(privateVanAlias));

  const captureDisabled = await review(command('assign', [first, van]));
  process.env.MATTER_REPORTING_CAPTURE_ENABLED = '0';
  assert.equal((await dispatch(captureDisabled)).code, 503);
  assert.equal(await FleetAssignmentReceipt.countDocuments({ operationId: captureDisabled.operationId }), 0);
  assert.equal((await driverMapping(first)).truckoomVehicleNo, privateVanAlias);
  process.env.MATTER_REPORTING_CAPTURE_ENABLED = '1';

  const directNetwork = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected network use in Dispatch'); });
  const base = await readReportingWatermark();
  await t.test('transaction admission failure leaves owners, tracker links and receipts unchanged', async subtest => {
    const unavailable = subtest.mock.method(mongoose.connection, 'transaction', async () => {
      throw new Error('Fixture transaction unavailable');
    });
    assert.equal((await dispatch(captureDisabled)).code, 503);
    assert.equal(unavailable.mock.callCount(), 1);
    assert.equal(String((await fleet(van)).body.data.assignedDriver._id), first);
    assert.equal((await driverMapping(first)).truckoomVehicleNo, privateVanAlias);
    assert.equal(await FleetAssignmentReceipt.countDocuments({ operationId: captureDisabled.operationId }), 0);
    assert.equal(await readReportingWatermark(), base);
  });
  const firstSaved = await dispatch(captureDisabled);
  assert.equal(firstSaved.code, 200, firstSaved.body?.message);
  const firstReceiptId = firstSaved.body.data.receiptId;
  const baseline = await reporting(firstReceiptId, 'synthetic-reporting-key');
  assert.equal(baseline.code, 200);
  assert.deepEqual(baseline.body.data, {
    id: firstReceiptId, sourceVersion: base + 1, previousReceiptId: null, operationId: captureDisabled.operationId,
    actorId: actor, kind: 'assign', effectiveAt: firstSaved.body.data.effectiveAt,
    changes: [{ sourceVehicleId: van, vehicleClass: 'van', previousDriverId: first, driverId: first }],
  });
  assert.equal((await reporting(firstReceiptId, 'synthetic-ordinary-key')).code, 403);
  assert.equal((await reporting(firstReceiptId, 'invalid-key')).code, 401);
  assert.equal((await reporting('invalid-id', 'synthetic-reporting-key')).code, 400);
  assert.equal((await reporting('f'.repeat(24), 'synthetic-reporting-key')).code, 404);

  const stale = await review(command('end', [first, null]));
  const swap = await review(command('swap', [first, bike], [second, van]));
  const responses = await Promise.all([dispatch(swap), dispatch(swap)]);
  assert.ok(responses.every(res => res.code === 200), JSON.stringify(responses.map(res => res.body)));
  assert.deepEqual(responses[0].body, responses[1].body);
  const swapReceiptId = responses[0].body.data.receiptId;
  const savedSwap = (await reporting(swapReceiptId, 'synthetic-reporting-key')).body.data;
  assert.equal(savedSwap.previousReceiptId, firstReceiptId);
  assert.deepEqual(savedSwap.changes, [
    { sourceVehicleId: van, vehicleClass: 'van', previousDriverId: first, driverId: second },
    { sourceVehicleId: bike, vehicleClass: 'bike', previousDriverId: second, driverId: first },
  ]);
  assert.deepEqual(await dispatch(stale).then(res => res.code), 409);
  assert.equal((await dispatch({ ...swap, reviewProof: 'altered proof' })).code, 409);
  assert.equal(await readReportingWatermark(), base + 2);

  const vanAfter = await fleet(van);
  assert.equal(String(vanAfter.body.data.assignedDriver._id), second);
  assert.equal(String((await fleet(bike)).body.data.assignedDriver._id), first);
  assert.equal((await driverMapping(second)).truckoomVehicleNo, privateVanAlias);
  assert.equal((await driverMapping(first)).truckoomVehicleNo, null);
  assert.equal((await driverMapping(first)).vehicleType, 'car');
  const beforeSwap = new Date(firstSaved.body.data.effectiveAt);
  const swapTime = new Date(responses[0].body.data.effectiveAt);
  assert.equal(await readFleetTrackerBinding(first, beforeSwap, swapTime), null);
  assert.equal((await readFleetTrackerBinding(second, swapTime, swapTime)).trackerAlias, privateVanAlias);
  t.mock.method(truckoomApiService, 'getFleetStatus', async () => [{ vehicleNo: privateVanAlias }]);
  const live = await request(truckoom, 'get', '/vehicles', { headers: bearer(admin) });
  assert.equal(live.code, 200);
  assert.equal(live.body.data[0].driver.id, second);
  assert.equal(directNetwork.mock.callCount(), 0);

  assert.equal((await editFleet(van, { assignedDriver: { _id: second }, type: 'van', notes: 'Routine service' })).code, 200);
  assert.equal((await Vehicle.findById(van).lean()).notes, 'Routine service');
  assert.equal((await editFleet(van, { assignedDriver: first })).code, 409);
  assert.equal((await editFleet(van, { type: 'car' })).code, 409);
  assert.equal((await request(vehicles, 'post', '/', {
    headers: bearer(admin), body: { vehicleId: 'BLOCKED', type: 'bike', plateNumber: 'TEST-3', assignedDriver: first },
  })).code, 409);
  assert.equal((await updateTracker(privateVanAlias, outside)).code, 409);
  assert.equal((await updateTracker('fixture-unmanaged-new', second)).code, 409);
  assert.equal((await updateTracker('fixture-unmanaged-new', outside)).code, 200);
  assert.equal((await updateTracker(' fixture-unmanaged-new ', 'f'.repeat(24))).code, 404);
  assert.equal((await driverMapping(outside)).truckoomVehicleNo, 'fixture-unmanaged-new');
  assert.equal((await updateTracker(' fixture-unmanaged-new ', inactiveHolder)).code, 409);
  assert.equal((await editDriver(inactiveHolder, { profile: { truckoomVehicleNo: ' fixture-unmanaged-new ' } })).code, 409);
  assert.equal((await driverMapping(outside)).truckoomVehicleNo, 'fixture-unmanaged-new');
  assert.equal((await updateTracker('fixture-unmanaged-new', null)).code, 200);
  assert.equal((await driverMapping(outside)).truckoomVehicleNo, null);
  assert.equal((await editDriver(outside, { profile: { truckoomVehicleNo: '  fixture-other-link  ' } })).code, 200);
  assert.equal((await driverMapping(outside)).truckoomVehicleNo, 'fixture-other-link');
  assert.equal((await editDriver(first, { profile: { truckoomVehicleNo: privateVanAlias } })).code, 409);
  assert.equal((await editDriver(second, { phone: '5550100', profile: { truckoomVehicleNo: privateVanAlias } })).code, 200);
  assert.equal((await driverMapping(second)).truckoomVehicleNo, privateVanAlias);
  assert.equal((await driverMapping(second)).phone, '5550100');
  assert.equal((await request(users, 'delete', '/:id', { params: { id: first }, headers: bearer(admin) })).code, 409);

  const saveTrackedBike = await review(command('assign', [third, trackedBike]));
  const competingBike = await review(command('assign', [first, trackedBike]));
  const [tracked, legacyClaim] = await Promise.all([dispatch(saveTrackedBike), updateTracker(privateBikeAlias, outside)]);
  assert.equal(legacyClaim.code, 409);
  assert.equal(tracked.code, 200, tracked.body?.message);
  assert.equal((await driverMapping(third)).truckoomVehicleNo, privateBikeAlias);
  assert.equal((await dispatch(competingBike)).code, 409);

  const patch = await request(drivers, 'patch', '/:id/status', {
    params: { id: second }, headers: bearer(admin), body: { isActive: false },
  });
  assert.equal(patch.code, 200);
  const end = await review(command('end', [second, null]));
  const failAfterWrites = t.mock.method(FleetAssignmentReceipt, 'create', async () => { throw new Error('Fixture receipt write failure'); });
  assert.equal((await dispatch(end)).code, 503);
  assert.equal(failAfterWrites.mock.callCount(), 1);
  failAfterWrites.mock.restore();
  assert.equal(String((await fleet(van)).body.data.assignedDriver._id), second);
  assert.equal((await driverMapping(second)).truckoomVehicleNo, privateVanAlias);
  assert.equal(await readReportingWatermark(), base + 3);
  assert.equal(await FleetAssignmentReceipt.countDocuments({ operationId: end.operationId }), 0);

  const ended = await dispatch(end);
  assert.equal(ended.code, 200, ended.body?.message);
  assert.equal((await fleet(van)).body.data.assignedDriver, null);
  assert.equal((await driverMapping(second)).truckoomVehicleNo, null);
  const endReceipt = await reporting(ended.body.data.receiptId, 'synthetic-reporting-key');
  assert.equal(endReceipt.body.data.previousReceiptId, tracked.body.data.receiptId);
  const unsaved = await review(command('end', [first, null]));
  const actualNow = Date.now;
  const clock = t.mock.method(Date, 'now', () => actualNow() + 11 * 60_000);
  assert.deepEqual((await dispatch(swap)).body, responses[0].body);
  assert.equal((await dispatch(unsaved)).code, 422);
  clock.mock.restore();

  const page = await readReportingChanges({ after: String(base) });
  assert.deepEqual(page.data.map(({ eventType, subjectId, occurredAt, sourceVersion }) =>
    [eventType, subjectId, occurredAt, sourceVersion]), [
    ['fleet.assignment-changed', firstReceiptId, firstSaved.body.data.effectiveAt, base + 1],
    ['fleet.assignment-changed', swapReceiptId, responses[0].body.data.effectiveAt, base + 2],
    ['fleet.assignment-changed', tracked.body.data.receiptId, tracked.body.data.effectiveAt, base + 3],
    ['fleet.assignment-changed', ended.body.data.receiptId, ended.body.data.effectiveAt, base + 4],
  ]);
  assert.equal(page.hasMore, false);
  assert.equal((await FleetAssignmentReceipt.collection.indexes()).find(index => index.key.operationId === 1).unique, true);
  assert.equal(directNetwork.mock.callCount(), 0);
  const adminHeaders = staffHeaders(admin);
  const linkingCommand = command('assign', [first, van]);
  const { phase: _linkPhase, ...linkingReview } = await review(linkingCommand, adminHeaders);
  const edit = { assignedDriver: first, fleetAssignment: linkingReview };
  assert.equal((await editFleet(van, edit)).code, 403); // Actor header, in addition to the Fleet role.
  assert.equal((await editFleet(van, edit, staffHeaders(actor))).code, 403); // Dispatch operator alone cannot edit Fleet.
  assert.equal((await editFleet(van, { ...edit, notes: 'mixed edit' }, adminHeaders)).code, 422);
  assert.equal((await editFleet(van, { ...edit, assignedDriver: third }, adminHeaders)).code, 422);
  assert.equal((await updateTracker(privateBikeAlias, first, linkingReview, adminHeaders)).code, 422);
  assert.equal(await FleetAssignmentReceipt.countDocuments({ operationId: linkingReview.operationId }), 0);

  process.env.MATTER_REPORTING_CAPTURE_ENABLED = '0';
  assert.equal((await editFleet(van, edit, adminHeaders)).code, 503);
  assert.equal((await fleet(van)).body.data.assignedDriver, null);
  assert.equal((await driverMapping(first)).truckoomVehicleNo, null);
  process.env.MATTER_REPORTING_CAPTURE_ENABLED = '1';

  const setter = 'profile.truckoomVehicleNo';
  for (const holder of [inactiveHolder, otherRoleHolder]) {
    // Insert an isolated anomaly after review to exercise the transactional check.
    await User.collection.updateOne({ _id: new mongoose.Types.ObjectId(holder) }, { $set: { [setter]: '\u00a0' + privateVanAlias + '\t' } });
    assert.equal((await editFleet(van, edit, adminHeaders)).code, 409, 'Conflicting holder ' + holder);
    assert.equal((await driverMapping(holder)).truckoomVehicleNo, '\u00a0' + privateVanAlias + '\t');
    await User.collection.updateOne({ _id: new mongoose.Types.ObjectId(holder) }, { $set: { [setter]: null } });
  }

  const savedViaFleet = await editFleet(van, edit, adminHeaders);
  assert.equal(savedViaFleet.code, 200, savedViaFleet.body?.message);
  assert.equal(String(savedViaFleet.body.data.assignedDriver._id), first);
  assert.equal((await driverMapping(first)).truckoomVehicleNo, privateVanAlias);
  assert.equal((await fleet(bike)).body.data.assignedDriver, null);
  const replayViaTracker = await updateTracker(privateVanAlias, first, linkingReview, adminHeaders);
  assert.equal(replayViaTracker.code, 200, replayViaTracker.body?.message);
  assert.deepEqual(replayViaTracker.body.fleetAssignment, savedViaFleet.body.fleetAssignment);
  assert.equal(await FleetAssignmentReceipt.countDocuments({ operationId: linkingReview.operationId }), 1);

  const trackedSwap = command('swap', [first, trackedBike], [third, van]);
  const actorSwap = await review(trackedSwap);
  const adminSwap = await review(trackedSwap, adminHeaders);
  const outcomes = await Promise.all([dispatch(actorSwap), dispatch(adminSwap, adminHeaders)]);
  assert.deepEqual(outcomes.map(response => response.code).sort(), [200, 409]);
  assert.equal((await driverMapping(first)).truckoomVehicleNo, privateBikeAlias);
  assert.equal((await driverMapping(third)).truckoomVehicleNo, privateVanAlias);
  assert.equal(String((await fleet(van)).body.data.assignedDriver._id), third);
  assert.equal(String((await fleet(trackedBike)).body.data.assignedDriver._id), first);
  assert.equal(await FleetAssignmentReceipt.countDocuments({ operationId: { $in: [actorSwap.operationId, adminSwap.operationId] } }), 1);

  const { phase: _endPhase, ...endReview } = await review(command('end', [third, null]), adminHeaders);
  assert.equal((await updateTracker(privateBikeAlias, null, endReview, adminHeaders)).code, 409);
  assert.equal(await FleetAssignmentReceipt.countDocuments({ operationId: endReview.operationId }), 0);
  const savedViaTracker = await updateTracker(privateVanAlias, null, endReview, adminHeaders);
  assert.equal(savedViaTracker.code, 200, savedViaTracker.body?.message);
  assert.equal(savedViaTracker.body.data.driver, null);
  assert.equal((await driverMapping(third)).truckoomVehicleNo, null);
  assert.equal((await fleet(van)).body.data.assignedDriver, null);
  assert.equal((await editFleet(trackedBike, { assignedDriver: null, fleetAssignment: endReview }, adminHeaders)).code, 409);
  assert.deepEqual((await editFleet(van, { assignedDriver: null, fleetAssignment: endReview }, adminHeaders)).body.fleetAssignment,
    savedViaTracker.body.fleetAssignment);
  assert.equal(await readReportingWatermark(), base + 7);
  assert.equal(directNetwork.mock.callCount(), 0);

  process.env.MATTER_DISPATCH_FLEET_ENABLED = '0';
  assert.equal((await dispatch(swap)).code, 404);
  assert.equal((await editFleet(van, edit, adminHeaders)).code, 404);
  assert.equal((await updateTracker(privateVanAlias, first, linkingReview, adminHeaders)).code, 404);
  assert.equal((await updateTracker(privateVanAlias, outside)).code, 409);
  assert.equal((await editFleet(van, { assignedDriver: first })).code, 409);
  assert.equal((await editFleet(van, { notes: 'routine edit while paused' })).code, 200);

  await t.test('unmanaged writers serialize across routes without capture, and keyed transfer rolls back and replays safely', async subtest => {
    process.env.MATTER_REPORTING_CAPTURE_ENABLED = '0';
    const driverA = 'e'.repeat(24);
    const driverB = 'f'.repeat(24);
    const alias = 'fixture-contested-tracker';
    await User.collection.insertMany([syntheticUser(driverA, 'driver'), syntheticUser(driverB, 'driver')]);
    const tracker = (aliasValue, body) => request(truckoom, 'put', '/vehicles/:vehicleNo/driver', {
      params: { vehicleNo: aliasValue }, headers: bearer(admin), body,
    });
    const outcomes = await Promise.all([
      editDriver(driverA, { profile: { truckoomVehicleNo: '  ' + alias + '\t' } }),
      tracker(alias, { driverId: driverB, expectedDriverId: null, operationId: 'claim-tracker-fixture' }),
    ]);
    assert.deepEqual(outcomes.map(result => result.code).sort(), [200, 409]);
    const owner = outcomes[0].code === 200 ? driverA : driverB;
    const next = owner === driverA ? driverB : driverA;
    assert.equal((await driverMapping(owner)).truckoomVehicleNo, alias);
    assert.equal((await driverMapping(next)).truckoomVehicleNo, null);

    const transfer = { driverId: next, expectedDriverId: owner, releaseDriverId: owner, operationId: 'transfer-tracker-fixture' };
    let releasedInTransaction = false;
    const forced = subtest.mock.method(User, 'findOneAndUpdate', (_filter, _update, options) => ({
      async select() {
        const row = await User.findById(owner).session(options.session).lean();
        releasedInTransaction = row.profile.truckoomVehicleNo === null;
        throw Object.assign(new Error('Fixture failure after tracker release'), { code: 20 });
      },
    }));
    assert.equal((await tracker(alias, transfer)).code, 503);
    forced.mock.restore();
    assert.equal(releasedInTransaction, true);
    assert.equal((await driverMapping(owner)).truckoomVehicleNo, alias);
    assert.equal((await driverMapping(next)).truckoomVehicleNo, null);

    assert.equal((await tracker(alias, { driverId: next })).code, 409);
    const saved = await tracker(alias, transfer);
    assert.equal(saved.code, 200, saved.body?.message);
    assert.equal((await driverMapping(owner)).truckoomVehicleNo, null);
    assert.equal((await driverMapping(next)).truckoomVehicleNo, alias);

    const release = { driverId: null, expectedDriverId: next, operationId: 'release-tracker-fixture' };
    const released = await tracker(alias, release);
    assert.equal(released.code, 200);
    assert.equal((await tracker(alias, { driverId: owner, expectedDriverId: null, operationId: 'claim-after-release' })).code, 200);
    assert.deepEqual((await tracker(alias, release)).body, { ...released.body, replayed: true });
    assert.deepEqual((await tracker(alias, transfer)).body, { ...saved.body, replayed: true });
    assert.equal((await tracker(alias, { ...release, expectedDriverId: owner })).code, 409);
    assert.equal((await driverMapping(owner)).truckoomVehicleNo, alias);
    assert.equal((await request(users, 'put', '/:id', {
      params: { id: owner }, headers: bearer(admin), body: { role: 'viewer' },
    })).code, 409);
    assert.equal(await readReportingWatermark(), base + 7);

    // Fleet can hold two ordinary vehicles for the same driver. Releasing
    // one must preserve the other, its notes and the separate tracker link.
    const createVehicle = label => request(vehicles, 'post', '/', { headers: bearer(admin), body: {
      vehicleId: label, plateNumber: label, type: 'car', assignedDriver: owner, notes: 'Original fixture note',
    } });
    const vehicleA = await createVehicle('FIXTURE-MULTI-A');
    const vehicleB = await createVehicle('FIXTURE-MULTI-B');
    assert.equal(vehicleA.code, 201);
    assert.equal(vehicleB.code, 201);
    const peerBefore = await Vehicle.collection.findOne({ _id: vehicleB.body.data._id });
    assert.equal(String(peerBefore.assignedDriver), owner);
    assert.equal((await editFleet(String(vehicleA.body.data._id), { assignedDriver: null })).code, 200);
    assert.deepEqual(await Vehicle.collection.findOne({ _id: vehicleB.body.data._id }), peerBefore);
    assert.equal((await driverMapping(owner)).truckoomVehicleNo, alias);

    // BSON numeric provider IDs predate the String schema. The same tracker
    // identity must match on both reads and conditional writes.
    const fixtureUserId = new mongoose.Types.ObjectId(next);
    await User.collection.updateOne({ _id: fixtureUserId }, { $set: { [setter]: 90471, 'profile.phone': 'fixture-phone' } });
    const beforeLegacy = await User.collection.findOne({ _id: fixtureUserId });
    assert.equal((await editDriver(next, { profile: { truckoomVehicleNo: {} } })).code, 400);
    assert.deepEqual(await User.collection.findOne({ _id: fixtureUserId }), beforeLegacy);
    assert.equal((await tracker('90471', { driverId: owner })).code, 409);
    assert.equal((await tracker('90471', { driverId: null })).code, 200);
    const afterLegacy = await User.collection.findOne({ _id: fixtureUserId });
    assert.deepEqual(afterLegacy.profile, { ...beforeLegacy.profile, truckoomVehicleNo: null });
    await User.collection.updateOne({ _id: fixtureUserId }, { $set: { [setter]: 90471 } });
    assert.equal((await editDriver(next, { profile: { truckoomVehicleNo: 'fixture-relinked' } })).code, 200);
    assert.equal((await driverMapping(next)).phone, 'fixture-phone');
    assert.equal((await driverMapping(next)).truckoomVehicleNo, 'fixture-relinked');
    assert.equal((await tracker('fixture-relinked', { driverId: null })).code, 200);

    const lifecycle = request(users, 'delete', '/:id', { params: { id: next }, headers: bearer(admin) });
    const create = request(vehicles, 'post', '/', { headers: bearer(admin), body: {
      vehicleId: 'FIXTURE-UNMANAGED', plateNumber: 'X-01', type: 'car', assignedDriver: next,
    } });
    const [deleted, created] = await Promise.all([lifecycle, create]);
    assert.ok((deleted.code === 200 && created.code === 400) || (deleted.code === 409 && created.code === 201),
      JSON.stringify([deleted.code, created.code, created.body?.message]));
    const stored = await Vehicle.findOne({ vehicleId: 'FIXTURE-UNMANAGED' }).lean();
    if (stored) {
      assert.equal(String(stored.assignedDriver), next);
      assert.equal(await User.exists({ _id: next }).then(Boolean), true);
      const demotion = await request(users, 'put', '/:id', { params: { id: next }, headers: bearer(admin), body: { role: 'viewer' } });
      assert.equal(demotion.code, 409);
      assert.equal((await editFleet(String(stored._id), { assignedDriver: null })).code, 200);
      assert.equal((await request(users, 'delete', '/:id', { params: { id: next }, headers: bearer(admin) })).code, 200);
    }
  });
});
