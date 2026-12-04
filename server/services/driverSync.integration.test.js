import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { collectionInputFingerprint } from './collectionCompletion.js';
import { normalizeCollectionSubmission } from './driverCollectionCompletion.js';
import { addDaysToDateKey, toBusinessDateKey } from '../utils/businessDate.js';
import Delivery from '../models/Delivery.js';
import Bag from '../models/Bag.js';
import User from '../models/User.js';
import { createDriverSyncFixture } from '../testing/driverSyncFixture.js';

const uri = process.env.REPORTING_TEST_MONGO_URI;
test('driver login, worklist, proof, collection custody and receipts through real HTTP and Mongo', { skip: !uri, timeout: 120000 }, async t => {
  const fixture = await createDriverSyncFixture({ uri });
  t.after(() => fixture.close());
  let info = fixture.info;
  const request = async (path, { method = 'GET', body, token = info.driverA.token } = {}) => {
    const multipart = body instanceof FormData;
    const response = await fetch(fixture.base + path, { method,
      headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && !multipart && { 'content-type': 'application/json' }) },
      body: body && (multipart ? body : JSON.stringify(body)) });
    return { status: response.status, body: await response.json() };
  };
  const reset = async () => { info = await fixture.seed(); };
  const photoBody = (clientId = 'photo:fixture:original.jpg', orderId = info.collection.id, bytes = 'synthetic-photo-bytes') => {
    const form = new FormData(); form.append('image', new Blob([bytes], { type: 'image/jpeg' }), 'proof.jpg');
    form.append('clientId', clientId); form.append('orderId', orderId); return form;
  };
  const upload = async (clientId, orderId, bytes) => request('/api/upload/delivery-photo', { method: 'POST', body: photoBody(clientId, orderId, bytes) });
  const payload = (photoUrl = 'https://photos.example.invalid/fixture.jpg', overrides = {}) => ({
    eventId: 'fixture:collection:001', operationId: 'fixture:collection:001',
    occurredAt: info.occurredAt, expectedScheduledTime: info.collection.scheduledTime, photoUrl, bagIds: [info.bagId],
    proof: { type: 'bag_collection', photoUrl, images: [photoUrl], timestamp: info.occurredAt,
      photoSource: 'camera', photoCapturedAt: info.occurredAt, location: { lat: 25.1, lng: 55.2 },
      cameraBinding: { orderId: info.collection.id, actorId: info.driverA.id, capturedAt: info.occurredAt },
      handsetFix: { version: 1, observedAt: info.occurredAt, accuracyMetres: 10 },
      scannedBags: [info.bagId], bagAcquisitions: [{ orderId: info.collection.id, bagId: info.bagId, method: 'qr', scannedAt: info.occurredAt }] }, ...overrides,
  });
  const collect = (body, options = {}) => request(`/api/deliveries/${info.collection.id}/collect`, { method: 'POST', body, ...options });
  const assertStaffSeesCollection = async (saved, expected) => {
    const workspace = await request('/api/bag-operations', { token: info.admin.token });
    assert.equal(workspace.status, 200, JSON.stringify(workspace.body));
    const matches = workspace.body.data.bags.filter(bag => bag.bagId === info.bagId);
    assert.equal(matches.length, 1);
    const [listed] = matches;
    assert.equal(listed._id, String(saved._id));
    assert.equal(listed.lifecycleState, 'collected'); assert.equal(listed.location, 'driver');
    assert.equal(listed.driverId, info.driverA.id); assert.equal(listed.customerId, 'fixture-customer-0007');
    assert.equal(listed.custodyVersion, 2); assert.equal(listed.historyCount, 1);
    const detail = await request(`/api/bag-operations/bags/${saved._id}`, { token: info.admin.token });
    assert.equal(detail.status, 200, JSON.stringify(detail.body));
    const bag = detail.body.data;
    assert.equal(bag._id, String(saved._id)); assert.equal(bag.custodyVersion, 2);
    assert.equal(bag.assignedTo.driver, info.driverA.id); assert.equal(bag.assignedTo.customer.customerId, 'fixture-customer-0007');
    assert.equal(bag.bagId, info.bagId); assert.equal(bag.lifecycleState, 'collected');
    assert.equal(bag.location, 'driver'); assert.equal(bag.returnedAt, undefined);
    assert.deepEqual(bag.history, JSON.parse(JSON.stringify(saved.history)));
    assert.equal(bag.history.length, 1);
    const [event] = bag.history;
    assert.equal(event.eventType, 'collect'); assert.equal(event.eventId, expected.eventId);
    assert.equal(event.assignedBy.user, info.driverA.id); assert.equal(event.assignedTo.driver, info.driverA.id);
    assert.equal(event.occurredAt, expected.occurredAt); assert.equal(event.acquisition, expected.acquisition);
    assert.equal(event.scannedAt, expected.scannedAt); assert.equal(event.occurredAtSource, expected.occurredAtSource);
  };

  await t.test('multipart byte replay acknowledges the original visit after a lost response', async t => {
    for (const endpoint of ['collect', 'complete']) {
      await reset();
      const path = '/api/deliveries/' + info.collection.id + '/' + endpoint;
      const original = 'synthetic JPEG ' + endpoint;
      const digest = createHash('sha256').update(original).digest('hex');
      const fields = { eventId: 'fixture:multipart:' + endpoint, occurredAt: info.occurredAt,
        expectedScheduledTime: info.collection.scheduledTime, notes: 'At the door' };
      const form = (bytes, overrides = {}) => {
        const body = new FormData();
        for (const [key, value] of Object.entries({ ...fields, ...overrides })) body.append(key, value);
        body.append(endpoint === 'collect' ? 'proofImage' : 'proofImages', new Blob([bytes], { type: 'image/jpeg' }), 'door.jpg');
        return body;
      };
      const send = (bytes, overrides) => request(path, { method: 'POST', body: form(bytes, overrides) });
      await request('/__fixture__/fault', { method:'POST', body:{ method:'POST', path, kind:'drop-response' } });
      await assert.rejects(send(original));
      const committed = await Delivery.findById(info.collection.id).lean();
      const originalUrl = committed.collectionDetails.collectedPhotoUrl;
      assert.match(originalUrl, /^\/uploads\/proofImages?-\d+-\d+\.jpg$/);
      const image = new URL('..' + originalUrl, import.meta.url);
      t.after(() => unlink(image));
      const receipt = committed.collectionDetails.completionReceipt;
      assert.match(receipt.fingerprint, /^multipart:/);
      await Delivery.collection.updateOne({_id:committed._id}, {$set:{ fleetProofReceipt:{ actorId:info.driverA.id, photoCaptureSha256:'private-synthetic-receipt' } }});
      for (const storedFingerprint of [receipt.fingerprint, collectionInputFingerprint(normalizeCollectionSubmission({...fields, photoUrl:originalUrl}))]) {
        await Delivery.collection.updateOne({_id:committed._id}, {$set:{'collectionDetails.completionReceipt.fingerprint':storedFingerprint}});
        const replay = await send(original);
        assert.equal(replay.status, 200, JSON.stringify(replay.body));
        assert.equal(replay.body.duplicate, true);
        assert.equal(replay.body.data.delivery.collectionDetails.collectedPhotoUrl, originalUrl);
        assert.equal(replay.body.data.delivery.fleetProofReceipt, undefined);
        assert.ok(!JSON.stringify(replay.body).includes(digest));
        assert.equal((await send('different bytes', { multipartDigest:digest, fingerprint:storedFingerprint })).status, 409);
        assert.equal((await send(original, {notes:'Different visit detail'})).status, 409);
        const saved = await Delivery.findById(info.collection.id).lean();
        assert.deepEqual(saved.timeline, committed.timeline);
        assert.equal(saved.collectionDetails.completionReceipt.receivedAt.toISOString(), receipt.receivedAt.toISOString());
        assert.equal(saved.collectionDetails.collectedPhotoUrl, originalUrl);
        assert.equal(await readFile(image, 'utf8'), original);
      }
    }
    await reset();
  });

  await t.test('real login and cached-route source include unfinished previous-day collections', async () => {
    const login = await request('/api/auth/login', { method: 'POST', token: null, body: { email: info.driverA.email, password: info.driverA.password } });
    assert.equal(login.status, 200); assert.equal(login.body.data.user._id, info.driverA.id); assert.ok(login.body.data.token);
    const feed = await request('/api/deliveries/driver/today');
    assert.equal(feed.status, 200, JSON.stringify(feed.body));
    const deliveries = feed.body.data?.deliveries || feed.body.deliveries || feed.body.data || feed.body;
    assert.ok(Array.isArray(deliveries));
    assert.ok(deliveries.some(row => row._id === info.collection.id && row.scheduledTime === info.collection.scheduledTime));
    const foreignProof = payload(); foreignProof.proof.cameraBinding.actorId = info.driverB.id;
    const foreign = await collect(foreignProof, { token: info.driverB.token });
    assert.equal(foreign.status, 403);
    assert.equal((await fixture.state()).bags[0].custodyVersion, 1);
  });

  await t.test('strict no-bag door photo is bound to the original driver and visit across replay', async () => {
    await reset();
    const path = '/api/deliveries/' + info.collection.id + '/collect/v3';
    const input = ({ url, clientId }) => {
      const body = payload(url, { photoClientId: clientId, noBagsAvailable: true, bagIds: [], reportedQuantity: 0 });
      body.proof.scannedBags = [];
      body.proof.bagAcquisitions = [];
      return body;
    };
    const foreignUpload = await upload('door:other-order', info.meal.id);
    assert.equal(foreignUpload.status, 200);
    const wrong = await request(path, { method: 'POST', body: input(foreignUpload.body) });
    assert.equal(wrong.status, 409);
    const originalUpload = await upload('door:original-order', info.collection.id);
    assert.equal(originalUpload.status, 200);
    const body = input(originalUpload.body);
    const borrowed = await request(path, { method: 'POST', body: input({ ...originalUpload.body, url: foreignUpload.body.url }) });
    assert.equal(borrowed.status, 409);
    const first = await request(path, { method: 'POST', body });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.duplicate, false);
    const repeat = await request(path, { method: 'POST', body });
    assert.equal(repeat.status, 200);
    assert.equal(repeat.body.duplicate, true);
    for (const response of [first, repeat]) {
      assert.equal(Object.hasOwn(response.body.data.delivery, 'fleetProofReceipt'), false);
    }
    const stored = await Delivery.findById(info.collection.id).select('+fleetProofReceipt').lean();
    assert.equal(stored.fleetProofReceipt.actorId, info.driverA.id);
    const row = await Delivery.findById(info.collection.id).lean();
    assert.equal(row.collectionDetails.noBagsAvailable, true);
    assert.equal(row.proof.photoUrl, originalUpload.body.url);
    assert.equal(row.timeline.filter(event => event.operationId === body.eventId).length, 1);
    assert.equal((await Bag.findOne({ bagId: info.bagId }).lean()).custodyVersion, 1);
  });

  await t.test('a delayed camera interval without EXIF preserves the original no-bag visit across HTTP replay', async () => {
    await reset();
    const photo = await upload('door:interval-without-exif');
    assert.equal(photo.status, 200);
    const finishedAt = info.occurredAt, startedAt = new Date(Date.parse(finishedAt) - 300).toISOString();
    const interval = { orderId: info.collection.id, actorId: info.driverA.id, startedAt, finishedAt };
    const body = { eventId: 'fixture:door:interval', noBagsAvailable: true, reportedQuantity: 0,
      occurredAt: finishedAt, expectedScheduledTime: info.collection.scheduledTime,
      photoClientId: photo.body.clientId, photoUrl: photo.body.url,
      proof: { photoSource: 'camera', timestamp: finishedAt, cameraCaptureInterval: interval } };
    const path = '/api/deliveries/' + info.collection.id + '/collect/v3';
    const save = () => request(path, { method: 'POST', body });
    const first = await save();
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.data.delivery.collectionDetails.completionReceipt.occurredAt, finishedAt);
    const replay = await save();
    assert.equal(replay.status, 200, JSON.stringify(replay.body));
    assert.equal(replay.body.duplicate, true);
    const row = await Delivery.findById(info.collection.id).select('+fleetProofReceipt').lean();
    assert.equal(row.proof.photoUrl, photo.body.url);
    assert.equal(row.proof.photoSource, 'camera');
    assert.equal(row.proof.photoCapturedAt, undefined);
    assert.equal(row.fleetProofReceipt, undefined);
    assert.equal(row.proof.location?.lat, undefined);
    assert.equal(row.proof.location?.lng, undefined);
    assert.ok(+row.proof.receivedAt > Date.parse(finishedAt));
    const events = row.timeline.filter(event => event.operationId === body.eventId);
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].newValues.cameraCaptureInterval, interval);
    assert.equal(events[0].newValues.photoClientId, photo.body.clientId);
    assert.equal((await Bag.findOne({ bagId: info.bagId }).lean()).custodyVersion, 1);
  });

  await t.test('a no-bag attempt cannot replace a partially accepted pickup under review', async () => {
    await reset();
    const pickup = payload(undefined, { reportedQuantity: 2, incompleteIdentification: true });
    const review = await request('/api/deliveries/' + info.collection.id + '/collect/v2', { method: 'POST', body: pickup });
    assert.equal(review.status, 409);
    assert.equal(review.body.collectionOpen, true);
    const before = await Delivery.findById(info.collection.id).lean();
    assert.equal(before.proof.returnedBags.length, 1);
    assert.equal(before.collectionDetails.syncReview.eventId, pickup.eventId);
    const image = await upload('door:after-held-pickup');
    assert.equal(image.status, 200);
    const doorEvent = 'fixture:held-stop:door';
    const door = payload(image.body.url, { eventId: doorEvent, operationId: doorEvent, noBagsAvailable: true,
      reportedQuantity: 0, photoClientId: image.body.clientId, bagIds: [] });
    door.proof.scannedBags = [];
    door.proof.bagAcquisitions = [];
    const result = await request('/api/deliveries/' + info.collection.id + '/collect/v3', { method: 'POST', body: door });
    assert.equal(result.status, 409);
    assert.match(result.body.message, /already has pickup evidence/);
    const bagBefore = await Bag.findOne({ bagId: info.bagId }).lean();
    for (const path of ['collect', 'collect/v2', 'complete']) {
      const rejected = await request('/api/deliveries/' + info.collection.id + '/' + path, {
        method: 'POST', body: { eventId: 'fixture:legacy-no-bag', noBagsAvailable: 'true', occurredAt: info.occurredAt },
      });
      assert.equal(rejected.status, 409, path);
      assert.match(rejected.body.message, /already has pickup evidence/);
    }
    const repeated = await collect(pickup);
    assert.equal(repeated.status, 409);
    assert.equal(repeated.body.duplicate, true);
    assert.equal(repeated.body.collectionOpen, true);
    const after = await Delivery.findById(info.collection.id).lean();
    assert.deepEqual(after, before);
    assert.deepEqual(await Bag.findOne({ bagId: info.bagId }).lean(), bagBefore);
    assert.equal((await Bag.findOne({ bagId: info.bagId }).lean()).custodyVersion, 2);
  });

  await t.test('linked two-label pickup returns one receipt across detail, tab and export after losing its response', async () => {
    await reset();
    const second = 'BAG-00524';
    const original = await Bag.collection.findOne({ bagId: info.bagId });
    delete original._id;
    await Bag.collection.insertOne({ ...original, bagId: second });
    await Delivery.updateOne({ _id: info.collection.id }, { $set: { 'collectionRequest.expectedQuantity': 2 } });
    const submission = payload();
    submission.bagIds.push(second);
    submission.proof.scannedBags.push(second);
    submission.proof.bagAcquisitions.push({ orderId: info.collection.id, bagId: second, method: 'qr', scannedAt: info.occurredAt });
    submission.reportedQuantity = 2;
    const path = '/api/deliveries/' + info.collection.id + '/collect/v2';
    await request('/__fixture__/fault', { method: 'POST', body: { method: 'POST', path, kind: 'drop-response' } });
    await assert.rejects(request(path, { method: 'POST', body: submission }));
    const replay = await request(path, { method: 'POST', body: submission });
    assert.equal(replay.status, 200); assert.equal(replay.body.duplicate, true);
    const { body } = await request('/api/collections/' + info.collection.id + '/detail', { token: info.admin.token });
    assert.equal(body.data.pickup.outcome, 'completed');
    assert.equal(body.data.pickup.validatedLabelCount, 2);
    assert.equal(body.data.pickup.reportedQuantity, 2);
    const list = await request('/api/collections?view=completed', { token: info.admin.token });
    assert.equal(list.body.total, 1);
    assert.deepEqual(list.body.data[0].pickup, body.data.pickup);
    const csv = await fetch(fixture.base + '/api/collections/export?view=completed',
      { headers: { authorization: 'Bearer ' + info.admin.token } });
    assert.equal(csv.status, 200);
    assert.match(await csv.text(), /"completed","2","","2","2"/);
    assert.ok((await fixture.state()).bags.every(bag => bag.custodyVersion === 2 && bag.location === 'driver'));
  });

  await t.test('unreadable label is retained on its original action, replay is idempotent', async () => {
    await reset();
    const input = payload(undefined, { reportedQuantity: 2, incompleteIdentification: true });
    const first = await collect(input);
    assert.equal(first.status, 409); assert.equal(first.body.collectionOpen, true);
    const repeat = await collect(input);
    assert.equal(repeat.status, 409); assert.equal(repeat.body.duplicate, true);
    const detail = await request('/api/collections/' + info.collection.id + '/detail', { token: info.admin.token });
    assert.equal(detail.body.data.pickup.reportedQuantity, 2);
    assert.equal(detail.body.data.pickup.outcome, 'review');
    assert.equal(detail.body.data.timeline.filter(e => e.operationId === input.eventId).length, 1);
    assert.equal((await fixture.state()).bags[0].custodyVersion, 2);
  });

  await t.test('service-date totals remain stable across two pages, archived successes and a narrowed export', async () => {
    await reset();
    const serviceDate = '2030-01-04', scheduledTime = new Date('2030-01-03T20:00:00Z');
    const rows = Array.from({ length: 30 }, (_, i) => ({
      type: 'Collection', customerId: 'pagination-fixture-' + i, customerName: 'Paged sample ' + i,
      scheduledTime, driver: info.driverA.id, status: i < 27 ? 'collected' : i === 27 ? 'completed' : 'assigned',
      collectionRequest: { cohortTracked: true, assignedServiceDates: [serviceDate] },
      collectionDetails: { noBagsAvailable: i === 27 },
      ...(i === 0 && { collectionArchive: { archivedAt: new Date(), previousStatus: 'collected' } }),
    }));
    await Delivery.insertMany(rows);
    const args = { token: info.admin.token };
    const summary = await request('/api/collections/summary?serviceDate=' + serviceDate, args);
    assert.equal(summary.status, 200);
    const cohort = summary.body.cohort;
    assert.deepEqual([cohort.completed, cohort.assigned, cohort.noBags, cohort.inProgress], [27, 30, 1, 2]);
    const query = 'view=completed&dateFrom=' + serviceDate + '&dateTo=' + serviceDate;
    const pages = await Promise.all([1, 2].map(page => request('/api/collections?' + query + '&page=' + page, args)));
    assert.deepEqual(pages.map(page => page.body.data.length), [25, 2]);
    assert.ok(pages.every(page => page.body.total === 27));
    const csv = await fetch(fixture.base + '/api/collections/export?' + query, { headers: { authorization: 'Bearer ' + info.admin.token } });
    assert.equal(csv.status, 200);
    assert.equal((await csv.text()).trim().split('\r\n').length - 1, 27);
  });

  await t.test('expired login cannot mutate work; fresh authentication resumes the original action', async () => {
    await reset();
    assert.equal((await collect(payload(), { token: info.driverA.expiredToken })).status, 401);
    assert.equal((await fixture.state()).bags[0].custodyVersion, 1);
    const result = await collect(payload()); assert.equal(result.status, 200, JSON.stringify(result.body));
    const state = await fixture.state(), row = state.deliveries.find(item => String(item._id) === info.collection.id);
    assert.equal(result.body.data.delivery.updatedAt, row.updatedAt.toISOString(), 'The response must carry the committed delivery revision.');
    assert.equal(row.status, 'collected'); assert.equal(row.collectionDetails.collectedAt.toISOString(), info.occurredAt);
    assert.equal(row.proof.photoCapturedAt.toISOString(), info.occurredAt);
    assert.equal(row.fleetProofReceipt?.handsetFix?.observedAt?.toISOString(), info.occurredAt);
    assert.equal(state.bags[0].location, 'driver'); assert.equal(state.bags[0].lifecycleState, 'collected');
    assert.equal(state.bags[0].returnedAt, undefined, 'Collection must not invent warehouse receipt.');
    assert.equal(row.collectionRefund?.status, undefined, 'Collection does not approve a refund.');
  });

  await t.test('photo upload response loss, retries and concurrency preserve one immutable object', async () => {
    await reset();
    await request('/__fixture__/fault', { method: 'POST', body: { method: 'POST', path: '/api/upload/delivery-photo', kind: 'drop-response' } });
    await assert.rejects(upload());
    const retries = await Promise.all([upload(), upload()]);
    assert.ok(retries.every(item => item.status === 200));
    assert.equal(retries[0].body.url, retries[1].body.url);
    const state = await fixture.state(); assert.equal(state.uploadedObjects, 1); assert.equal(state.photoReceipts.length, 1);
    assert.equal((await upload('photo:fixture:original.jpg', info.collection.id, 'different evidence')).status, 409);
    const foreign = await request('/api/upload/delivery-photo', { method: 'POST', body: photoBody(), token: info.driverB.token });
    assert.equal(foreign.status, 403);
    fixture.objects.clear();
    const repair = await upload(); assert.equal(repair.status, 200); assert.equal(repair.body.url, retries[0].body.url);
    assert.equal(fixture.objects.size, 1);
  });

  await t.test('lost completion response and parallel retries preserve one original custody event visible to staff', async () => {
    await reset();
    const image = await upload(); assert.equal(image.status, 200);
    const body = payload(image.body.url);
    await request('/__fixture__/fault', { method: 'POST', body: { method: 'POST', path: `/api/deliveries/${info.collection.id}/collect`, kind: 'drop-response' } });
    await assert.rejects(collect(body));
    const original = (await fixture.state()).deliveries.find(row => String(row._id) === info.collection.id);
    const replies = await Promise.all([collect(body), collect(body)]);
    assert.ok(replies.every(reply => reply.status === 200 && reply.body.duplicate));
    const state = await fixture.state(), row = state.deliveries.find(item => String(item._id) === info.collection.id);
    assert.equal(state.bags[0].history.filter(event => event.eventType === 'collect').length, 1);
    assert.equal(row.timeline.filter(event => event.status === 'collected').length, 1);
    assert.equal(+row.collectionDetails.completionReceipt.receivedAt, +original.collectionDetails.completionReceipt.receivedAt);
    assert.equal(+row.proof.receivedAt, +original.proof.receivedAt);
    assert.equal((await collect({ ...body, photoUrl: 'https://photos.example.invalid/changed.jpg' })).status, 409);
    await assertStaffSeesCollection(state.bags[0], { eventId: `delivery:${info.collection.id}:collect:${info.bagId}`,
      occurredAt: body.occurredAt, acquisition: 'qr', scannedAt: body.proof.bagAcquisitions[0].scannedAt,
      occurredAtSource: 'reported_time' });
  });

  await t.test('an already queued legacy /complete collection reaches the same guarded collection transition', async () => {
    await reset();
    const reply = await request(`/api/deliveries/${info.collection.id}/complete`, { method: 'POST', body: payload() });
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.equal(reply.body.data.delivery.status, 'collected');
    assert.equal((await fixture.state()).bags[0].history.length, 1);
  });

  await t.test('receipt failure rolls back the collection and custody together, then the original retry succeeds', async () => {
    await reset();
    const updateOne = Delivery.updateOne;
    const failure = t.mock.method(Delivery, 'updateOne', function (filter, update, options) {
      if (update.$set?.fleetProofReceipt) throw new Error('Synthetic receipt storage failure');
      return updateOne.call(this, filter, update, options);
    });
    let failed;
    try { failed = await collect(payload()); }
    finally { failure.mock.restore(); }
    assert.equal(failed.status, 500);
    const state = await fixture.state();
    assert.equal(state.bags[0].custodyVersion, 1); assert.equal(state.bags[0].history.length, 0);
    const rolledBack = state.deliveries.find(row => String(row._id) === info.collection.id);
    assert.equal(rolledBack.status, 'assigned');
    assert.equal(rolledBack.fleetProofReceipt, undefined);
    assert.equal(rolledBack.collectionDetails?.completionReceipt, undefined);
    assert.equal(rolledBack.timeline.filter(event => event.status === 'collected').length, 0);
    assert.equal((await collect(payload())).status, 200);
    const retry = await fixture.state();
    const completed = retry.deliveries.find(row => String(row._id) === info.collection.id);
    assert.equal(retry.bags[0].history.filter(event => event.eventType === 'collect').length, 1);
    assert.equal(completed.timeline.filter(event => event.status === 'collected').length, 1);
    assert.equal(completed.fleetProofReceipt.handsetFix.observedAt.toISOString(), info.occurredAt);
  });

  await t.test('unknown bag evidence is durable, visible to staff and keeps the collection open on retry', async () => {
    await reset();
    const body = payload(); body.bagIds = ['BAG-99999']; body.proof.scannedBags = ['BAG-99999'];
    const first = await collect(body); assert.equal(first.status, 409, JSON.stringify(first.body));
    assert.equal(first.body.collectionOpen, true); assert.equal(first.body.bagExceptions.length, 1);
    assert.equal((await collect(body)).status, 409);
    const state = await fixture.state(); assert.equal(state.reviews.length, 1); assert.equal(state.bags.length, 1); assert.equal(state.bags[0].custodyVersion, 1);
    assert.equal(state.deliveries.find(row => String(row._id) === info.collection.id).status, 'assigned');
    const workspace = await request('/api/bag-operations', { token: info.admin.token });
    assert.equal(workspace.status, 200, JSON.stringify(workspace.body));
    assert.equal(workspace.body.data.movementReviews.length, 1);
    const review = workspace.body.data.movementReviews[0];
    const saved = await request('/api/bag-operations/reviews', { method: 'PUT', token: info.admin.token,
      body: { subjectKey: review.subjectKey, status: 'in_review', version: review.version, note: 'Synthetic reviewer checks original tag.', assignedTo: null } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((await fixture.state()).bags[0].custodyVersion, 1);
  });

  await t.test('stale schedule, reassignment and mismatched camera binding cannot close a collection', async () => {
    await reset();
    assert.equal((await collect(payload(undefined, { expectedScheduledTime: new Date().toISOString() }))).status, 409);
    const wrongCamera = payload(); wrongCamera.proof.cameraBinding.actorId = info.driverB.id;
    assert.equal((await collect(wrongCamera)).status, 409);
    await Delivery.updateOne({ _id: info.collection.id }, { $set: { driver: info.driverB.id } });
    assert.equal((await collect(payload())).status, 403);
    assert.equal((await fixture.state()).bags[0].custodyVersion, 1);
  });

  await t.test('explicit no-bag result records an attempt without a pickup or stock mutation', async () => {
    await reset();
    const attempt = { eventId: 'fixture:no-bags:001', noBagsAvailable: true, occurredAt: info.occurredAt, expectedScheduledTime: info.collection.scheduledTime };
    const result = await collect(attempt);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.data.delivery.status, 'completed');
    assert.equal(result.body.data.delivery.collectionDetails.noBagsAvailable, true);
    assert.equal(result.body.data.delivery.collectionDetails.collectedAt, null);
    const original = await Delivery.findById(info.collection.id).lean();
    const repeated = await request('/api/deliveries/' + info.collection.id + '/complete', { method: 'POST', body: attempt });
    assert.equal(repeated.status, 200);
    assert.equal(repeated.body.duplicate, true);
    assert.deepEqual(await Delivery.findById(info.collection.id).lean(), original);
    assert.equal((await fixture.state()).bags[0].custodyVersion, 1);
  });

  await t.test('concurrent follow-up retries preserve the original no-bag visit and its door photo', async () => {
    await reset();
    const originalId = info.collection.id;
    await Delivery.updateOne({ _id: originalId }, { $set: { address: 'Synthetic Court, Unit 1' } });
    const photoUrl = 'https://photos.example.invalid/sample-door.jpg';
    const visit = await collect({ eventId: 'fixture:no-bags:door', noBagsAvailable: true, photoUrl,
      occurredAt: info.occurredAt, expectedScheduledTime: info.collection.scheduledTime });
    assert.equal(visit.status, 200, JSON.stringify(visit.body));
    const staff = { token: info.admin.token };
    const queue = await request('/api/collections?view=no_bags', staff);
    const original = queue.body.data.find(row => row._id === originalId);
    assert.equal(original.collectionDetails.collectedPhotoUrl, photoUrl);
    const today = toBusinessDateKey(new Date());
    const weekday = new Date(today + 'T12:00:00Z').getUTCDay();
    const nextTuesday = addDaysToDateKey(today, (2 - weekday + 7) % 7 || 7);
    const schedule = { ...staff, method: 'POST', body: { eventId: 'fixture:follow-up:door',
      collectionDate: nextTuesday, driverId: info.driverB.id, expectedUpdatedAt: original.updatedAt } };
    const path = '/api/collections/' + originalId + '/follow-up';
    const replies = await Promise.all([request(path, schedule), request(path, schedule)]);
    assert.deepEqual(replies.map(result => result.status).sort(), [200, 201]);
    const childId = replies[0].body.id;
    assert.equal(replies[1].body.id, childId);
    const changed = await request(path, { ...schedule, body: { ...schedule.body, driverId: info.driverA.id } });
    assert.equal(changed.status, 409);
    const refreshed = await request('/api/collections?view=no_bags', staff);
    assert.equal(refreshed.body.noBagsCount, 0);
    const history = await request('/api/collections?view=history', staff);
    const saved = history.body.data.find(row => row._id === originalId);
    assert.equal(saved.collectionDetails.collectedPhotoUrl, photoUrl);
    assert.equal(saved.driver._id, info.driverA.id);
    assert.equal(saved.collectionRequest.followUpId, childId);
    const next = await request('/api/collections/' + childId + '/detail', staff);
    const child = next.body.data;
    assert.equal(child.collectionRequest.previousAttemptId, originalId);
    assert.equal(child.customerId, saved.customerId);
    assert.equal(child.driver._id, info.driverB.id);
    assert.equal(toBusinessDateKey(child.scheduledTime), nextTuesday);
    assert.equal(child.pickup.photoUrl ?? null, null);
    assert.equal((await fixture.state()).bags[0].custodyVersion, 1);
  });

  await t.test('standalone manual return preserves the original clock and one staff-visible custody event after a lost response', async () => {
    await reset();
    const path = `/api/bags/${info.bagId}/return`;
    const body = { eventId: 'fixture:manual-return:001', acquisition: { method: 'manual' },
      occurredAt: info.occurredAt, occurredAtSource: 'manual_entry' };
    await request('/__fixture__/fault', { method: 'POST', body: { method: 'PATCH', path, kind: 'drop-response' } });
    await assert.rejects(request(path, { method: 'PATCH', body }));
    const original = (await fixture.state()).bags[0].history[0];
    const retried = await request(path, { method: 'PATCH', body: { ...body, occurredAt: new Date().toISOString(), occurredAtSource: 'queue_submission' } });
    assert.equal(retried.status, 200, JSON.stringify(retried.body));
    const state = await fixture.state(), bag = state.bags[0];
    assert.equal(bag.location, 'driver'); assert.equal(bag.lifecycleState, 'collected');
    assert.equal(bag.history.length, 1); assert.deepEqual(bag.history[0], original);
    assert.equal(original.acquisition, 'manual'); assert.equal(original.scannedAt, undefined);
    assert.equal(original.occurredAt.toISOString(), info.occurredAt); assert.equal(original.occurredAtSource, 'manual_entry');
    assert.ok(+original.timestamp > +original.occurredAt); assert.equal(bag.returnedAt, undefined);
    const collection = state.deliveries.find(row => String(row._id) === info.collection.id);
    assert.equal(collection.status, 'assigned'); assert.equal(collection.collectionRefund?.status, undefined);
    await assertStaffSeesCollection(bag, { eventId: body.eventId, occurredAt: body.occurredAt,
      acquisition: body.acquisition.method, occurredAtSource: body.occurredAtSource });
  });

  await t.test('standalone unknown-label objects retain manual and QR evidence in one schema-validated review', async () => {
    for (const method of ['manual', 'qr']) {
      await reset();
      const path = '/api/bags/BAG-99999/return';
      const body = { eventId: `fixture:unknown-return:${method}`, acquisition: { method, ...(method === 'qr' && { scannedAt: info.occurredAt }) },
        occurredAt: info.occurredAt, occurredAtSource: method === 'qr' ? 'qr_scan' : 'manual_entry' };
      const first = await request(path, { method: 'PATCH', body });
      assert.equal(first.status, 200, JSON.stringify(first.body)); assert.equal(first.body.bagExceptions.length, 1);
      assert.equal((await request(path, { method: 'PATCH', body })).status, 200);
      const state = await fixture.state(), attempt = state.reviews[0].attempt;
      assert.equal(state.reviews.length, 1); assert.equal(state.bags[0].custodyVersion, 1);
      assert.equal(attempt.acquisition, method); assert.equal(attempt.occurredAt.toISOString(), info.occurredAt);
      assert.equal(attempt.occurredAtSource, body.occurredAtSource);
      assert.equal(attempt.scannedAt?.toISOString(), method === 'qr' ? info.occurredAt : undefined);
      const workspace = await request('/api/bag-operations', { token: info.admin.token });
      assert.equal(workspace.body.data.movementReviews[0].attempt.occurredAtSource, body.occurredAtSource);
    }
  });

  await t.test('legacy status and assignment endpoints preserve open bag tasks and return food exceptions', async () => {
    for (const endpoint of ['status', 'bag-assignment']) for (const bagTask of [true, false]) {
      await reset();
      const row = await Delivery.create({ type: bagTask ? 'Task' : 'Delivery', ...(bagTask && { taskType: 'Bag Collection' }),
        status: 'assigned', driver: info.driverA.id, customerId: 'fixture-legacy-customer', customerName: 'Synthetic Legacy Stop', scheduledTime: new Date() });
      const proof = { photoUrl: 'https://photos.example.invalid/legacy.jpg', timestamp: info.occurredAt,
        ...(bagTask ? { type: 'bag_collection', scannedBags: ['BAG-99999'] } : { returnedBags: ['BAG-99999'] }) };
      const response = await request(`/api/deliveries/${row._id}/${endpoint}`, { method: 'PATCH', body: { status: 'delivered', operationId: `fixture:legacy:${endpoint}:${bagTask}`, proof } });
      assert.equal(response.status, bagTask ? 409 : 200, JSON.stringify(response.body));
      assert.equal(response.body.bagExceptions.length, 1);
      assert.equal((await Delivery.findById(row._id).lean()).status, bagTask ? 'assigned' : 'delivered');
      assert.equal((await fixture.state()).reviews.length, 1);
    }
  });

  await t.test('recorded GPS batches acknowledge only the original owner and never refresh the live position', async () => {
    await reset();
    const points = Array.from({ length: 100 }, (_, i) => ({ clientId: `fixture:point:${i}`, runId: 'fixture:run:001',
      latitude: 25 + i / 10000, longitude: 55, accuracy: 10, recordedAt: new Date(Date.parse(info.occurredAt) - i * 1000).toISOString() }));
    const path = `/api/drivers/${info.driverA.id}/locations`;
    assert.equal((await request(path, { method: 'POST', body: { points }, token: info.driverB.token })).status, 403);
    const first = await request(path, { method: 'POST', body: { points } }); assert.equal(first.status, 200); assert.equal(first.body.data.acknowledgedClientIds.length, 100);
    assert.equal((await request(path, { method: 'POST', body: { points } })).status, 200);
    const state = await fixture.state(); assert.equal(state.locations.length, 100);
    assert.equal(+state.locations.find(row => row.clientId === points[0].clientId).recordedAt, Date.parse(points[0].recordedAt));
    const driver = await User.findById(info.driverA.id).lean(); assert.equal(driver.location?.lastUpdated, undefined);
    const mixed = await request(path, { method: 'POST', body: { points: [{ ...points[0], latitude: 24 }, { ...points[0], clientId: 'fixture:new:point' }] } });
    assert.equal(mixed.status, 200); assert.deepEqual(mixed.body.data.acknowledgedClientIds, ['fixture:new:point']);
    assert.deepEqual(mixed.body.data.conflictingClientIds, [points[0].clientId]);
  });
});
