import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionReschedule } from './collectionReschedule.js';
import { runMoveUncollectedCollectionsOnce, startMoveUncollectedCollectionsJob } from '../jobs/moveUncollectedCollections.js';
const actor = { _id: 'staff', role: 'dispatcher', email: 'dispatcher@example.com' };
const record = { type: 'Collection', status: 'assigned', driver: 'driver', scheduledTime: new Date('2026-12-03T20:00:00Z'), updatedAt: new Date('2026-12-03T08:00:00Z') };
const input = { collectionDate: '2026-12-05', reason: 'Customer requested Saturday', expectedUpdatedAt: record.updatedAt.toISOString() };
const now = new Date('2026-12-03T10:00:00Z');
test('midnight startup and compatibility calls never move dates or clear drivers', async () => {
  assert.deepEqual(startMoveUncollectedCollectionsJob(), { enabled: false });
  assert.equal((await runMoveUncollectedCollectionsOnce()).moved, 0);
});
test('staff reschedule explicitly onto an allowed Dubai day with audited before/after dates', () => {
  const result = collectionReschedule(record, input, actor, now);
  assert.equal(result.$set.scheduledTime.toISOString(), '2026-12-04T20:00:00.000Z');
  assert.equal(result.$set.driver, undefined); assert.equal(result.$set.status, undefined);
  assert.match(result.$push.timeline.notes, /2026-12-04 to 2026-12-05/);
  assert.match(result.$push.timeline.notes, /Customer requested/);
});
test('reschedule rejects stale revisions, missing reasons, past/disallowed dates and closed records', () => {
  for (const change of [{ expectedUpdatedAt: '2026-12-02T00:00:00Z' }, { reason: '' }, { collectionDate: '2026-12-02' }, { collectionDate: '2026-12-04' }]) assert.throws(() => collectionReschedule(record, { ...input, ...change }, actor, now));
  assert.throws(() => collectionReschedule({ ...record, status: 'collected' }, input, actor, now), /open/);
  assert.throws(() => collectionReschedule(record, input, { ...actor, role: 'driver' }, now), /access/);
});
test('reschedule onto a non-usual day is allowed because the reschedule reason explains it', () => {
  const result = collectionReschedule(record, { ...input, collectionDate: '2026-12-06', reason: 'Emergency pickup, customer leaving' }, actor, now);
  assert.equal(result.$set.scheduledTime.toISOString(), '2026-12-05T20:00:00.000Z');
  assert.match(result.$push.timeline.notes, /extra pickup day .*Emergency pickup/);
  assert.equal(result.$push.timeline.newValues.offScheduleReason, 'Emergency pickup, customer leaving');
  assert.equal(result.$set['collectionRequest.offScheduleReason'], 'Emergency pickup, customer leaving');
  assert.equal(result.$unset, undefined);
});
test('reschedule back onto a usual day clears the earlier extra-day reason', () => {
  const result = collectionReschedule({ ...record, collectionRequest: { offScheduleReason: 'Earlier emergency' } }, input, actor, now);
  assert.deepEqual(result.$unset, { 'collectionRequest.offScheduleReason': '' });
  assert.equal(result.$set['collectionRequest.offScheduleReason'], undefined);
});
