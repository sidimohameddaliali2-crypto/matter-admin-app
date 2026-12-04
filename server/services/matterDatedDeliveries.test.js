import test from 'node:test';
import assert from 'node:assert/strict';
import matter from './matterApiService.js';
import Delivery from '../models/Delivery.js';
import Customer from '../models/Customer.js';
import DeliveryChange from '../models/DeliveryChange.js';
import { resolveMatterDeliveryForDate } from './matterSubscriptionContract.js';
import { buildMatterDeliverySnapshot, importMatterDeliveriesForDate } from './matterDeliveryImportService.js';
import { planMatterDeliveryReview, reviewMatterDeliveries, legacyManualPinForDelivery } from './matterDeliveryReviewService.js';
import { dueMatterReviews, createMatterReviewScheduler } from '../jobs/reviewMatterDeliveries.js';

const date = '2026-12-05';
const now = new Date('2026-12-04T05:00:00Z');
const window = { id: 2, label: 'By 7:30 AM', timezone: 'Asia/Dubai' };
const entry = { date, status: 'active', address_id: 2, delivery_window: window };
const sub = { subscription_id: 100, customer_id: 42, name: 'Fixture Customer', subscription_status: 'active',
  starting_date: '2026-12-01', cycle_end_date: '2026-12-31', delivery_date: date,
  updated_at: '2026-12-04T04:00:00Z', delivery_window: { id: 1, label: 'By 4 AM', timezone: 'Asia/Dubai' },
  customer_addresses: [{ id: 1, current_delivery_address: true, building: 'Route day home', status: 'active' },
    { id: 2, building: 'Dated office', unit: '3', area: 'Fixture Area', status: 'deleted', coordinates: { lat: 25, lng: 55 } }],
  delivery_schedule: [entry, { ...entry, date: '2026-12-06', address_id: 1, delivery_window: { ...window, label: 'By 8 AM' } }] };
const delivery = { _id: 'stop', type: 'Delivery', company: 'Matter', status: 'assigned',
  customerId: 'C-42', matterCustomerId: '42', matterSubscriptionId: '100', customerName: 'Fixture Customer',
  scheduledTime: new Date('2026-12-05T00:00:00Z'), updatedAt: now, driver: 'driver-1',
  addressId: '1', address: 'Route day home', gpsLocation: { lat: 24, lng: 54 } };

test('dated address wins over route-day flags, including referenced deleted addresses and split dates', () => {
  const first = buildMatterDeliverySnapshot(sub, date);
  assert.equal(first.addressId, '2');
  assert.equal(first.address, 'Dated office, Unit 3, Fixture Area');
  assert.equal(first.scheduledTime.toISOString(), '2026-12-05T03:30:00.000Z');
  assert.deepEqual(first.gpsLocation, { lat: 25, lng: 55 });
  const next = buildMatterDeliverySnapshot({ ...sub, delivery_date: '2026-12-06' }, '2026-12-06');
  assert.equal(next.addressId, '1');
  assert.equal(next.scheduledTime.toISOString(), '2026-12-06T04:00:00.000Z');
  assert.equal(resolveMatterDeliveryForDate(sub, '2026-12-07').reason, 'missing-service-date');
  assert.equal(buildMatterDeliverySnapshot({ ...sub, delivery_schedule: [{ ...entry, address_id: 999 }] }, date), null);
  assert.equal(resolveMatterDeliveryForDate({ ...sub, delivery_schedule: [entry, entry] }, date).reason, 'duplicate-service-date');
  assert.equal(buildMatterDeliverySnapshot({ ...sub, delivery_schedule: [{ ...entry, delivery_window: null }] }, date).scheduledTime, null);
});

test('roster retains exact dated address, window, paused status and full upcoming schedules', async t => {
  const upcoming = { ...sub, subscription_id: 101, replaces_subscription_id: 100, subscription_status: 'scheduled', starting_date: '2027-01-01', cycle_end_date: '2027-01-31',
    delivery_schedule: [{ ...entry, date: '2027-01-02' }] };
  t.mock.method(matter, 'listAllSubscriptions', async () => [sub]);
  t.mock.method(matter, 'getSubscription', async () => ({ data: { ...sub, upcoming_plan: upcoming,
    delivery_schedule: [entry, { ...entry, date: '2026-12-06', status: 'paused' }] } }));
  const rows = await matter.findSubscriptionsWithDeliveryInRange(date, '9999-12-31', { includeKitchenInputs: true });
  assert.deepEqual(rows.map(row => row.delivery_date), [date, '2027-01-02']);
  assert.equal(rows[0].address_detail.id, 2);
  assert.deepEqual(rows[0].delivery_window, window);
  assert.equal(rows[0].kitchen_inputs.delivery_address_resolution.address.id, 2);
  assert.deepEqual(rows[0].kitchen_inputs.delivery_window, window);
  assert.equal(rows[1].subscription_id, 101);
  assert.equal(rows[1].kitchen_inputs.delivery_address_resolution.address.id, 2);
  const paused = await matter.findSubscriptionsWithDeliveryOnDate('2026-12-06', { includePaused: true });
  assert.equal(paused[0].delivery_status, 'paused');
  t.mock.method(matter, 'listSubscriptions', async () => ({ data: [sub] }));
  const kitchen = await matter.getKitchenNutrition({ customerId: '42', date });
  assert.equal(kitchen.delivery_address_resolution.address.id, 2);
  assert.deepEqual(kitchen.delivery_window, window);
  t.mock.method(matter, 'getSubscription', async () => ({ data: { ...sub, delivery_schedule: [{ date, status: 'active' }] } }));
  const [missing] = await matter.findSubscriptionsWithDeliveryOnDate(date, { includeKitchenInputs: true });
  assert.equal(missing.address_resolution.status, 'unresolved');
  assert.equal(missing.kitchen_inputs.delivery_address_resolution.status, 'unresolved');
  assert.equal(missing.kitchen_inputs.delivery_window, null);
  t.mock.method(matter, 'getSubscription', async () => ({ data: { ...sub, delivery_schedule: [{ ...entry, date: '2026-13-05' }] } }));
  await assert.rejects(() => matter.findSubscriptionsWithDeliveryInRange(date, '9999-12-31'), { code: 'INCOMPLETE_DELIVERY_ROSTER' });
});

test('all-future import discovers once and writes each finite scheduled date idempotently', async t => {
  let reads = 0;
  t.mock.method(matter, 'findSubscriptionsWithDeliveryInRange', async (start, end) => {
    reads++; assert.equal(start, date); assert.equal(end, '9999-12-31');
    return [sub, { ...sub, delivery_date: '2026-12-06' }];
  });
  const saved = [];
  t.mock.method(Delivery, 'findOne', query => ({ select: async () => query.matterSubscriptionId
    ? saved.find(row => +row.scheduledTime >= +query.scheduledTime.$gte && +row.scheduledTime < +query.scheduledTime.$lt) : null }));
  t.mock.method(Customer, 'findOne', () => ({ select: async () => ({ customerId: 'C-42', matterCustomerId: '42' }) }));
  t.mock.method(Delivery.collection, 'createIndex', async () => 'fixture-index');
  t.mock.method(Delivery, 'create', async row => { saved.push({ _id: `stop${saved.length}`, status: 'pending', ...row }); });
  // Avoid the independent accounting sweep in this synthetic import.
  const onProgress = async progress => { if (progress.phase === 'finalizing') throw Object.assign(new Error('fixture stops before accounting'), { code: 'FIXTURE_FINALIZED' }); };
  await assert.rejects(() => importMatterDeliveriesForDate(date, { scope: 'all_future', clock: () => now, onProgress }), { code: 'FIXTURE_FINALIZED' });
  assert.equal(reads, 1);
  assert.deepEqual(saved.map(row => row.matterImportKey), ['2026-12-05:100', '2026-12-06:100']);
  assert.deepEqual(saved.map(row => row.addressId), ['2', '1']);
  const retry = await importMatterDeliveriesForDate(date, { scope: 'all_future', clock: () => now });
  assert.equal(retry.created, 0); assert.equal(retry.alreadyExisted, 2); assert.equal(saved.length, 2);
});

test('review records address/time edits, cancels explicit pauses and protects underway or completed stops', () => {
  const plan = planMatterDeliveryReview(delivery, [sub], date, null, now);
  assert.equal(plan.update.$set.addressId, '2');
  assert.equal(plan.update.$set.scheduledTime.toISOString(), '2026-12-05T03:30:00.000Z');
  assert.equal(plan.filter.updatedAt, now);
  assert.equal(plan.filter.status, 'assigned');
  assert.equal(plan.filter['proof.receivedAt'], null);
  assert.equal(plan.update.$unset.lat, 1); assert.equal(plan.update.$unset.lng, 1);
  assert.equal(plan.update.$push.timeline.oldValues.address, 'Route day home');
  assert.equal(plan.update.$push.timeline.newValues.addressId, '2');
  assert.equal(plan.update.$set.driver, undefined);
  const paused = { ...sub, delivery_schedule: [{ ...entry, status: 'paused', address_id: null, delivery_window: null }] };
  assert.equal(planMatterDeliveryReview(delivery, [paused], date, null, now).update.$set.status, 'cancelled');
  for (const status of ['on_route', 'picked_up', 'delivered', 'completed', 'failed', 'cancelled']) {
    assert.equal(planMatterDeliveryReview({ ...delivery, status }, [paused], date, null, now).reason, 'protected-delivery');
  }
  assert.equal(planMatterDeliveryReview({ ...delivery, proof: { receivedAt: now } }, [paused], date, null, now).reason, 'protected-delivery');
  for (const roster of [[], [sub, sub], [{ ...sub, subscription_id: 999 }]]) {
    assert.equal(planMatterDeliveryReview(delivery, roster, date, null, now).update, undefined);
  }
  const renewed = planMatterDeliveryReview(delivery, [{ ...sub, subscription_id: 101, replaces_subscription_id: 100 }], date, null, now);
  assert.equal(renewed.update.$set.matterSubscriptionId, '101');
  assert.equal(renewed.update.$set.matterImportKey, undefined);
  assert.equal(renewed.update.$push.timeline.oldValues.matterSubscriptionId, '100');
  assert.equal(planMatterDeliveryReview(delivery, [sub], date, null, new Date('2026-12-05T00:00:00Z')).update, undefined);
});

test('future imports bound parallel customers, serialize each calendar and drain workers before releasing ownership', async t => {
  const rows = Array.from({ length: 7 }, (_, i) => [sub, { ...sub, delivery_date: '2026-12-06' }]
    .map(row => ({ ...row, customer_id: i + 200, subscription_id: i + 300 }))).flat();
  t.mock.method(matter, 'findSubscriptionsWithDeliveryInRange', async () => rows);
  let active = 0, peak = 0;
  const created = [];
  t.mock.method(Delivery, 'findOne', () => ({ select: async () => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--; return null;
  } }));
  t.mock.method(Delivery.collection, 'createIndex', async () => 'fixture');
  t.mock.method(Customer, 'findOne', query => ({ select: async () => ({ customerId: `C-${query.matterSubscriptionId}` }) }));
  t.mock.method(Delivery, 'create', async row => { created.push(row.matterImportKey); });
  await assert.rejects(() => importMatterDeliveriesForDate(date, { scope: 'all_future', clock: () => now,
    onProgress: async p => { if (p.phase === 'finalizing') throw new Error('fixture-finalized'); } }), /fixture-finalized/);
  assert.ok(peak > 1 && peak <= 4); assert.equal(active, 0);
  assert.equal(created.length, 14); assert.equal(new Set(created).size, 14);
  for (let i = 0; i < 7; i++) assert.ok(created.indexOf(`${date}:${300 + i}`) < created.indexOf(`2026-12-06:${300 + i}`));
  let guards = 0;
  await assert.rejects(() => importMatterDeliveriesForDate(date, { scope: 'all_future', clock: () => now,
    assertActive: async () => { if (++guards > 4) throw Object.assign(new Error('fixture ownership lost'), { code: 'MATTER_IMPORT_INTERRUPTED' }); } }), { code: 'MATTER_IMPORT_INTERRUPTED' });
  assert.equal(active, 0);
  assert.equal(created.length, 14);
});

test('review removes an obsolete API pin but retains a manual pin for the identical address', () => {
  const noPin = { ...sub, customer_addresses: sub.customer_addresses.map(row => ({ ...row, coordinates: undefined })) };
  assert.equal(planMatterDeliveryReview(delivery, [noPin], date, null, now).update.$unset.gpsLocation, 1);
  const snapshot = buildMatterDeliverySnapshot(sub, date);
  const pinned = { ...delivery, ...snapshot, gpsLocation: { lat: 25.1, lng: 55.1 }, matterSource: { pinSource: 'internal-manual-same-address' } };
  assert.equal(planMatterDeliveryReview(pinned, [sub], date, null, now).unchanged, true);
});

test('a delayed all-future job continues with the remaining future dates after Dubai midnight', async t => {
  const afterMidnight = new Date('2026-12-04T20:01:00Z');
  t.mock.method(matter, 'findSubscriptionsWithDeliveryInRange', async (start, end) => {
    assert.equal(start, '2026-12-06'); assert.equal(end, '9999-12-31');
    return [];
  });
  const result = await importMatterDeliveriesForDate(date, { scope: 'all_future', clock: () => afterMidnight });
  assert.equal(result.complete, true); assert.equal(result.discoveryStart, '2026-12-06');
  assert.equal(result.created, 0);
});

test('all-future insertion rechecks the date after customer lookup crosses Dubai midnight', async t => {
  let time = new Date('2026-12-04T19:59:59.900Z');
  t.mock.method(matter, 'findSubscriptionsWithDeliveryInRange', async () => [sub]);
  t.mock.method(Delivery, 'findOne', () => ({ select: async () => null }));
  t.mock.method(Delivery.collection, 'createIndex', async () => 'fixture');
  t.mock.method(Customer, 'findOne', () => ({ select: async () => {
    time = new Date('2026-12-04T20:00:00.100Z');
    return { customerId: 'C-42', matterCustomerId: '42' };
  } }));
  t.mock.method(Delivery, 'create', async () => assert.fail('today must not be inserted by all-future import'));
  const result = await importMatterDeliveriesForDate(date, { scope: 'all_future', clock: () => time });
  assert.equal(result.created, 0); assert.equal(result.skippedPast, 1); assert.equal(result.failed, 0);
});

test('permanent customer identity finds a legacy stop despite renewal and changed contacts', async t => {
  const profile = { customerId: 'existing-internal', matterCustomerId: '42', matterSubscriptionId: 'old', email: 'old@example.invalid', firstName: 'Old name' };
  t.mock.method(matter, 'findSubscriptionsWithDeliveryInRange', async () => [sub]);
  t.mock.method(Customer, 'findOne', query => ({ select: async () => {
    assert.equal(query.matterCustomerId, '42');
    return query.customerId ? null : profile;
  } }));
  t.mock.method(Delivery, 'findOne', query => ({ select: async () => {
    if (query.matterSubscriptionId) return null;
    assert.ok(query.$or.some(part => part.customerId === profile.customerId));
    return { ...delivery, _id: 'legacy-stop', customerId: profile.customerId, matterCustomerId: undefined, matterSubscriptionId: undefined };
  } }));
  t.mock.method(Delivery.collection, 'createIndex', async () => 'fixture');
  t.mock.method(Customer.prototype, 'save', async () => assert.fail('must reuse permanent-linked customer'));
  t.mock.method(Delivery, 'create', async () => assert.fail('must reuse existing customer/date stop'));
  const result = await importMatterDeliveriesForDate(date, { scope: 'all_future', clock: () => now });
  assert.equal(result.created, 0); assert.equal(result.customersCreated, 0); assert.equal(result.alreadyHadOtherDelivery, 1);
});

test('ambiguous permanent customer identities block imports before a new stop or profile is created', async t => {
  t.mock.method(matter, 'findSubscriptionsWithDeliveryInRange', async () => [sub]);
  t.mock.method(Delivery, 'findOne', () => ({ select: async () => null }));
  t.mock.method(Customer, 'findOne', query => ({ select: async () => ({ customerId: query.customerId ? 'duplicate' : 'original', matterCustomerId: '42' }) }));
  t.mock.method(Delivery.collection, 'createIndex', async () => 'fixture');
  t.mock.method(Delivery, 'create', async () => assert.fail('ambiguous customer must not create a stop'));
  const result = await importMatterDeliveriesForDate(date, { scope: 'all_future', clock: () => now });
  assert.equal(result.created, 0); assert.equal(result.failed, 1); assert.equal(result.customersCreated, 0);
  assert.match(result.errors[0].message, /multiple internal customers/);
});

test('a concurrent legacy customer link change blocks import rather than creating a replacement profile', async t => {
  t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => [sub]);
  t.mock.method(Delivery, 'findOne', () => ({ select: async () => null }));
  t.mock.method(Delivery.collection, 'createIndex', async () => 'fixture');
  t.mock.method(Customer, 'findOne', query => ({ select: async () => query.matterCustomerId ? null
    : { customerId: 'legacy', matterSubscriptionId: '100', email: 'old@example.invalid' } }));
  t.mock.method(Customer, 'findOneAndUpdate', () => ({ select: async () => null }));
  t.mock.method(Delivery, 'create', async () => assert.fail('conflicting identity must not create a stop'));
  const result = await importMatterDeliveriesForDate(date, { clock: () => now });
  assert.equal(result.created, 0); assert.equal(result.customersCreated, 0); assert.equal(result.failed, 1);
  assert.match(result.errors[0].message, /Customer identity changed/);
});

test('phone/name similarity alone cannot establish a permanent Matter customer identity', async t => {
  const source = { ...sub, email: '', phone: '971500001234' };
  t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => [source]);
  t.mock.method(Delivery, 'findOne', () => ({ select: async () => null }));
  t.mock.method(Delivery.collection, 'createIndex', async () => 'fixture');
  t.mock.method(Customer, 'findOne', () => ({ select: async () => null }));
  t.mock.method(Customer, 'find', () => ({ select: async () => [{ customerId: 'similar-phone', phone: source.phone }] }));
  t.mock.method(Customer, 'findOneAndUpdate', () => assert.fail('unverified customer must not acquire a permanent link'));
  const result = await importMatterDeliveriesForDate(date, { clock: () => now });
  assert.equal(result.created, 0); assert.equal(result.customersCreated, 0); assert.equal(result.failed, 1);
  assert.match(result.errors[0].message, /phone\/name matching alone/);
});

test('dated email-only kitchen fallback uses the same unique customer/date resolution as permanent ID', async t => {
  const email = 'fixture@example.invalid';
  const roots = [{ ...sub, email, cycle_end_date: date, delivery_schedule: [entry] },
    { ...sub, email, subscription_id: 101, starting_date: '2026-12-06', delivery_schedule: [{ ...entry, date: '2026-12-06' }] }];
  t.mock.method(matter, 'listSubscriptions', async () => ({ data: roots, meta: { total_pages: 1 } }));
  t.mock.method(matter, 'getSubscription', async id => ({ data: roots.find(row => String(row.subscription_id) === String(id)) }));
  for (const serviceDate of [date, '2026-12-06']) {
    const viaEmail = await matter.getKitchenNutrition({ email, date: serviceDate });
    const viaId = await matter.getKitchenNutrition({ customerId: '42', date: serviceDate });
    assert.equal(viaEmail.subscription_id, viaId.subscription_id);
    assert.equal(viaEmail.delivery_address_resolution.entry.date, serviceDate);
  }
  t.mock.method(matter, 'listSubscriptions', async () => ({ data: [roots[0], { ...roots[1], customer_id: 43 }], meta: { total_pages: 1 } }));
  await assert.rejects(() => matter.getKitchenNutrition({ email, date }), /email\/customer identity is missing or ambiguous/);
});

test('all-future name refresh rechecks the date after its awaited ownership guard', async t => {
  let time = new Date('2026-12-04T19:59:59.900Z'), guards = 0;
  t.mock.method(matter, 'findSubscriptionsWithDeliveryInRange', async () => [{ ...sub, name: 'Updated provider name' }]);
  t.mock.method(Delivery, 'findOne', () => ({ select: async () => delivery }));
  t.mock.method(Delivery, 'updateOne', async () => assert.fail('today must not be refreshed by all-future import'));
  const result = await importMatterDeliveriesForDate(date, { scope: 'all_future', clock: () => time,
    assertActive: async () => { if (++guards === 3) time = new Date('2026-12-04T20:00:00.100Z'); } });
  assert.equal(result.namesRefreshed, undefined); assert.equal(result.skippedPast, 1);
});

test('review stops before changing or cancelling a stop if its write guard crosses Dubai midnight', async t => {
  t.mock.method(Delivery, 'find', () => ({ lean: async () => [delivery] }));
  t.mock.method(Customer, 'find', () => ({ select: () => ({ lean: async () => [] }) }));
  t.mock.method(DeliveryChange, 'find', () => ({ select: () => ({ sort: () => ({ lean: async () => [] }) }) }));
  t.mock.method(Delivery, 'bulkWrite', async () => assert.fail('today must not be changed'));
  t.mock.method(Delivery.collection, 'updateOne', async () => assert.fail('today must not be rebound'));
  for (const source of [sub, { ...sub, delivery_schedule: [{ ...entry, status: 'paused' }] },
    { ...sub, subscription_id: 101, replaces_subscription_id: 100 }]) {
    let time = new Date('2026-12-04T19:59:59.900Z'), guards = 0;
    t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => [source]);
    const result = await reviewMatterDeliveries(date, { clock: () => time,
      assertActive: async () => { if (++guards === 2) time = new Date('2026-12-04T20:00:00.100Z'); } });
    assert.equal(result.complete, false); assert.equal(result.updated, 0); assert.equal(result.cancelled, 0);
    assert.match(result.message, /no longer tomorrow/);
  }
});

test('a missing provider name retains the saved name while allowing verified address/time changes', () => {
  for (const name of [undefined, null, '', '   ']) {
    const plan = planMatterDeliveryReview(delivery, [{ ...sub, name }], date, null, now);
    assert.ok(plan.update);
    assert.equal(plan.update.$set.customerName, undefined);
    assert.equal(plan.update.$set.addressId, '2');
  }
});

test('import name refresh protects existing proof and guards a concurrent change without reporting a successful refresh', async t => {
  t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => [{ ...sub, name: 'Provider name' }]);
  let saved = { ...delivery, customerName: 'Saved name', status: 'pending', proof: { photoUrl: 'https://fixture.invalid/proof.jpg' } };
  t.mock.method(Delivery, 'findOne', () => ({ select: async () => saved }));
  const filters = [];
  t.mock.method(Delivery, 'updateOne', async filter => { filters.push(filter); return { modifiedCount: 0 }; });
  const protectedResult = await importMatterDeliveriesForDate(date, { clock: () => now });
  assert.equal(filters.length, 0);
  assert.equal(protectedResult.namesRefreshed, undefined);
  saved = { ...saved, proof: {} };
  const raced = await importMatterDeliveriesForDate(date, { clock: () => now });
  assert.equal(raced.namesRefreshed, undefined);
  assert.equal(raced.nameRefreshConflicts, 1);
  assert.equal(filters[0].updatedAt, now);
  assert.equal(filters[0].customerName, 'Saved name');
  assert.equal(filters[0]['proof.photoUrl'].$in[0], null);
});

test('legacy map receipts preserve a same-address pin but not an old pin after an address change', () => {
  const receipt = { _id: 'manual-receipt', status: 'applied', appliedToDelivery: 'stop', changes: { gpsLocation: { newValue: { lat: 25.1, lng: 55.1 } } } };
  const snapshot = buildMatterDeliverySnapshot(sub, date);
  const saved = { ...delivery, ...snapshot, gpsLocation: { lat: 25.1, lng: 55.1 }, matterSource: { pinSource: 'matter' },
    timeline: [{ changeId: 'manual-receipt', changedFields: ['gpsLocation'] }] };
  assert.equal(legacyManualPinForDelivery(saved, receipt), true);
  assert.equal(planMatterDeliveryReview(saved, [sub], date, null, now, { legacyManualPin: true }).unchanged, true);
  assert.equal(legacyManualPinForDelivery({ ...saved, timeline: [...saved.timeline, { changedFields: ['address'] }] }, receipt), false);
  assert.equal(legacyManualPinForDelivery(saved, { ...receipt, changes: { gpsLocation: { newValue: { lat: 25.2, lng: 55.2 } } } }), false);
  const changed = planMatterDeliveryReview({ ...saved, matterSource: { pinSource: 'internal-manual-same-address', pinAddressId: 'old', pinAddress: 'Old address' } }, [sub], date, null, now);
  assert.deepEqual(changed.update.$set.gpsLocation, { lat: 25, lng: 55 });
});

test('incomplete review discovery makes no operational writes', async t => {
  t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => { throw Object.assign(new Error('incomplete'), { code: 'INCOMPLETE_DELIVERY_ROSTER' }); });
  t.mock.method(Delivery, 'find', () => assert.fail('must not load or change stops on incomplete discovery'));
  await assert.rejects(() => reviewMatterDeliveries(date, { clock: () => now }), { code: 'INCOMPLETE_DELIVERY_ROSTER' });
});

test('unresolved dates remain actionable even after the comparison example limit is reached', async t => {
  const existing = Array.from({ length: 110 }, (_, i) => ({ ...sub, subscription_id: `existing-${i}` }));
  const missing = { ...sub, subscription_id: 'missing-address', customer_addresses: [] };
  t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => [...existing, missing]);
  t.mock.method(Delivery, 'findOne', query => ({ select: async () => query.matterSubscriptionId === 'missing-address' ? null
    : { _id: query.matterSubscriptionId, status: 'completed', customerName: sub.name } }));
  t.mock.method(Delivery, 'create', async () => assert.fail('no resolved new stop to create'));
  const result = await importMatterDeliveriesForDate(date);
  assert.equal(result.comparisons.length, 100);
  assert.equal(result.comparisonsTruncated, true);
  assert.equal(result.noCurrentAddress, 1);
  assert.deepEqual(result.unresolvedExamples, [{ subscriptionId: 'missing-address', serviceDate: date, reason: 'dated-address-not-found' }]);
});

test('Dubai 09:00/20:00 slots catch up once and retry enqueue failures with the original date', async () => {
  assert.deepEqual(dueMatterReviews(new Date('2026-12-04T04:59:59Z')), []);
  assert.deepEqual(dueMatterReviews(now), [{ date, scheduleKey: 'matter-review:2026-12-04:9' }]);
  assert.equal(dueMatterReviews(new Date('2026-12-04T16:00:00Z')).length, 2);
  let clock = new Date('2026-12-04T16:00:00Z');
  const calls = []; let fail = true;
  const tick = createMatterReviewScheduler({ clock: () => clock, enqueue: async (day, user, options) => {
    calls.push([day, options.scheduleKey]); if (fail) { fail = false; throw new Error('fixture DB unavailable'); }
  } });
  await assert.rejects(tick);
  await tick(); await tick();
  assert.deepEqual(calls.map(row => row[0]), [date, date, date]);
  assert.equal(calls[0][1], calls[1][1]);
  clock = new Date('2026-12-05T05:00:00Z'); await tick();
  assert.equal(calls.at(-1)[0], '2026-12-06');
});
