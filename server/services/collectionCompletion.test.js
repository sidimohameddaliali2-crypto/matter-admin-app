import test, { beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { collectionCompletion } from './collectionCompletion.js';
import Delivery from '../models/Delivery.js';
import mongoose from 'mongoose';
import { guardCollectionEdit } from './collectionTransitionGuards.js';
import User from '../models/User.js';
import router from '../routes/deliveries.js';
const driver = { _id: '6909cbb018d53863aab84720', role: 'driver', profile: { firstName: 'Driver' } };
const record = { _id: '6b1144cfb3bf63fbea73bc8f', type: 'Collection', status: 'assigned', driver: driver._id, customerId: 'C001', scheduledTime: new Date('2026-12-03T20:00:00Z'), createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-03T10:00:00Z') };
const now = new Date('2026-12-04T04:00:00Z');
const input = { eventId: 'collection-event-001', occurredAt: '2026-12-04T02:00:00Z', photoUrl: 'https://photos.example.com/collection.jpg' };
afterEach(() => mock.restoreAll());
beforeEach(() => mock.method(console, 'error', () => {}));
test('only the assigned driver can complete an open collection with proof', () => {
  assert.throws(() => collectionCompletion(record, input, { ...driver, _id: 'other' }, now), error => error.statusCode === 403);
  assert.throws(() => collectionCompletion(record, input, { ...driver, permissionsConfigured: true, permissions: { deliveries: false } }, now), error => error.statusCode === 403);
  for (const status of ['collected', 'completed', 'delivered', 'cancelled']) assert.throws(() => collectionCompletion({ ...record, status }, input, driver, now), /closed/);
  assert.throws(() => collectionCompletion({ ...record, collectionArchive: { archivedAt: now } }, input, driver, now), /archived/);
  assert.throws(() => collectionCompletion(record, { ...input, photoUrl: '' }, driver, now), /photo/);
  assert.throws(() => collectionCompletion(record, { ...input, expectedScheduledTime: '2026-12-04T20:00:00Z' }, driver, now), /rescheduled/);
});
test('offline replay retains attempt time and never shifts schedule or touches bag custody/refunds', () => {
  const result = collectionCompletion(record, input, driver, now);
  assert.equal(result.update.$set.status, 'collected');
  assert.equal(result.update.$set.completedAt.toISOString(), input.occurredAt.replace('Z', '.000Z'));
  assert.equal(result.update.$set.scheduledTime, undefined);
  assert.equal(result.update.$set.collectionRefund, undefined);
  assert.equal(result.update.$set['collectionDetails.bagIds'], undefined);
  assert.equal(result.update.$set['collectionDetails.completionReceipt'].receivedAt, now);
  assert.throws(() => collectionCompletion(record, { ...input, occurredAt: '2026-12-05T00:00:00Z' }, driver, now), /time/);
});
test('no-bag attempts close as completed with no collected time and cannot trigger a refund', () => {
  const result = collectionCompletion(record, { ...input, noBagsAvailable: true, photoUrl: '' }, driver, now);
  assert.equal(result.update.$set.status, 'completed');
  assert.equal(result.update.$set['collectionDetails.noBagsAvailable'], true);
  assert.equal(result.update.$set['collectionDetails.collectedAt'], null);
});
test('retry receipts are idempotent and cannot rewrite the original outcome or actor', () => {
  const closed = { ...record, status: 'collected', collectionDetails: { completionReceipt: { eventId: input.eventId, actor: driver._id, noBagsAvailable: false } } };
  assert.equal(collectionCompletion(closed, input, driver, now).duplicate, true);
  assert.throws(() => collectionCompletion(closed, { ...input, noBagsAvailable: true }, driver, now), /different result/);
  assert.throws(() => collectionCompletion(closed, input, { _id: 'admin', role: 'admin' }, now), /different result/);
});
test('new receipts bind the original photo, capture time and bag evidence across retries', () => {
  const completionReceipt = collectionCompletion(record, input, driver, now).update.$set['collectionDetails.completionReceipt'];
  const closed = { ...record, status: 'collected', collectionDetails: { completionReceipt } };
  assert.equal(collectionCompletion(closed, input, driver, now).duplicate, true);
  for (const changed of [{ photoUrl: 'https://photos.example.com/another.jpg' }, { occurredAt: '2026-12-04T03:00:00Z' },
    { bagIds: ['BAG-00001'] }, { proof: { photoSource: 'camera', timestamp: '2026-12-04T03:00:00Z' } }]) {
    assert.throws(() => collectionCompletion(closed, { ...input, ...changed }, driver, now), error => error.statusCode === 409);
  }
});
const route = path => router.stack.find(layer => layer.route?.path === path && (layer.route.methods.post || layer.route.methods.patch)).route.stack.at(-1).handle;
const reply = () => ({ code: 200, status(value) { this.code = value; return this; }, json(value) { this.body = value; return this; } });
test('collection route atomically fences assignment/revision and does not confirm a competing update', async () => {
  mock.method(mongoose.connection, 'transaction', async write => write({}));
  mock.method(Delivery, 'findById', () => ({ select() { return this; }, session() { return this; }, lean: async () => record }));
  let fence;
  mock.method(Delivery, 'findOneAndUpdate', async filter => { fence = filter; return null; });
  const res = reply();
  await route('/:id/collect')({ user: driver, params: { id: record._id }, body: { ...input, occurredAt: undefined }, app: { get: () => null } }, res);
  assert.equal(res.code, 409);
  assert.equal(res.body.success, false);
  assert.equal(fence.driver, record.driver); assert.equal(fence.updatedAt, record.updatedAt);
  assert.equal(fence['collectionArchive.archivedAt'], null);
});
test('generic status cannot bypass collection outcomes and legacy meal route still requires collection proof', async () => {
  mock.method(mongoose.connection, 'transaction', async write => write({}));
  mock.method(Delivery, 'findById', () => ({ select() { return this; }, session() { return this; }, lean: async () => record, then(resolve) { resolve(record); } }));
  for (const path of ['/:id/status', '/:id/complete']) {
    const res = reply();
    await route(path)({ user: driver, params: { id: record._id }, body: { status: 'completed' }, get: () => undefined, app: { get: () => null } }, res);
    assert.equal(res.code, path === '/:id/complete' ? 400 : 409, path);
  }
});
test('whole-record staff edits cannot erase collection identity, schedule or result safeguards', async () => {
  mock.method(mongoose.connection, 'transaction', async write => write({}));
  mock.method(Delivery, 'findById', () => ({ session: async () => record }));
  const edit = router.stack.find(layer => layer.route?.path === '/:id' && layer.route.methods.put).route.stack.at(-1).handle;
  for (const body of [{ type: null }, { customerId: 'other' }, { status: 'delivered' }, { scheduledTime: null }]) {
    const res = reply();
    await edit({ user: { ...driver, role: 'admin' }, params: { id: record._id }, body, get: () => undefined, app: { get: () => null } }, res);
    assert.ok([400, 409].includes(res.code), JSON.stringify(body));
  }
});
test('unassignment preserves archived collection drivers and fences a concurrent completion', async () => {
  mock.method(User, 'findById', () => ({ select: async () => null }));
  let saves = 0;
  const doc = { ...record, timeline: [], driver: driver._id, save: async function () { saves++; assert.equal(this.$where.updatedAt, record.updatedAt); assert.equal(this.$where.driver, driver._id); assert.equal(this.$where.status, 'assigned'); return this; }, $session() {}, populate: async function () { return this; } };
  mock.method(mongoose.connection, 'transaction', async write => write({}));
  mock.method(Delivery, 'find', () => ({ session: async () => [doc] }));
  const unassign = router.stack.find(layer => layer.route?.path === '/unassign-driver').route.stack.at(-1).handle;
  const req = { user: { ...driver, role: 'dispatcher' }, body: { deliveryIds: [record._id] }, get: () => undefined, app: { get: () => ({ emit() {} }) } };
  const res = reply(); await unassign(req, res); assert.equal(res.code, 200); assert.equal(saves, 1);
  doc.driver = driver._id; doc.status = 'cancelled'; doc.collectionArchive = { archivedAt: now };
  const archived = reply(); await unassign(req, archived); assert.equal(saves, 1); assert.equal(doc.driver, driver._id);
});


test('collection edit guard rejects evidence operators before stored-change writers can mutate a result', () => {
  const actor = { ...driver, role: 'admin' };
  for (const fields of [{ collectionDetails: {} }, { 'collectionDetails.noBagsAvailable': false }, { $unset: { type: 1 } }]) assert.throws(() => guardCollectionEdit(record, fields, actor), /Use Collection/);
});
test('collection pickup cannot issue an outgoing packed meal bag through the legacy start action', async () => {
  mock.method(Delivery, 'findById', async () => record);
  const res = reply();
  await route('/:id/start')({ user: driver, params: { id: record._id }, body: { bagQRCode: 'BAG-A0001' } }, res);
  assert.equal(res.code, 409);
  assert.match(res.body.message, /collection pickup/);
});
test('a collection created from Deliveries on a non-usual day must give a reason, which is kept with who booked it', async () => {
  const create = router.stack.find(layer => layer.route?.path === '/' && layer.route.methods.post).route.stack.at(-1).handle;
  const staff = { _id: '6909cbb018d53863aab84721', role: 'dispatcher', profile: { firstName: 'Dana', lastName: 'K' } };
  const body = { customerId: 'C001', customerName: 'Sara', type: 'Collection', taskType: 'Bag Collection', scheduledTime: '2026-12-06T10:00:00+04:00', address: 'Al Quoz', gpsLocation: { lat: 25, lng: 55 } };
  const refused = reply();
  await create({ user: staff, body: { ...body }, get: () => undefined, app: { get: () => null } }, refused);
  assert.equal(refused.code, 400);
  assert.match(refused.body.message, /reason/);
  let saved;
  mock.method(Delivery.prototype, 'save', async function () { saved = this; return this; });
  mock.method(Delivery.prototype, 'populate', async function () { return this; });
  mock.method(Delivery, 'find', () => ({ sort: async () => [], then: resolve => resolve([]) }));
  const res = reply();
  await create({ user: staff, body: { ...body, offScheduleReason: 'Emergency pickup' }, get: () => undefined, app: { get: () => null } }, res);
  assert.equal(saved?.collectionRequest?.offScheduleReason, 'Emergency pickup', JSON.stringify(res.body));
  assert.equal(String(saved.collectionRequest.recordedBy), staff._id);
  assert.equal(saved.timeline[0].status, 'collection_extra_day_booked');
  assert.match(saved.timeline[0].notes, /Dana K in Deliveries: Emergency pickup/);
});
