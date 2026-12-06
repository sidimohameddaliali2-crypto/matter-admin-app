import assert from 'node:assert/strict';
import test from 'node:test';
import { projectPickup, summarizePickups, cohortQuery, expectedQuantity, pickupViewFilter } from './collectionPickup.js';
const date = '2026-12-04';
const row = (status, driver = 'driver-a', details = {}) => ({
  status, driver, scheduledTime: '2026-12-03T20:00:00Z', collectionDetails: details,
  collectionRequest: { cohortTracked: true, assignedServiceDates: driver ? [date] : [] },
});

test('the complete Dubai service-date cohort counts each assignment once including a previous-day assignment', async () => {
  const rows = [...Array.from({ length: 8 }, () => row('collected')),
    ...Array.from({ length: 3 }, () => row('assigned')), row('completed', 'driver-a', { noBagsAvailable: true }),
    ...Array.from({ length: 3 }, () => row('pending', null))];
  rows[2].driver = 'driver-b';
  const counts = await summarizePickups(rows, date);
  assert.deepEqual([counts.completed, counts.assigned, counts.needDriver, counts.inProgress, counts.noBags, counts.coverage], [8, 12, 3, 3, 1, 'complete']);
  const moved = { ...row('assigned'), scheduledTime: '2026-12-04T20:00:00Z' };
  const history = await summarizePickups([moved, row('cancelled'), { ...row('delivered'), collectionRequest: {} }], date);
  assert.equal(history.moved, 1);
  assert.equal(history.cancelled, 1);
  assert.equal(history.completed, 0);
  assert.equal(history.coverage, 'limited');
  assert.throws(() => cohortQuery('2026-02-31'));
});

test('driver counts, accepted labels, no bag and unknown quantities retain separate meanings', () => {
  const partial = row('collected', 'driver-a', { partialReturn: true, reportedQuantity: 2, validatedLabelCount: 1 });
  partial.proof = { returnedBags: ['X', 'X'] };
  assert.equal(projectPickup(partial).reportedQuantity, 2);
  assert.equal(projectPickup(partial).validatedLabelCount, 1);
  assert.equal(projectPickup(partial).outcome, 'partial');
  const held = row('assigned', 'driver-a', { syncReview: { eventId: 'saved-review', reportedQuantity: 3 } });
  assert.equal(projectPickup(held).outcome, 'review');
  assert.equal(projectPickup(held).reportedQuantity, 3);
  const old = projectPickup(row('collected'));
  assert.equal(old.reportedQuantity, null);
  assert.equal(old.validatedLabelCount, null);
  assert.equal(old.expectedQuantity, null);
  assert.equal(old.reconciliation, 'not_verified');
  assert.equal(projectPickup(row('completed', 'driver-a', { noBagsAvailable: true })).reportedQuantity, 0);
  assert.equal(expectedQuantity(null), null);
  assert.equal(expectedQuantity(0), 0);
  assert.throws(() => expectedQuantity(false));
});

test('evidence counts use explicit QR acquisition and distinct labels across saved and held proof', () => {
  const held = row('assigned','driver-a',{syncReview:{eventId:'held',bagAcquisitions:[
    {bagId:'sample-1',method:'qr'}, {bagId:'sample-3',method:'qr'},
  ]}});
  held.proof = {bagAcquisitions:[{bagId:'SAMPLE-1',method:'qr'}, {bagId:'sample-2',method:'manual'}],
    images:['/uploads/sample-test.jpg']};
  const pickup=projectPickup(held);
  assert.equal(pickup.qrCount,2);
  assert.equal(pickup.photoUrl,'/uploads/sample-test.jpg');
  const manual=projectPickup({...row('collected'),proof:{returnedBags:['old-label'],photoUrl:'javascript:alert(1)'}});
  assert.equal(manual.qrCount,0);
  assert.equal(manual.photoUrl,null);
});

test('the not-collected view matches open pickups with or without a driver and nothing else', () => {
  const filter = pickupViewFilter('not_collected');
  assert.deepEqual(filter.$expr.$in[1], ['to_assign', 'in_progress']);
  assert.equal(pickupViewFilter('to_assign').$expr.$in[1].length, 1);
  assert.equal(pickupViewFilter('missing'), null);
});
