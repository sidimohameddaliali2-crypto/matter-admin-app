import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import Delivery from '../models/Delivery.js';
import DeliveryPhotoReceipt, { deliveryPhotoReceiptId } from '../models/DeliveryPhotoReceipt.js';
import { completeDriverCollection, normalizeCollectionSubmission } from './driverCollectionCompletion.js';

const orderId = '333333333333333333333333', actorId = '222222222222222222222222';
const capturedAt = '2026-12-04T05:00:00.000Z';
const photoUrl = 'https://example.invalid/original-proof.jpg';
const otherPhoto = 'https://example.invalid/another-proof.jpg';
const cameraProof = () => ({ photoUrl, images: [photoUrl], photoSource: 'camera',
  photoCapturedAt: capturedAt, timestamp: '2026-12-04T05:00:03.000Z',
  cameraBinding: { orderId, actorId, capturedAt } });
const isFault = (status, message) => error => error.statusCode === status && message.test(error.message);

test('a top-level photo cannot overwrite a different camera-bound original, even without images', () => {
  const proof = cameraProof(); delete proof.images;
  assert.throws(() => normalizeCollectionSubmission({ photoUrl: otherPhoto, proof }), isFault(409, /photo references/));
  assert.equal(proof.photoUrl, photoUrl);
  assert.equal(proof.photoCapturedAt, capturedAt);
});

test('all provided image references must identify the original single collection proof', () => {
  for (const proof of [{ ...cameraProof(), images: [otherPhoto] }, { ...cameraProof(), images: [photoUrl, otherPhoto] },
    { images: [photoUrl, otherPhoto] }]) {
    assert.throws(() => normalizeCollectionSubmission({ proof }), isFault(409, /photo references/));
  }
});

test('malformed photo values are rejected before any database action', () => {
  for (const value of [{ photoUrl: {} }, { photoUrl: 'file:///phone/proof.jpg' },
    { proof: { images: photoUrl } }, { proof: { images: [false] } }]) {
    assert.throws(() => normalizeCollectionSubmission(value), isFault(400, /photo|images/));
  }
});

test('one supplied legacy photo reference is accepted without inventing capture evidence', () => {
  for (const input of [{ photoUrl }, { proof: { photoUrl } }, { proof: { images: [photoUrl] } }]) {
    const result = normalizeCollectionSubmission(input);
    assert.equal(result.photoUrl, photoUrl);
    assert.equal(result.proof.photoUrl, photoUrl);
    assert.equal(result.proof.cameraBinding, undefined);
    assert.equal(result.proof.photoCapturedAt, undefined);
  }
  assert.equal(normalizeCollectionSubmission({ noBagsAvailable: true }).photoUrl, undefined);
});

test('matching JSON proof retains its original capture and submission timestamps', () => {
  const proof = cameraProof(), serialized = JSON.stringify(proof);
  const result = normalizeCollectionSubmission({ photoUrl, proof: serialized });
  assert.equal(result.proof.photoCapturedAt, capturedAt);
  assert.equal(result.proof.timestamp, proof.timestamp);
  assert.equal(result.occurredAt, proof.timestamp);
  assert.deepEqual(result.proof.cameraBinding, proof.cameraBinding);
  assert.equal(JSON.stringify(proof), serialized);
});

test('camera order, actor and capture timestamp mismatches fail before opening a transaction', async t => {
  t.mock.method(mongoose.connection, 'transaction', async () => assert.fail('Rejected evidence must not enter a transaction'));
  for (const binding of [{ ...cameraProof().cameraBinding, orderId: actorId },
    { ...cameraProof().cameraBinding, actorId: orderId },
    { ...cameraProof().cameraBinding, capturedAt: '2026-12-04T05:00:01.000Z' }]) {
    await assert.rejects(() => completeDriverCollection(orderId, { photoUrl, proof: { ...cameraProof(), cameraBinding: binding } },
      { _id: actorId, role: 'driver' }), isFault(409, /Camera proof/));
  }
});

test('conflicting explicit bag lists cannot silently replace the original scanned set', () => {
  for (const input of [
    { bagIds: ['BAG-0001'], proof: { scannedBags: ['BAG-0002'] } },
    { bagIds: [], proof: { scannedBags: ['BAG-0001'] } },
    { scannedBags: ['BAG-0001'], proof: { bagIds: ['BAG-0002'] } },
    { bagIds: ['BAG-00077'], scannedBags: ['BAG-0077'] },
  ]) assert.throws(() => normalizeCollectionSubmission(input), isFault(400, /bag lists do not match/));
});

test('matching label sets permit order/separator differences while retaining the original scan strings', () => {
  const proof = { scannedBags: ['BAG_0002', 'BAG_0001'] };
  const result = normalizeCollectionSubmission({ bagIds: ['BAG-0001', 'BAG-0002'], proof });
  assert.deepEqual(result.bagIds, ['BAG-0001', 'BAG-0002']);
  assert.deepEqual(result.proof.scannedBags, proof.scannedBags);
  assert.deepEqual(proof.scannedBags, ['BAG_0002', 'BAG_0001']);
});

test('a missing redundant label field does not reject a legacy submission', () => {
  for (const input of [{ bagIds: ['BAG-0001'] }, { scannedBags: ['BAG-0001'] },
    { proof: { bagIds: ['BAG-0001'] } }, { proof: { scannedBags: ['BAG-0001'] } }]) {
    const result = normalizeCollectionSubmission(input);
    assert.deepEqual(result.bagIds, ['BAG-0001']);
    assert.deepEqual(result.proof.scannedBags, ['BAG-0001']);
  }
});

test('reported quantities and missing labels survive JSON and multipart without changing older submissions', () => {
  for (const input of [{ reportedQuantity: 3, incompleteIdentification: true }, { reportedQuantity: '3', incompleteIdentification: 'true' }]) {
    const result = normalizeCollectionSubmission({ ...input, bagIds: ['BAG-01', 'BAG-02'] });
    assert.equal(result.reportedQuantity, 3);
    assert.equal(result.incompleteIdentification, true);
  }
  assert.equal(normalizeCollectionSubmission({}).reportedQuantity, undefined);
  for (const input of [{ reportedQuantity: 1, bagIds: ['X', 'Y'] }, { reportedQuantity: 2, noBagsAvailable: true },
    { reportedQuantity: -1 }, { reportedQuantity: '1.5' }, { incompleteIdentification: 'unknown' }]) {
    assert.throws(() => normalizeCollectionSubmission(input), error => error.statusCode === 400);
  }
});

test('strict no-bag requires a camera capture from the assigned driver and a confirmed upload for this exact visit', async t => {
  const actor = { _id: actorId, role: 'driver' };
  const photoClientId = 'door:attempt:original';
  const receiptId = deliveryPhotoReceiptId(actorId, photoClientId);
  const url = 'https://example.invalid/proof/original';
  const time = new Date(Date.now() - 10000).toISOString();
  const proof = { ...cameraProof(), timestamp: time, cameraBinding: { orderId, actorId, capturedAt: time },
    photoCapturedAt: time, photoUrl: url, images: [url] };
  const data = { noBagsAvailable: true, eventId: 'attempt-id-001', photoClientId, proof };
  const submit = (overrides, who = actor) => completeDriverCollection(orderId, { ...data, ...overrides }, who, 3);
  const session = {};
  const transaction = t.mock.method(mongoose.connection, 'transaction', task => task(session));
  await assert.rejects(submit({ proof: {} }), isFault(400, /door photo/));
  await assert.rejects(submit({ proof: { photoUrl: url } }), isFault(400, /door photo/));
  await assert.rejects(submit({ proof: { ...proof, photoSource: 'upload' } }), isFault(409, /Camera proof/));
  for (const invalid of [undefined, '', { id: photoClientId }]) {
    await assert.rejects(submit({ photoClientId: invalid }), isFault(400, /photo upload ID/));
  }
  await assert.rejects(submit({ bagAcquisitions: [{ bagId: 'BAG-001' }] }), isFault(400, /bag labels/));
  await assert.rejects(submit({}, { ...actor, role: 'admin' }), isFault(403, /assigned driver/));
  assert.equal(transaction.mock.callCount(), 0);
  const record = { _id: orderId, type: 'Collection', driver: actorId, status: 'assigned', scheduledTime: capturedAt };
  t.mock.method(Delivery, 'findById', () => ({ select() { return this; }, session() { return this; }, lean: async () => record }));
  let confirmed = false;
  t.mock.method(DeliveryPhotoReceipt, 'findOne', filter => {
    assert.deepEqual(filter, { _id: receiptId, clientId: photoClientId, actor: actorId, orderId, url, confirmedAt: { $ne: null } });
    return { select() { return this; }, session(value) { assert.equal(value, session); return this; }, lean: async () => confirmed ? { _id: receiptId } : null };
  });
  const update = t.mock.method(Delivery, 'findOneAndUpdate', async () => record);
  const camera = t.mock.method(Delivery, 'updateOne', async () => ({ matchedCount: 1 }));
  await assert.rejects(submit({}), isFault(409, /upload does not match/));
  assert.equal(update.mock.callCount(), 0);
  confirmed = true;
  const result = await submit({});
  assert.equal(result.duplicate, false);
  const saved = update.mock.calls[0].arguments[1].$set;
  assert.equal(saved['collectionDetails.noBagsAvailable'], true);
  assert.equal(saved.proof.photoUrl, url);
  assert.deepEqual(saved.proof.returnedBags, []);
  assert.deepEqual(saved.proof.scannedBags, []);
  assert.equal(saved['collectionDetails.collectedAt'], null);
  assert.equal(camera.mock.calls[0].arguments[1].$set.fleetProofReceipt.actorId, actorId);
});

test('a door capture without EXIF binds the upload and observed camera interval across replay', async t => {
  const actor = { _id: actorId, role: 'driver' };
  const start = Date.now() - 7200000;
  const iso = time => new Date(time).toISOString();
  const interval = { actorId, orderId, startedAt: iso(start), finishedAt: iso(start + 1250) };
  const data = { noBagsAvailable: true, eventId: 'door-interval-001', photoClientId: 'door-client-001',
    photoUrl, expectedScheduledTime: iso(start - 3600000), occurredAt: interval.finishedAt,
    proof: { photoUrl, photoSource: 'camera', timestamp: interval.finishedAt, cameraCaptureInterval: interval } };
  const submit = (proof = {}, body = {}, contract = 3) => completeDriverCollection(orderId, {
    ...data, ...body, proof: { ...data.proof, ...proof },
  }, actor, contract);
  const transaction = t.mock.method(mongoose.connection, 'transaction', callback => callback({}));
  for (const change of [{ actorId: orderId }, { orderId: actorId }, { startedAt: 'bad' },
    { startedAt: interval.startedAt.slice(0, -1) }, { startedAt: iso(start + 1300) }, { startedAt: iso(start - 60000) }]) {
    await assert.rejects(submit({ cameraCaptureInterval: { ...interval, ...change } }), isFault(409, /interval/));
  }
  for (const change of [{ location: { lat: 1, lng: 2 } }, { handsetFix: {} }, { photoCapturedAt: interval.finishedAt },
    { cameraBinding: cameraProof().cameraBinding }, { timestamp: interval.startedAt }, { photoSource: 'upload' }]) {
    await assert.rejects(submit(change), error => error.statusCode === 409);
  }
  for (const change of [{ expectedScheduledTime: null }, { location: {} }, { occurredAt: iso(start) }]) {
    await assert.rejects(submit({}, change), isFault(409, /interval/));
  }
  await assert.rejects(submit({}, {}, 2), isFault(400, /versioned/));
  assert.equal(transaction.mock.callCount(), 0);
  const record = { _id: orderId, type: 'Collection', driver: actorId, status: 'assigned', scheduledTime: data.expectedScheduledTime };
  t.mock.method(Delivery, 'findById', () => ({ select() { return this; }, session() { return this; }, lean: async () => record }));
  const upload = { contentHash: 'a'.repeat(64), contentType: 'image/jpeg', size: 800 };
  t.mock.method(DeliveryPhotoReceipt, 'findOne', filter => {
    assert.equal(filter._id, deliveryPhotoReceiptId(actorId, data.photoClientId));
    assert.equal(filter.url, photoUrl);
    assert.equal(filter.orderId, orderId);
    assert.equal(filter.actor, actorId);
    return { select() { return this; }, session() { return this; }, lean: async () => upload };
  });
  const update = t.mock.method(Delivery, 'findOneAndUpdate', async () => record);
  t.mock.method(Delivery, 'updateOne', () => assert.fail('An interval must not produce a fleet receipt'));
  const future = iso(Date.now() + 120000);
  await assert.rejects(submit({ cameraCaptureInterval: { ...interval, startedAt: future, finishedAt: future }, timestamp: future },
    { occurredAt: future }), isFault(409, /interval/));
  await assert.rejects(submit({}, { expectedScheduledTime: iso(start + 86400000) }), isFault(409, /rescheduled/));
  for (const [field, value] of [['contentHash', 'invalid'], ['contentType', 'text/plain'], ['size', 0]]) {
    const original = upload[field];
    upload[field] = value;
    await assert.rejects(submit(), isFault(409, /upload/));
    upload[field] = original;
  }
  assert.equal(update.mock.callCount(), 0);
  assert.equal((await submit()).duplicate, false);
  const { $set, $push } = update.mock.calls[0].arguments[1];
  assert.equal($set.proof.photoSource, 'camera');
  assert.equal($set.proof.photoCapturedAt, undefined);
  assert.equal($set.proof.location, undefined);
  assert.equal($set.proof.handsetFix, undefined);
  assert.equal($set.proof.timestamp.toISOString(), interval.finishedAt);
  assert.ok(+$set.proof.receivedAt > Date.parse(interval.finishedAt));
  const receipt = $set['collectionDetails.completionReceipt'];
  assert.equal(receipt.occurredAt.toISOString(), interval.finishedAt);
  assert.deepEqual($push.timeline.newValues.cameraCaptureInterval, interval);
  assert.equal($push.timeline.newValues.photoClientId, data.photoClientId);
  assert.equal($push.timeline.newValues.photoContentHash, undefined);
  Object.assign(record, { status: 'completed', collectionDetails: { completionReceipt: receipt }, timeline: [$push.timeline] });
  assert.equal((await submit()).duplicate, true);
  await assert.rejects(submit({ cameraCaptureInterval: { ...interval, startedAt: iso(start - 100) } }), isFault(409, /different result/));
  record.timeline[0].newValues.photoClientId = 'a-different-upload';
  await assert.rejects(submit(), isFault(409, /matching camera receipt/));
  assert.equal(update.mock.callCount(), 1);
});
