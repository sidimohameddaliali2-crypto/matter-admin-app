import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionUndo, undoWindowMs } from './collectionUndo.js';

const actor = { _id: 'staff', role: 'dispatcher', email: 'osman@example.test', profile: { firstName: 'Osman', lastName: 'Ali' } };
const changedAt = new Date('2026-12-06T10:00:00Z');
const now = new Date(changedAt.getTime() + 5000);
const updatedAt = new Date('2026-12-06T10:00:00.120Z');
const input = { expectedUpdatedAt: updatedAt.toISOString() };
const pickup = (event, extra = {}) => ({ type: 'Collection', status: 'assigned', driver: 'driverB', scheduledTime: new Date('2026-12-08T20:00:00Z'), updatedAt,
  timeline: [{ status: 'created' }, { timestamp: changedAt, actor: { id: 'staff', name: 'Osman Ali' }, ...event }], ...extra });

test('undoing a day change puts back the exact earlier day, even one in the past, and its off-schedule reason', () => {
  const record = pickup({ status: 'collection_rescheduled', oldValues: { scheduledTime: new Date('2026-12-01T20:00:00Z'), offScheduleReason: 'Customer away' }, newValues: {} });
  const update = collectionUndo(record, input, actor, now);
  assert.deepEqual(update.$set, { scheduledTime: new Date('2026-12-01T20:00:00Z'), 'collectionRequest.offScheduleReason': 'Customer away' });
  assert.equal(update.$unset, undefined);
  assert.equal(update.$push.timeline.status, 'collection_change_undone');
  assert.deepEqual(update.$push.timeline.newValues, { scheduledTime: new Date('2026-12-01T20:00:00Z'), offScheduleReason: 'Customer away' });
  assert.deepEqual(update.$push.timeline.oldValues, { scheduledTime: record.scheduledTime, changedAt });
  assert.equal(update.$push.timeline.notes, 'Undid the day change by Osman Ali');
  assert.equal(Object.hasOwn(update, 'previousDriver'), false);
});

test('undoing a day change onto a usual day clears the off-schedule reason', () => {
  const update = collectionUndo(pickup({ status: 'collection_rescheduled', oldValues: { scheduledTime: new Date('2026-12-01T20:00:00Z') } }), input, actor, now);
  assert.deepEqual(update.$unset, { 'collectionRequest.offScheduleReason': '' });
});

test('undoing a cancel restores the earlier status and clears the cancellation', () => {
  const update = collectionUndo(pickup({ status: 'collection_cancelled', oldValues: { status: 'assigned' } }, { status: 'cancelled' }), input, actor, now);
  assert.deepEqual(update.$set, { status: 'assigned' });
  assert.deepEqual(update.$unset, { 'collectionRequest.cancellation': '' });
  assert.deepEqual(update.$push.timeline.newValues, { status: 'assigned' });
});

test('undoing a driver change gives the pickup back to the first driver', () => {
  const update = collectionUndo(pickup({ status: 'driver_reassigned', oldValues: { driver: { id: 'driverA', name: 'Ali' } }, newValues: { driver: { id: 'driverB', name: 'Sam' } } }), input, actor, now);
  assert.deepEqual(update.$set, { driver: 'driverA' });
  assert.deepEqual(update.$push.timeline.newValues, { driver: { id: 'driverA', name: 'Ali' } });
  assert.deepEqual(update.$push.timeline.oldValues, { driver: { id: 'driverB', name: 'Sam' }, changedAt });
});

test('undoing a first assignment leaves the pickup needing a driver again', () => {
  const update = collectionUndo(pickup({ status: 'driver_assigned', oldValues: { driver: null }, newValues: { driver: { id: 'driverB' } } }), input, actor, now);
  assert.deepEqual(update.$set, { driver: null, status: 'pending' });
});

test('undo refuses when the pickup changed since, another person made the change, time ran out or nothing can be undone', () => {
  const record = pickup({ status: 'driver_reassigned', oldValues: { driver: { id: 'driverA' } } });
  assert.throws(() => collectionUndo(record, { expectedUpdatedAt: '2026-12-06T10:00:01Z' }, actor, now), /changed again/);
  assert.throws(() => collectionUndo(record, {}, actor, now), /changed again/);
  assert.throws(() => collectionUndo(record, input, { ...actor, _id: 'someone-else' }, now), /Only the person/);
  assert.throws(() => collectionUndo(record, input, actor, new Date(changedAt.getTime() + undoWindowMs + 1)), /time to undo/);
  assert.throws(() => collectionUndo(record, input, { ...actor, role: 'driver' }, now), /access/);
  assert.throws(() => collectionUndo({ ...record, collectionArchive: { archivedAt: now } }, input, actor, now), /archived/);
  assert.throws(() => collectionUndo(pickup({ status: 'collected' }), input, actor, now), /no recent change/);
  assert.throws(() => collectionUndo(pickup({ status: 'collection_cancelled', oldValues: { status: 'assigned' } }), input, actor, now), /no longer cancelled/);
});
