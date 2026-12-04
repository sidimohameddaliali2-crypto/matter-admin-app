import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import express from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import deliveriesRouter from '../routes/deliveries.js';
import Delivery from '../models/Delivery.js';
import Customer from '../models/Customer.js';
import matter from './matterApiService.js';
import { reviewMatterDeliveries, planMatterDeliveryReview } from './matterDeliveryReviewService.js';
import { ReportingOutbox } from '../models/ReportingOutbox.js';
import { bookingDeadlineEvidence } from './matterBookingDeadline.js';
import { readReportingDeliverySnapshot } from '../routes/externalReportingApi.js';
import { standardizeMatterDeliveries } from './matterDeliveryStandardization.js';
import { appendWebsiteDeadline } from './matterBookingCapture.js';
import { editDeliveryWithHistory } from './deliveryHistory.js';
import DeliveryChange from '../models/DeliveryChange.js';
import { importMatterDeliveriesForDate, buildMatterDeliverySnapshot } from './matterDeliveryImportService.js';

const uri = process.env.MATTER_DATED_TEST_MONGO_URI;
test('dated reviews use real MongoDB CAS and atomic reporting, retaining IDs, pins, assignments and evidence', { skip: !uri, timeout: 45000 }, async t => {
  assert.equal(uri, 'mongodb://127.0.0.1:27029/matter_dated_fixture?directConnection=true');
  const dbName = `matter_dated_fixture_${randomUUID().replaceAll('-', '')}`;
  await mongoose.connect(uri, { dbName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    assert.equal(mongoose.connection.name, dbName);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  const oldCapture = process.env.MATTER_REPORTING_CAPTURE_ENABLED;
  process.env.MATTER_REPORTING_CAPTURE_ENABLED = '1';
  t.after(() => { if (oldCapture === undefined) delete process.env.MATTER_REPORTING_CAPTURE_ENABLED; else process.env.MATTER_REPORTING_CAPTURE_ENABLED = oldCapture; });
  await Delivery.createCollection(); await Customer.createCollection(); await DeliveryChange.createCollection();
  const date = '2026-12-05', now = new Date('2026-12-04T16:00:00Z');
  const driver = new mongoose.Types.ObjectId();
  const ids = ['edited', 'paused', 'racing', 'completed', 'renewed'].map(() => new mongoose.Types.ObjectId());
  const rows = ids.map((_id, i) => ({ _id, customerId: `fixture-${i}`, customerName: 'Fixture',
    type: 'Delivery', company: 'Matter', status: i === 3 ? 'delivered' : 'assigned', driver,
    matterSubscriptionId: String(i + 1), matterCustomerId: String(i + 10), addressId: '2',
    matterImportKey: `${date}:${i + 1}`,
    address: 'Old spelling', addressDetails: { street: 'Old street' }, gpsLocation: { lat: 25, lng: 55 },
    scheduledTime: new Date(date + 'T02:00:00Z'), createdAt: now, updatedAt: now,
    timeline: [{ status: 'assigned', timestamp: now, notes: 'Original assignment' }],
    ...(i === 3 && { proof: { photoUrl: 'https://fixture.invalid/proof.jpg', receivedAt: now }, deliveredTime: now }),
  }));
  const original = { serviceDate: date, subscriptionId: '5', matterCustomerId: '14', customerId: 'fixture-4', addressId: '2',
    observedAt: new Date(+now - 60000).toISOString(), reference: 'original-subscription-5', end: date + 'T02:00:00.000Z', reason: null };
  rows[4].matterBookingObservations = [original];
  await Delivery.collection.insertMany(rows);
  const roster = rows.map((row, i) => ({ subscription_id: i === 4 ? '6' : row.matterSubscriptionId,
    ...(i === 4 && { replaces_subscription_id: '5' }), customer_id: row.matterCustomerId,
    name: 'Fixture', delivery_date: date, customer_addresses: [{ id: 2, building: 'New spelling', street: 'New street', coordinates: { lat: 25, lng: 55 } }],
    delivery_schedule: [{ date, status: i === 1 ? 'paused' : 'active', address_id: 2,
      delivery_window: { id: 4, label: 'By 7 AM', timezone: 'Asia/Dubai' } }],
  }));
  roster[4].bookingObservation = { ...original, subscriptionId: '6', observedAt: now.toISOString(), reference: 'renewed-subscription-6', end: date + 'T03:00:00.000Z' };
  t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async (day, options) => { assert.equal(options.includePaused, true); return roster; });
  const write = Delivery.bulkWrite.bind(Delivery);
  t.mock.method(Delivery, 'bulkWrite', async (operations, options) => {
    if (String(operations[0].updateOne.filter._id) === String(ids[2])) {
      await Delivery.collection.updateOne({ _id: ids[2] }, { $set: { status: 'delivered', deliveredTime: now,
        proof: { receivedAt: now, photoUrl: 'https://fixture.invalid/race.jpg' } } });
    }
    return write(operations, options);
  });
  const result = await reviewMatterDeliveries(date, { clock: () => now });
  assert.equal(result.updated, 2); assert.equal(result.cancelled, 1); assert.equal(result.conflicts, 1);
  const saved = await Delivery.collection.find({ _id: { $in: ids } }).toArray();
  const edited = saved.find(row => String(row._id) === String(ids[0]));
  assert.equal(edited.addressId, '2'); assert.equal(edited.address, 'New spelling');
  assert.deepEqual(edited.gpsLocation, { lat: 25, lng: 55 });
  assert.equal(edited.scheduledTime.toISOString(), date + 'T03:00:00.000Z');
  assert.equal(String(edited.driver), String(driver)); assert.equal(edited.timeline.length, 2);
  assert.equal(saved.find(row => String(row._id) === String(ids[1])).status, 'cancelled');
  const racing = saved.find(row => String(row._id) === String(ids[2]));
  assert.equal(racing.address, 'Old spelling'); assert.equal(racing.proof.photoUrl, 'https://fixture.invalid/race.jpg');
  assert.equal(saved.find(row => String(row._id) === String(ids[3])).timeline.length, 1);
  const renewed = saved.find(row => String(row._id) === String(ids[4]));
  assert.equal(renewed.matterSubscriptionId, '6'); assert.equal(renewed.matterImportKey, date + ':5');
  assert.equal(renewed.timeline[1].oldValues.matterSubscriptionId, '5');
  assert.deepEqual(renewed.matterBookingObservations[0], original);
  assert.equal(bookingDeadlineEvidence(renewed).original.reference, original.reference);
  assert.equal(bookingDeadlineEvidence(renewed).effective.end, date + 'T03:00:00.000Z');
  const published = await readReportingDeliverySnapshot(ids[4]);
  assert.equal(published.arrivalEvidence.booking.original.reference, original.reference);
  assert.equal(published.arrivalEvidence.booking.effective.end, date + 'T03:00:00.000Z');
  assert.equal(await ReportingOutbox.countDocuments({ eventType: 'delivery.changed' }), 4);

  // The ordinary page refresh must protect a photo arriving after its initial read.
  const pageId = new mongoose.Types.ObjectId();
  await Delivery.collection.insertOne({ ...rows[0], _id: pageId, customerId: 'page-race', matterCustomerId: '99', matterSubscriptionId: '99', matterImportKey: date + ':99' });
  const beforeRefresh = await Delivery.collection.findOne({ _id: pageId });
  const rawPage = { ...roster[0], subscription_id: '99', customer_id: '99', delivery_window: { label: 'By 8 AM' } };
  t.mock.method(Delivery, 'bulkWrite', async (operations, options) => {
    if (String(operations[0].updateOne.filter._id) === String(pageId)) await Delivery.collection.updateOne({ _id: pageId }, {
      $set: { 'proof.photoUrl': 'https://fixture.invalid/new-photo.jpg' },
    });
    return write(operations, options);
  });
  const refreshed = await standardizeMatterDeliveries(date, { roster: [rawPage], now, useCurrentValues: true });
  assert.equal(refreshed.updated, 0);
  const afterRefresh = await Delivery.collection.findOne({ _id: pageId });
  assert.equal(+afterRefresh.scheduledTime, +beforeRefresh.scheduledTime);
  assert.equal(afterRefresh.proof.photoUrl, 'https://fixture.invalid/new-photo.jpg');

  const bookingId = new mongoose.Types.ObjectId();
  const bookingRow = { ...rows[0], _id: bookingId, customerId: 'booking-race', matterCustomerId: '200', matterSubscriptionId: '200', matterImportKey: date + ':200' };
  await Delivery.collection.insertOne(bookingRow);
  const concurrentObservation = { ...original, customerId: 'booking-race', matterCustomerId: '200', subscriptionId: '200', reference: 'concurrent-original' };
  t.mock.method(Delivery, 'bulkWrite', async (operations, options) => {
    if (String(operations[0].updateOne.filter._id) === String(bookingId)) await appendWebsiteDeadline(bookingRow, concurrentObservation);
    return write(operations, options);
  });
  const raceResult = await standardizeMatterDeliveries(date, { roster: [{ ...rawPage, subscription_id: '201', customer_id: '200' }], now });
  assert.equal(raceResult.updated, 0);
  const recorded = await Delivery.collection.findOne({ _id: bookingId });
  assert.equal(recorded.matterSubscriptionId, '200');
  assert.equal(bookingDeadlineEvidence(recorded).original.reference, 'concurrent-original');

  const manualId = new mongoose.Types.ObjectId();
  const manualRow = { ...rows[0], _id: manualId, customerId: 'manual-map', matterCustomerId: '300', matterSubscriptionId: '300',
    address: 'New spelling', matterSource: { pinSource: 'matter' }, matterImportKey: date + ':300' };
  await Delivery.collection.insertOne(manualRow);
  const editedPin = await editDeliveryWithHistory(manualId, { gpsLocation: { lat: 25.2, lng: 55.2 } }, {
    actor: { _id: new mongoose.Types.ObjectId(), role: 'dispatcher', name: 'Fixture dispatcher' }, operationId: 'fixture-map-pin',
  });
  assert.equal(editedPin.delivery.matterSource.pinSource, 'internal-manual-same-address');
  assert.equal(editedPin.delivery.matterSource.pinAddressId, '2');
  assert.equal(editedPin.delivery.matterSource.pinAddress, 'New spelling');
  // Simulate a pin saved by the pre-marker dispatcher workflow; its actual audit stays intact.
  await Delivery.collection.updateOne({ _id: manualId }, { $set: { matterSource: { pinSource: 'matter' } } });
  const manualSub = { ...roster[0], subscription_id: '300', customer_id: '300',
    delivery_schedule: [{ ...roster[0].delivery_schedule[0], delivery_window: { id: 8, label: 'By 8 AM', timezone: 'Asia/Dubai' } }] };
  t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => [manualSub]);
  await reviewMatterDeliveries(date, { clock: () => now });
  const manualSaved = await Delivery.collection.findOne({ _id: manualId });
  assert.deepEqual(manualSaved.gpsLocation, { lat: 25.2, lng: 55.2 });
  assert.equal(manualSaved.scheduledTime.toISOString(), date + 'T04:00:00.000Z');
  assert.equal(manualSaved.matterSource.pinSource, 'internal-manual-same-address');

  const nameId = new mongoose.Types.ObjectId();
  await Delivery.collection.insertOne({ ...rows[0], _id: nameId, customerId: 'name-race', matterCustomerId: '400', matterSubscriptionId: '400', matterImportKey: date + ':400' });
  const namesub = { ...roster[0], name: 'Provider new name', subscription_id: '400', customer_id: '400' };
  t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => [namesub]);
  const update = Delivery.updateOne.bind(Delivery);
  t.mock.method(Delivery, 'updateOne', async (filter, mutation, options) => {
    if (String(filter._id) === String(nameId) && mutation.$set?.customerName === namesub.name) await Delivery.collection.updateOne({ _id: nameId }, {
      $set: { customerName: 'Manual name', 'proof.photoUrl': 'https://fixture.invalid/import-race.jpg' },
    });
    return update(filter, mutation, options);
  });
  const nameResult = await importMatterDeliveriesForDate(date, { clock: () => now });
  assert.equal(nameResult.namesRefreshed, undefined);
  assert.equal((await Delivery.collection.findOne({ _id: nameId })).customerName, 'Manual name');

  const legacyId = new mongoose.Types.ObjectId();
  const legacy = { ...rows[0], _id: legacyId, customerId: 'legacy-without-profile', matterCustomerId: '500', matterSubscriptionId: 'old-500' };
  delete legacy.matterImportKey;
  await Delivery.collection.insertOne(legacy);
  const legacySub = { ...roster[0], name: 'New active customer', email: 'fixture-new-active@example.invalid', subscription_id: '501', customer_id: '500' };
  t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => [legacySub]);
  t.mock.method(matter, 'getSubscription', async () => { throw new Error('No external calls in this fixture'); });
  t.mock.method(matter, 'listAllSubscriptions', async () => { throw new Error('No external calls in this fixture'); });
  const legacyResult = await importMatterDeliveriesForDate(date, { clock: () => now });
  assert.equal(legacyResult.customersCreated, 1);
  assert.equal(legacyResult.created, 0);
  assert.equal(legacyResult.alreadyHadOtherDelivery, 1);
  assert.equal(await Delivery.collection.countDocuments({ matterCustomerId: '500' }), 1);

  // Transaction setup/retries can resume after midnight even when planning happened before it.
  let midnightClock, resumedAt;
  const transaction = mongoose.connection.transaction.bind(mongoose.connection);
  t.mock.method(mongoose.connection, 'transaction', async (callback, options) => transaction(async session => {
    midnightClock = resumedAt;
    return callback(session);
  }, options));
  const staleDate = '2026-12-06';
  const staleId = new mongoose.Types.ObjectId();
  const staleRow = { ...rows[0], _id: staleId, customerId: 'midnight-review', matterCustomerId: '951', matterSubscriptionId: '951',
    scheduledTime: new Date(staleDate + 'T02:00:00Z') };
  delete staleRow.matterImportKey;
  await Delivery.collection.insertOne(staleRow);
  const staleSub = { ...roster[0], customer_id: '951', subscription_id: '951', delivery_date: staleDate,
    delivery_schedule: [{ ...roster[0].delivery_schedule[0], date: staleDate, status: 'paused' }] };
  t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => [staleSub]);
  midnightClock = new Date('2026-12-05T19:59:59.900Z'); resumedAt = new Date('2026-12-05T20:00:00.100Z');
  const expiredReview = await reviewMatterDeliveries(staleDate, { clock: () => midnightClock });
  assert.equal(expiredReview.complete, false); assert.equal(expiredReview.cancelled, 0);
  assert.equal((await Delivery.collection.findOne({ _id: staleId })).status, 'assigned');

  const importDate = '2026-12-07';
  await Customer.collection.insertOne({ customerId: 'midnight-import', matterCustomerId: '952', matterSubscriptionId: '952', firstName: 'Fixture' });
  const midnightSub = { ...roster[0], name: 'New provider name', customer_id: '952', subscription_id: '952', delivery_date: importDate,
    delivery_schedule: [{ ...roster[0].delivery_schedule[0], date: importDate, status: 'active' }] };
  t.mock.method(matter, 'findSubscriptionsWithDeliveryInRange', async () => [midnightSub]);
  midnightClock = new Date('2026-12-06T19:59:59.900Z'); resumedAt = new Date('2026-12-06T20:00:00.100Z');
  const expiredInsert = await importMatterDeliveriesForDate(importDate, { scope: 'all_future', clock: () => midnightClock });
  assert.equal(expiredInsert.created, 0); assert.equal(expiredInsert.skippedPast, 1);
  assert.equal(await Delivery.collection.countDocuments({ matterCustomerId: '952' }), 0);

  const nameIdAtMidnight = new mongoose.Types.ObjectId();
  const nameRowAtMidnight = { ...staleRow, _id: nameIdAtMidnight, customerName: 'Keep saved name', customerId: 'midnight-import',
    matterCustomerId: '952', matterSubscriptionId: '952', scheduledTime: new Date(importDate + 'T02:00:00Z') };
  await Delivery.collection.insertOne(nameRowAtMidnight);
  midnightClock = new Date('2026-12-06T19:59:59.900Z');
  const expiredName = await importMatterDeliveriesForDate(importDate, { scope: 'all_future', clock: () => midnightClock });
  assert.equal(expiredName.namesRefreshed, undefined); assert.equal(expiredName.skippedPast, 1);
  assert.equal((await Delivery.collection.findOne({ _id: nameIdAtMidnight })).customerName, 'Keep saved name');

  const stickyId = new mongoose.Types.ObjectId();
  await Customer.collection.insertOne({ customerId: 'sticky-legacy', matterSubscriptionId: '9001', email: 'old-sticky@example.invalid' });
  const stickyStop = { ...rows[0], _id: stickyId, customerId: 'sticky-legacy' };
  delete stickyStop.matterImportKey; delete stickyStop.matterCustomerId; delete stickyStop.matterSubscriptionId;
  await Delivery.collection.insertOne(stickyStop);
  for (const subscriptionId of ['9001', '9002']) {
    const stickySource = { ...roster[0], customer_id: '9001', subscription_id: subscriptionId,
      email: subscriptionId === '9001' ? 'old-sticky@example.invalid' : 'new-sticky@example.invalid',
      name: subscriptionId === '9001' ? 'Old sticky name' : 'New sticky name' };
    t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => [stickySource]);
    const imported = await importMatterDeliveriesForDate(date, { clock: () => now });
    assert.equal(imported.failed, 0, JSON.stringify(imported.errors));
    assert.equal(imported.created, 0); assert.equal(imported.customersCreated, 0); assert.equal(imported.alreadyHadOtherDelivery, 1);
    assert.equal((await Customer.collection.findOne({ customerId: 'sticky-legacy' })).matterCustomerId, '9001');
  }
  assert.equal(await Customer.collection.countDocuments({ matterCustomerId: '9001' }), 1);
  assert.equal(await Delivery.collection.countDocuments({ customerId: 'sticky-legacy' }), 1);
  await Customer.collection.insertOne({ customerId: 'renewed-before-import', matterSubscriptionId: '9100', email: 'previous-owner@example.invalid' });
  const predecessorStop = { ...stickyStop, _id: new mongoose.Types.ObjectId(), customerId: 'renewed-before-import' };
  await Delivery.collection.insertOne(predecessorStop);
  t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => [{ ...roster[0], subscription_id: '9101', customer_id: '9100',
    replaces_subscription_id: '9100', name: 'Changed name', email: 'changed-before-import@example.invalid' }]);
  const predecessorImport = await importMatterDeliveriesForDate(date, { clock: () => now });
  assert.equal(predecessorImport.created, 0); assert.equal(predecessorImport.customersCreated, 0);
  assert.equal(predecessorImport.alreadyHadOtherDelivery, 1);
  assert.equal((await Customer.collection.findOne({ customerId: 'renewed-before-import' })).matterCustomerId, '9100');

  // Exercise the actual driver/manual map endpoint, including its best-effort cache failure.
  const pinDates = ['9999-12-05', '9999-12-06'];
  const pinIds = pinDates.map(() => new mongoose.Types.ObjectId());
  const pinSources = pinDates.map(serviceDate => ({ ...roster[0], subscription_id: '953', customer_id: '953', delivery_date: serviceDate,
    delivery_schedule: [{ ...roster[0].delivery_schedule[0], date: serviceDate }] }));
  const pinRows = pinSources.map((source, index) => {
    const row = { ...rows[0], ...buildMatterDeliverySnapshot(source, pinDates[index]), _id: pinIds[index], customerId: 'missing-cache-fixture' };
    delete row.matterImportKey;
    return row;
  });
  await Delivery.collection.insertMany(pinRows);
  const priorJwt = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'synthetic-manual-pin-fixture';
  t.after(() => { if (priorJwt === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = priorJwt; });
  const userId = new mongoose.Types.ObjectId().toString();
  t.mock.method(User, 'findById', id => ({ select: async () => ({ _id: id, role: 'dispatcher', isActive: true }) }));
  t.mock.method(Customer, 'updateOne', async () => { throw new Error('synthetic optional customer cache failure'); });
  const app = express(); app.use(express.json()); app.use('/deliveries', deliveriesRouter);
  const listener = await new Promise(resolve => { const server = app.listen(0, '127.0.0.1', () => resolve(server)); });
  t.after(() => new Promise(resolve => { listener.close(resolve); listener.closeAllConnections(); }));
  const response = await fetch(`http://127.0.0.1:${listener.address().port}/deliveries/${pinIds[0]}/manual-coords`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt.sign({ id: userId }, process.env.JWT_SECRET)}` },
    body: JSON.stringify({ lat: 25.123, lng: 55.123, link: 'https://fixture.invalid/manual' }),
  });
  assert.equal(response.status, 200, JSON.stringify(await response.json()));
  for (const [index, id] of pinIds.entries()) {
    const row = await Delivery.collection.findOne({ _id: id });
    assert.equal(row.gpsLocation.lat, 25.123); assert.equal(row.gpsLocation.lng, 55.123);
    assert.equal(row.matterSource.pinSource, 'internal-manual-same-address');
    assert.equal(row.matterSource.pinAddress, row.address); assert.equal(row.matterSource.pinAddressId, row.addressId);
    const plan = planMatterDeliveryReview(row, [pinSources[index]], pinDates[index], null, new Date(`9999-12-0${index + 4}T05:00:00Z`));
    assert.equal(plan.unchanged, true);
  }
  // Raw legacy aliases must not route a driver to the previous destination after a dated move.
  const oldCoordinateAliases = { lat: 25.123, lng: 55.123, latitude: 25.123, longitude: 55.123,
    location: { lat: 25.123, lng: 55.123, type: 'Point', coordinates: [55.123, 25.123] },
    coordinates: [55.123, 25.123], mapsUrl: 'https://www.google.com/maps/@25.123,55.123,15z' };
  await Delivery.collection.updateOne({ _id: pinIds[0] }, { $set: oldCoordinateAliases });
  const movedSource = { ...pinSources[0], customer_addresses: [{ id: 3, building: 'New unpinned destination' }],
    delivery_schedule: [{ ...pinSources[0].delivery_schedule[0], address_id: 3 }] };
  t.mock.method(matter, 'findSubscriptionsWithDeliveryOnDate', async () => [movedSource]);
  const movedResult = await reviewMatterDeliveries(pinDates[0], { clock: () => new Date('9999-12-04T05:00:00Z') });
  assert.equal(movedResult.updated, 1);
  const moved = await Delivery.collection.findOne({ _id: pinIds[0] });
  assert.equal(moved.addressId, '3'); assert.equal(moved.address, 'New unpinned destination');
  assert.equal(moved.gpsLocation, undefined); assert.equal(moved.lat, undefined); assert.equal(moved.lng, undefined);
  for (const [key, value] of Object.entries(oldCoordinateAliases)) {
    assert.equal(moved[key], undefined);
    assert.deepEqual(moved.timeline.at(-1).oldValues[key], value);
  }
  await Customer.collection.insertOne({ customerId: 'missing-cache-fixture', gpsLocation: {
    address: moved.address, addressId: '2', lat: 25.123, lng: 55.123, source: 'manual' } });
  const resolvePin = async () => {
    const response = await fetch(`http://127.0.0.1:${listener.address().port}/deliveries/resolve-coords`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt.sign({ id: userId }, process.env.JWT_SECRET)}` },
      body: JSON.stringify({ deliveryIds: [String(pinIds[0])] }),
    });
    assert.equal(response.status, 200);
    return (await response.json()).data;
  };
  const wrongAddressPin = await resolvePin();
  assert.equal(wrongAddressPin.resolved[String(pinIds[0])], undefined);
  assert.deepEqual(wrongAddressPin.unresolved, [String(pinIds[0])]);
  await Customer.collection.updateOne({ customerId: 'missing-cache-fixture' }, { $set: { 'gpsLocation.addressId': '3' } });
  const matchingAddressPin = await resolvePin();
  assert.equal(matchingAddressPin.resolved[String(pinIds[0])].lat, 25.123);
});
