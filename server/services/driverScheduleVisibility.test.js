import test from 'node:test';
import assert from 'node:assert/strict';
import Delivery from '../models/Delivery.js';
import { driverScheduleFilter } from './driverScheduleVisibility.js';
import { collectionCompletion } from './collectionCompletion.js';
import router from '../routes/deliveries.js';

test('Dubai midnight advances the meal window while retaining unfinished past collections', () => {
  for (const [clock, start] of [
    ['2026-12-04T19:59:59Z', '2026-12-03T20:00:00.000Z'],
    ['2026-12-04T20:00:00Z', '2026-12-04T20:00:00.000Z'],
    ['2026-12-05T02:00:00Z', '2026-12-04T20:00:00.000Z']
  ]) {
    const filter = driverScheduleFilter(new Date(clock), {});
    const [window, overdue] = filter.$and[1].$or;
    assert.equal(window.scheduledTime.$gte.toISOString(), start);
    assert.equal(overdue.scheduledTime.$lt.toISOString(), start);
    assert.equal(overdue.type, 'Collection');
    assert.deepEqual(overdue.status.$in, ['pending', 'assigned', 'on_route', 'picked_up', 'failed']);
    assert.deepEqual(filter.$and[0].$or[1], { 'collectionArchive.archivedAt': null });
  }
});

test('tomorrow stays visible across its midnight boundary and respects preview settings', () => {
  const range = (now, env = {}) => driverScheduleFilter(new Date(now), env).$and[1].$or[0].scheduledTime;
  assert.equal(range('2026-12-03T19:59:59Z').$lte.toISOString(), '2026-12-04T19:59:59.999Z');
  assert.equal(range('2026-12-03T20:00:00Z').$lte.toISOString(), '2026-12-04T19:59:59.999Z');
  assert.equal(range('2026-12-03T19:59:59Z', { ENABLE_EARLY_NEXT_DAY: '0' }).$lte.toISOString(), '2026-12-03T19:59:59.999Z');
});

test('actual driver model query retains ownership and terminal status constraints', () => {
  let query;
  Delivery.getDriverTodaysDeliveries.call({ find(filter) { query = filter; return { sort: () => filter }; } }, 'assigned-driver');
  assert.equal(query.driver, 'assigned-driver');
  assert.ok(query.$and);
  assert.ok(!query.status.$in.includes('cancelled'));
});

test('assigned collection can record either outcome after midnight without moving its booking date', () => {
  const record = { _id: 'collection-fixture', type: 'Collection', status: 'assigned', driver: 'driver-fixture', scheduledTime: new Date('2026-12-03T20:00:00Z') };
  const now = new Date('2026-12-04T20:01:00Z');
  const actor = { _id: 'driver-fixture', role: 'driver' };
  for (const noBagsAvailable of [false, true]) {
    const result = collectionCompletion(record, {
      eventId: 'midnight-attempt-fixture', occurredAt: now.toISOString(), expectedScheduledTime: record.scheduledTime.toISOString(),
      noBagsAvailable, ...(noBagsAvailable ? {} : { photoUrl: 'https://photos.example.com/proof.jpg' })
    }, actor, now);
    assert.equal(result.update.$set.status, noBagsAvailable ? 'completed' : 'collected');
    assert.equal(result.update.$set.scheduledTime, undefined);
  }
});

test('fallback applies carryover only to the authenticated driver, never the supplied driver ID', async t => {
  let captured;
  t.mock.method(Delivery, 'find', filter => {
    captured = filter;
    return { populate() { return this; }, limit() { return this; }, skip() { return this; }, sort() { return this; }, lean: async () => [] };
  });
  t.mock.method(Delivery, 'countDocuments', async () => 0);
  const handler = router.stack.find(layer => layer.route?.path === '/' && layer.route.methods.get).route.stack.at(-1).handle;
  for (const role of ['driver', 'admin']) {
    const res = { status() { return this; }, json(body) { this.body = body; } };
    await handler({ user: { _id: 'own-driver', role }, query: {
      driver: 'other-driver', driverFeed: '1', view: 'records', dateFrom: '2026-12-04T20:00:00Z', dateTo: '2026-12-05T19:59:59Z'
    } }, res);
    assert.equal(res.body.success, true);
    if (role === 'driver') {
      assert.equal(captured.driver, 'own-driver');
      assert.equal(captured.scheduledTime, undefined);
      assert.ok(captured.$and[0].$and);
    } else {
      assert.equal(captured.driver, 'other-driver');
      assert.ok(captured.scheduledTime);
      assert.equal(captured.$and, undefined);
    }
  }
});
