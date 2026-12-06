import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionCancel, collectionReopen } from './collectionCancel.js';

const actor = { _id: 'staff', role: 'dispatcher', email: 'osman@example.test', profile: { firstName: 'Osman', lastName: 'Ali' } };
const record = { type: 'Collection', status: 'assigned', driver: 'driver', scheduledTime: new Date('2026-12-07T20:00:00Z'), updatedAt: new Date('2026-12-06T08:00:00Z') };
const input = { reason: '  Customer asked to cancel ', expectedUpdatedAt: record.updatedAt.toISOString() };
const now = new Date('2026-12-06T10:00:00Z');

test('cancelling an open pickup records the reason, the previous status and an audited history entry', () => {
  const update = collectionCancel(record, input, actor, now);
  assert.equal(update.$set.status, 'cancelled');
  assert.deepEqual(update.$set['collectionRequest.cancellation'], { reason: 'Customer asked to cancel', previousStatus: 'assigned', actor: 'staff', actorName: 'Osman Ali', at: now });
  assert.equal(update.$push.timeline.status, 'collection_cancelled');
  assert.deepEqual(update.$push.timeline.oldValues, { status: 'assigned' });
  assert.match(update.$push.timeline.notes, /Osman Ali: Customer asked to cancel/);
  assert.equal(update.$set.driver, undefined);
  assert.equal(update.$set.scheduledTime, undefined);
});

test('cancel refuses a missing reason, a stale revision, other roles and pickups that already happened', () => {
  assert.throws(() => collectionCancel(record, { ...input, reason: ' ' }, actor, now), /reason/);
  assert.throws(() => collectionCancel(record, { ...input, reason: 'x'.repeat(501) }, actor, now), /reason/);
  assert.throws(() => collectionCancel(record, { ...input, expectedUpdatedAt: '2026-12-05T00:00:00Z' }, actor, now), /changed/);
  assert.throws(() => collectionCancel(record, input, { ...actor, role: 'driver' }, now), /access/);
  assert.throws(() => collectionCancel({ ...record, status: 'collected' }, input, actor, now), /not happened/);
  assert.throws(() => collectionCancel({ ...record, status: 'picked_up' }, input, actor, now), /picked up/);
  assert.throws(() => collectionCancel({ ...record, collectionDetails: { noBagsAvailable: true } }, input, actor, now), /not happened/);
  assert.throws(() => collectionCancel({ ...record, collectionArchive: { archivedAt: now } }, input, actor, now), /archived/);
});

test('restoring puts back the status it had before the cancel and keeps the reason in history', () => {
  const cancelled = { ...record, status: 'cancelled', collectionRequest: { cancellation: { reason: 'Booked twice', previousStatus: 'pending' } } };
  const update = collectionReopen(cancelled, input, actor, now);
  assert.equal(update.$set.status, 'pending');
  assert.deepEqual(update.$unset, { 'collectionRequest.cancellation': '' });
  assert.equal(update.$push.timeline.status, 'collection_reopened');
  assert.equal(update.$push.timeline.oldValues.cancelReason, 'Booked twice');
});

test('restore refuses pickups that were not cancelled here, or that changed since', () => {
  assert.throws(() => collectionReopen(record, input, actor, now), /cancelled from this page/);
  assert.throws(() => collectionReopen({ ...record, status: 'cancelled' }, input, actor, now), /cancelled from this page/);
  const cancelled = { ...record, status: 'cancelled', collectionRequest: { cancellation: { reason: 'x', previousStatus: 'assigned' } } };
  assert.throws(() => collectionReopen(cancelled, { expectedUpdatedAt: '2026-12-01T00:00:00Z' }, actor, now), /changed/);
});
