import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Delivery from '../models/Delivery.js';
import { failedStopHistoryNote, failedStopReport } from './failedStopReport.js';

const at = new Date('2026-12-05T02:30:00.000Z');
const driverId = new mongoose.Types.ObjectId();

test('driver app failed-stop payload becomes a labelled report', () => {
  const report = failedStopReport({ failReason: 'kitchen', note: '  Kitchen said order was never made  ', timestamp: at.toISOString() }, { _id: driverId }, at);
  assert.deepEqual(report, { reason: 'kitchen', reasonLabel: 'No meal in the kitchen', note: 'Kitchen said order was never made', reportedAt: at, reportedBy: driverId });
  assert.equal(failedStopHistoryNote(report), 'Failed stop: No meal in the kitchen. Driver note: Kitchen said order was never made');
});

test('reason without a note and unknown reasons are kept', () => {
  assert.equal(failedStopHistoryNote(failedStopReport({ failReason: 'location', note: '' }, null, at)), 'Failed stop: Wrong location');
  const report = failedStopReport({ failReason: 'flat-tyre', note: 'x'.repeat(1500) }, null, at);
  assert.equal(report.reason, 'other');
  assert.equal(report.note.length, 1000);
  assert.equal(report.reportedBy, undefined);
});

test('proof without failure details produces no report', () => {
  assert.equal(failedStopReport(undefined), null);
  assert.equal(failedStopReport({ photoUrl: 'https://example.invalid/p.jpg' }), null);
  assert.equal(failedStopReport({ failReason: '   ', note: '  ' }), null);
  assert.equal(failedStopHistoryNote(null), undefined);
});

test('delivery schema keeps the failed-stop report', () => {
  const delivery = new Delivery({ status: 'cancelled' });
  delivery.failedStop = failedStopReport({ failReason: 'location', note: 'Building demolished' }, { _id: driverId }, at);
  const saved = delivery.toObject().failedStop;
  assert.equal(saved.reason, 'location');
  assert.equal(saved.reasonLabel, 'Wrong location');
  assert.equal(saved.note, 'Building demolished');
  assert.equal(String(saved.reportedBy), String(driverId));
  assert.equal(delivery.validateSync()?.errors?.['failedStop.reason'], undefined);
});

test('a failed-stop reason left on proof alone is not stored by the schema', () => {
  const delivery = new Delivery({ status: 'cancelled', proof: { failReason: 'kitchen', note: 'lost' } });
  assert.equal(delivery.toObject().proof?.failReason, undefined);
});
