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
  t.mock.method(DeliveryPhotoReceipt, 'exists', filter => {
    assert.deepEqual(filter, { _id: receiptId, clientId: photoClientId, actor: actorId, orderId, url, confirmedAt: { $ne: null } });
    return { session: async value => { assert.equal(value, session); return confirmed ? { _id: receiptId } : null; } };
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
