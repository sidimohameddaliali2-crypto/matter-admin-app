import test from 'node:test';
import assert from 'node:assert/strict';
import { finishedHistoryDateFilter } from './collectionHistoryDates.js';
test('finished collection history filters the actual attempt first and only uses schedule without a clock', () => {
  const range = { $gte: new Date('2026-12-04T20:00:00Z'), $lte: new Date('2026-12-05T19:59:59Z') };
  const branches = finishedHistoryDateFilter(range).$or;
  assert.deepEqual(branches[0], { type: { $ne: 'Collection' }, scheduledTime: range });
  assert.equal(branches[1]['collectionDetails.collectedAt'], range);
  assert.equal(branches[2]['collectionDetails.collectedAt'], null);
  assert.equal(branches[2]['collectionDetails.attemptedAt'], range);
  assert.equal(branches[3].completedAt, range);
  assert.equal(branches[4].completedAt, null);
  assert.equal(branches[4].scheduledTime, range);
});
