import test from 'node:test';
import assert from 'node:assert/strict';
import { historicalCollectionUpdate } from './collectionHistoricalReport.js';
const now = new Date('2026-11-30T05:00:00Z');
const actor = { _id: 'admin', role: 'admin', profile: { firstName: 'Admin' } }, driver = { _id: 'driver', role: 'driver', isActive: true, profile: { firstName: 'Aqib' } };
const record = { type: 'Collection', customerId: 'C001', status: 'pending', scheduledTime: new Date('2026-11-28T20:00:00Z'), updatedAt: now, collectionRequest: { refundRequestedAfterCollection: false } };
const input = { businessDate: '2026-11-28', time: '06:27', outcome: 'collected', sourceUrl: 'https://docs.google.com/spreadsheets/d/fixture/edit#gid=0', reason: 'Source sheet row 3', eventId: 'history-fixture-001', photoUrl: 'https://fixture.invalid/photo.jpg', expectedUpdatedAt: now.toISOString() };
test('historical collection retains Dubai event time separately from admin entry time and preserves refund/scan facts', () => {
  const update = historicalCollectionUpdate(record, input, driver, actor, now);
  assert.equal(update.$set['collectionDetails.collectedAt'].toISOString(), '2026-11-28T02:27:00.000Z');
  assert.equal(update.$set.scheduledTime.toISOString(), '2026-11-27T20:00:00.000Z');
  assert.equal(update.$set['collectionDetails.manualReport'].recordedAt, now);
  assert.equal(update.$set['collectionDetails.manualReport'].previousScheduledTime, record.scheduledTime);
  assert.equal(update.$set['collectionRequest.refundRequestedAfterCollection'], undefined); assert.equal(update.$set['collectionDetails.bagIds'], undefined);
  assert.equal(update.$set.status, 'collected'); assert.equal(update.$set.driver, driver._id);
});
test('no-bag attempts do not invent a collection timestamp, trigger a refund or require a fabricated photo', () => {
  const update = historicalCollectionUpdate(record, { ...input, outcome: 'no_bag', time: '', photoUrl: null, photoMissingReason: 'No photo provided in source sheet' }, driver, actor, now);
  assert.equal(update.$set.status, 'completed'); assert.equal(update.$set['collectionDetails.noBagsAvailable'], true); assert.equal(update.$set['collectionDetails.collectedAt'], null);
  assert.equal(update.$set.completedAt, null); assert.equal(update.$set['collectionDetails.manualReport'].timePrecision, 'date_only');
});
test('admin-only validation rejects future clocks, missing evidence, stale records and closed/refunded records', () => {
  assert.throws(() => historicalCollectionUpdate(record, input, driver, { ...actor, role: 'driver' }, now), /Admin/);
  assert.throws(() => historicalCollectionUpdate(record, { ...input, businessDate: '2026-12-01' }, driver, actor, now), /earlier/);
  assert.throws(() => historicalCollectionUpdate(record, { ...input, time: '' }, driver, actor, now), /time is required/);
  assert.throws(() => historicalCollectionUpdate(record, { ...input, photoUrl: null }, driver, actor, now), /photo/);
  assert.throws(() => historicalCollectionUpdate(record, { ...input, expectedUpdatedAt: '2026-11-29' }, driver, actor, now), /changed/);
  assert.throws(() => historicalCollectionUpdate({ ...record, status: 'collected' }, input, driver, actor, now), /closed/);
  assert.throws(() => historicalCollectionUpdate({ ...record, collectionRefund: { status: 'refunded' } }, input, driver, actor, now), /refunded/);
});
