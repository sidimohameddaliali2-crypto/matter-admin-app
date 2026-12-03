import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionAssignmentDateError } from './collectionAssignmentDate.js';
test('collection assignment never hides an overdue stop or silently changes its date', () => {
  const now = new Date('2026-12-03T20:00:00Z'); // start of4Dec Dubai
  const overdue = { type: 'Collection', scheduledTime: '2026-12-02T20:00:00Z' };
  assert.match(collectionAssignmentDateError(overdue, now), /Reschedule in Collection first/);
  assert.equal(overdue.scheduledTime, '2026-12-02T20:00:00Z');
  assert.equal(collectionAssignmentDateError({ ...overdue, scheduledTime: '2026-12-03T20:00:00Z' }, now), null);
  assert.equal(collectionAssignmentDateError({ ...overdue, scheduledTime: '2026-12-04T20:00:00Z' }, now), null);
  assert.equal(collectionAssignmentDateError({ ...overdue, type: 'Delivery' }, now), null);
  assert.match(collectionAssignmentDateError({ ...overdue, scheduledTime: 'invalid' }, now), /invalid date/);
});
