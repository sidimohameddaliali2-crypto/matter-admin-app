import test, { beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import Delivery from '../models/Delivery.js';
import User from '../models/User.js';
import mongoose from 'mongoose';
import { applyRoutePlan, collectionRouteAssignmentOperation, optimizationSoftDeadline } from './routeOptimizationService.js';

const actor = { _id: '6909cbb018d53863aab84721', role: 'admin', email: 'admin@example.com' };
const driver = { _id: '6909cbb018d53863aab84720', role: 'driver', isActive: true, profile: { firstName: 'Driver' } };
const now = new Date('2026-12-04T04:00:00Z');
const collection = { _id: '6b1144cfb3bf63fbea73bc8f', type: 'Collection', status: 'pending', scheduledTime: new Date('2026-12-03T20:00:00Z'), updatedAt: new Date('2026-12-03T10:00:00.123Z'), driver: null };
const stop = { deliveryId: collection._id, routeOrder: 2, expectedUpdatedAt: collection.updatedAt.toISOString() };
const previousCapture = process.env.MATTER_REPORTING_CAPTURE_ENABLED;
beforeEach(() => { mock.method(mongoose.connection, 'transaction', async write => write({ fixture: true })); });
afterEach(() => { mock.restoreAll(); if (previousCapture === undefined) delete process.env.MATTER_REPORTING_CAPTURE_ENABLED; else process.env.MATTER_REPORTING_CAPTURE_ENABLED = previousCapture; });
const query = rows => ({ select() { return this; }, sort() { return this; }, session() { return this; }, lean: async () => rows });

test('date-only Collection stops have no deadline while meal windows retain Dubai deadlines', () => {
  assert.equal(optimizationSoftDeadline(collection), null);
  assert.equal(optimizationSoftDeadline({ ...collection, type: 'Delivery', scheduledTime: '2026-12-04T03:00:00Z' }), 7 * 3600);
  assert.equal(optimizationSoftDeadline({ type: 'Delivery' }), null);
});
test('collection route assignment validates permission, current date, active driver and preview revision', () => {
  for (const status of ['completed', 'collected', 'delivered', 'cancelled']) assert.throws(() => collectionRouteAssignmentOperation({ ...collection, status }, stop, driver, actor, now), /closed/);
  assert.throws(() => collectionRouteAssignmentOperation({ ...collection, collectionArchive: { archivedAt: now } }, stop, driver, actor, now), /archived/);
  assert.throws(() => collectionRouteAssignmentOperation(collection, stop, driver, { ...actor, permissionsConfigured: true, permissions: { deliveries: false } }, now), error => error.statusCode === 403);
  assert.throws(() => collectionRouteAssignmentOperation(collection, stop, { ...driver, isActive: false }, actor, now), /active/);
  assert.throws(() => collectionRouteAssignmentOperation(collection, { ...stop, expectedUpdatedAt: '2026-12-03T09:00:00Z' }, driver, actor, now), /previewed/);
  assert.throws(() => collectionRouteAssignmentOperation({ ...collection, scheduledTime: '2026-12-02T20:00:00Z' }, stop, driver, actor, now), /Reschedule/);
  const operation = collectionRouteAssignmentOperation(collection, stop, driver, actor, now).updateOne;
  assert.equal(operation.filter.updatedAt, collection.updatedAt);
  assert.equal(operation.filter.status, collection.status);
  assert.equal(operation.filter.type, 'Collection');
  assert.equal(operation.filter['collectionArchive.archivedAt'], null);
  assert.equal(operation.update.$set.status, 'assigned');
  assert.equal(operation.update.$set.scheduledTime, undefined);
  assert.equal(operation.update.$set.collectionDetails, undefined);
  assert.equal(operation.update.$push, undefined); // Structured history is added by the receipt-backed writer.
});
test('competing completion fails Collection CAS and never confirms route assignment', async () => {
  process.env.MATTER_REPORTING_CAPTURE_ENABLED = '0';
  const future = { ...collection, scheduledTime: new Date(Date.now() + 86400000) };
  mock.method(Delivery, 'find', () => query([future]));
  mock.method(User, 'find', () => query([driver]));
  let operations;
  mock.method(Delivery, 'bulkWrite', async input => { operations = input; return { matchedCount: 0, modifiedCount: 0 }; });
  await assert.rejects(applyRoutePlan([{ driverId: driver._id, stops: [stop] }], [], [], { actor }), error => error.statusCode === 409);
  assert.equal(operations[0].updateOne.filter.updatedAt, future.updatedAt);
  assert.equal(operations[0].updateOne.filter.status, 'pending');
});
test('mixed plans fence only Collections, retain meal assignments and preserve dates', async () => {
  process.env.MATTER_REPORTING_CAPTURE_ENABLED = '0';
  const future = { ...collection, scheduledTime: new Date(Date.now() + 86400000) };
  mock.method(Delivery, 'find', () => query([future, { _id: '6b1144cfb3bf63fbea73bc90', type: 'Delivery', driver: null }]));
  mock.method(User, 'find', () => query([driver]));
  mock.method(User, 'findById', () => ({ select: async () => null }));
  let operations;
  mock.method(Delivery, 'bulkWrite', async input => { operations = input; return { matchedCount: 2, modifiedCount: 2 }; });
  const result = await applyRoutePlan([{ driverId: driver._id, stops: [stop, { deliveryId: '6b1144cfb3bf63fbea73bc90', routeOrder: 1 }] }], [], [], { actor });
  assert.equal(result.modifiedCount, 2);
  assert.equal(operations[0].updateOne.filter.type, 'Collection');
  assert.equal(operations[1].updateOne.filter.type, undefined);
  assert.equal(operations[0].updateOne.update.$push.timeline.actor.id, actor._id);
  assert.equal(operations[0].updateOne.update.$push.timeline.newValues.driver.name, 'Driver');
  assert.match(operations[0].updateOne.update.$push.timeline.operationId, /^optimizer:/);
  assert.equal(operations[1].updateOne.update.$set.status, undefined);
  assert.equal(operations[0].updateOne.update.$set.scheduledTime, undefined);
});
test('a missing previewed Collection or Collection outside route stops is rejected before writes', async () => {
  process.env.MATTER_REPORTING_CAPTURE_ENABLED = '0';
  const find = mock.method(Delivery, 'find', () => query([]));
  const write = mock.method(Delivery, 'bulkWrite', () => { throw new Error('Must not write'); });
  await assert.rejects(applyRoutePlan([{ driverId: driver._id, stops: [stop] }], [], [], { actor }), error => error.statusCode === 409);
  find.mock.restore(); mock.method(Delivery, 'find', () => query([collection, { _id: '6b1144cfb3bf63fbea73bc90', type: 'Delivery', driver: null }]));
  mock.method(User, 'find', () => query([driver]));
  await assert.rejects(applyRoutePlan([{ driverId: driver._id, stops: [{ deliveryId: '6b1144cfb3bf63fbea73bc90', routeOrder: 0 }] }], [{ deliveryIds: [collection._id] }], [], { actor }), /exactly once/);
  assert.equal(write.mock.callCount(), 0);
});

test('keyed Collection route retries retain the live assignment receipt and do not duplicate history', async () => {
  process.env.MATTER_REPORTING_CAPTURE_ENABLED = '0';
  const future = { ...collection, scheduledTime: new Date(Date.now() + 86400000) };
  const receipts = new Map();
  mock.method(Delivery.db, 'collection', name => {
    assert.equal(name, 'deliveryassignmentoperations');
    return { findOne: async ({ _id }) => receipts.get(_id), insertOne: async receipt => { receipts.set(receipt._id, receipt); } };
  });
  const read = mock.method(Delivery, 'find', () => query([future]));
  mock.method(User, 'find', () => query([driver]));
  mock.method(User, 'findById', () => ({ select: async () => null }));
  const write = mock.method(Delivery, 'bulkWrite', async () => ({ matchedCount: 1, modifiedCount: 1 }));
  const routes = [{ driverId: driver._id, stops: [stop] }];
  const first = await applyRoutePlan(routes, [], [], { actor, key: 'same-collection-route-save' });
  const repeated = await applyRoutePlan(routes, [], [], { actor, key: 'same-collection-route-save' });
  assert.equal(first.modifiedCount, 1); assert.equal(repeated.replayed, true);
  assert.equal(write.mock.callCount(), 1); assert.equal(read.mock.callCount(), 1);
  assert.equal(receipts.size, 1);
});
