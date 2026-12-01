import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import Delivery from '../models/Delivery.js';
import DeliveryChange from '../models/DeliveryChange.js';
import {
  assembleDeliveryEvents, deliveryFieldChanges, deliveryOperationId, editableDeliveryFields, readDeliveryHistory,
} from './deliveryHistory.js';

const id = () => new mongoose.Types.ObjectId();
const at = new Date('2026-12-01T00:28:40.000Z');
const through = new Date(+at + 1000).toISOString();

test('generic fields preserve legitimate editors but exclude evidence and update operators', () => {
  const body = {
    customerPhone: '+971 50 000 0000', gpsLocation: null, addressDetails: { city: 'Dubai' },
    type: 'Delivery', timeline: [], trackerVisit: {}, proof: {}, reportingVersion: 12,
    $rename: { notes: 'timeline' }, 'proof.receivedAt': at,
  };
  assert.deepEqual(editableDeliveryFields(body), {
    customerPhone: '+971 50 000 0000', gpsLocation: null, addressDetails: { city: 'Dubai' }, type: 'Delivery',
  });
});

test('ObjectId and populated driver are one assignee, including old edit receipts', () => {
  const driver = id();
  const representation = { _id: driver, profile: { firstName: 'Fixture Driver' } };
  assert.deepEqual(deliveryFieldChanges({ driver }, { driver: representation }), { oldValues: {}, newValues: {} });
  const receipt = { _id: id(), appliedAt: at, changes: { driver: { oldValue: driver, newValue: representation } } };
  assert.deepEqual(assembleDeliveryEvents([], [receipt], through), []);
});

test('only explicit source linkage merges events, including assignments recorded in the same minute', () => {
  const driver = id();
  const changeId = id();
  const timeline = [
    { _id: id(), status: 'driver_assigned', timestamp: at, notes: 'Assigned to Fixture Driver' },
    { _id: id(), status: 'driver_assigned', timestamp: at, notes: 'Assigned to Fixture Driver' },
    { _id: id(), changeId, status: 'driver_reassigned', timestamp: at, oldValues: { driver: null },
      newValues: { driver: { id: String(driver), name: 'Fixture Driver' } } },
    { _id: id(), status: 'delivered', timestamp: at, notes: 'Status updated to delivered' },
  ];
  const changes = [
    { _id: changeId, appliedAt: at, changes: { address: { oldValue: 'A', newValue: 'B' } } },
    { _id: id(), appliedAt: at, changes: { notes: 'Access code changed' } },
  ];
  const found = assembleDeliveryEvents(timeline, changes, through);
  assert.equal(found.length, 5);
  assert.equal(found.filter(event => event.kind === 'driver_assigned').length, 2);
  assert.equal(new Set(found.map(event => event.id)).size, 5);
  assert.equal(found.find(event => event.kind === 'driver_reassigned').newValues.address, 'B');
  assert.equal(found.find(event => event.kind === 'driver_reassigned').source.linkedChangeId, String(changeId));
  assert.equal(found.find(event => event.kind === 'delivered').occurredAt, null);
  assert.ok(!found.some(event => event.kind === 'picked_up'));
});

test('operation identity is stable by actor and action and rejects malformed client keys', () => {
  const staff = { _id: id() };
  assert.equal(deliveryOperationId(staff, 'assign', 'one'), deliveryOperationId(staff, 'assign', 'one'));
  assert.notEqual(deliveryOperationId(staff, 'assign', 'one'), deliveryOperationId(staff, 'edit', 'one'));
  assert.notEqual(deliveryOperationId(staff, 'assign', 'one'), deliveryOperationId({ _id: id() }, 'assign', 'one'));
  assert.throws(() => deliveryOperationId(staff, 'assign', ' '.repeat(161)), { statusCode: 400 });
});

test('assignment evidence and latest proof stay snapshots outside picked-up and completion history', async t => {
  const deliveryId = id();
  const driver = id();
  const selected = {
    _id: deliveryId, driver, updatedAt: at,
    timeline: [{ _id: id(), status: 'delivered', timestamp: at }],
    proof: { images: ['replacement.jpg'], photoCapturedAt: new Date(+at + 2000) },
    trackerVisit: { status: 'no_tracker', assignmentEvidence: 'dated_unconfirmed' },
  };
  t.mock.method(Delivery, 'findById', () => ({ select() { return this; }, populate() { return this; }, lean: async () => selected }));
  const changes = t.mock.method(DeliveryChange, 'find', () => assert.fail('Driver must not read change receipts'));
  const data = await readDeliveryHistory(String(deliveryId), { _id: driver, role: 'driver' }, {}, new Date(through));
  assert.equal(data.currentEvidence.proof.images[0], 'replacement.jpg');
  assert.equal(data.currentEvidence.trackerVisit.assignmentEvidence, 'dated_unconfirmed');
  assert.deepEqual(data.events.map(event => event.kind), ['delivered']);
  assert.ok(!Object.hasOwn(data.events[0], 'proof'));
  assert.deepEqual(data.coverage, { timeline: 'complete' });
  assert.equal(changes.mock.callCount(), 0);
  await assert.rejects(readDeliveryHistory(String(deliveryId), { _id: id(), role: 'driver' }), { statusCode: 403 });
});

test('successful empty and partial read outcomes differ, with timeline still pageable on a receipt error', async t => {
  const deliveryId = id();
  const selected = { _id: deliveryId, timeline: [] };
  t.mock.method(Delivery, 'findById', () => ({ select() { return this; }, populate() { return this; }, lean: async () => selected }));
  let unavailable = false;
  t.mock.method(DeliveryChange, 'find', () => ({
    select() { return this; },
    populate() { return this; },
    lean: async () => { if (unavailable) throw new Error('Fixture query failed'); return []; },
  }));
  const admin = { role: 'admin' };
  const empty = await readDeliveryHistory(String(deliveryId), admin, {}, new Date(through));
  assert.equal(empty.pageInfo.total, 0);
  assert.equal(empty.coverage.deliveryChanges, 'complete');

  unavailable = true;
  const incomplete = await readDeliveryHistory(String(deliveryId), admin, {}, new Date(through));
  assert.equal(incomplete.pageInfo.total, null);
  assert.equal(incomplete.coverage.deliveryChanges, 'error');
  selected.timeline = Array.from({ length: 3 }, () => ({ _id: id(), status: 'assigned', timestamp: at }));
  const first = await readDeliveryHistory(String(deliveryId), admin, { limit: '1' }, new Date(through));
  const second = await readDeliveryHistory(String(deliveryId), admin, { cursor: first.pageInfo.nextCursor, limit: '2' });
  assert.equal(second.events.length, 2);
  assert.ok(!second.events.some(event => event.id === first.events[0].id));
  assert.equal(second.pageInfo.total, null);
});
