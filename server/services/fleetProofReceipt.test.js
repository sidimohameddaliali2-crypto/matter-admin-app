import assert from 'node:assert/strict';
import test from 'node:test';
import { cameraRequestMatches, fleetProofForReporting, multipartProofTimestamp, primaryProofPhoto } from './fleetProofReceipt.js';
import { recordProofReceipt } from './truckoomVisitRules.js';

const driver = 'a'.repeat(24);
const nextDriver = 'b'.repeat(24);
const handset = { lat: 25.1, lng: 55.1 };
const original = { photoUrl: '/original.jpg', photoCapturedAt: '2026-11-28T04:00:00.000Z', photoSource: 'camera' };
const receiptAt = new Date('2026-11-28T04:01:00.000Z');

function complete(delivery, incoming, { actor = { _id: driver, role: 'driver' }, location, at = receiptAt } = {}) {
  const previousPhoto = primaryProofPhoto(delivery.proof);
  const previousReceipt = delivery.fleetProofReceipt;
  delivery.proof = { ...delivery.proof, ...incoming };
  recordProofReceipt(delivery, incoming, at, { actor, previousPhoto, previousReceipt, handsetLocation: location });
  return fleetProofForReporting(delivery.fleetProofReceipt, delivery.proof);
}

test('a replacement camera proof cannot inherit retained handset coordinates', () => {
  const delivery = { driver };
  assert.deepEqual(complete(delivery, { ...original, location: handset }, { location: handset }), {
    cameraReceiptBound: true, handsetLocationBound: true, completionDriverId: driver,
  });
  const earlierReceipt = delivery.fleetProofReceipt;
  const replacement = { ...original, photoUrl: '/replacement.jpg' };
  assert.deepEqual(complete(delivery, replacement), {
    cameraReceiptBound: true, handsetLocationBound: false, completionDriverId: driver,
  });
  assert.deepEqual(delivery.proof.location, handset);
  assert.equal(fleetProofForReporting(earlierReceipt, delivery.proof), null);
});

test('post-completion reassignment cannot change the server-bound proof actor or rebind an old photo', () => {
  const delivery = { driver };
  complete(delivery, original);
  delivery.driver = nextDriver;
  assert.equal(fleetProofForReporting(delivery.fleetProofReceipt, delivery.proof).completionDriverId, driver);
  assert.equal(complete(delivery, original, { actor: { _id: nextDriver, role: 'driver' } }), null);
  assert.equal(delivery.fleetProofReceipt, null);
});

test('a retry cannot add previously unbound handset coordinates to the same proof', () => {
  const delivery = { driver };
  complete(delivery, original);
  const retry = complete(delivery, { ...original, location: handset }, { location: handset });
  assert.deepEqual(retry, { cameraReceiptBound: true, handsetLocationBound: false, completionDriverId: driver });
});

test('proof edits, upload photos and an actor who is not the assigned driver remain unbound', () => {
  for (const [incoming, actor] of [[original, { _id: driver, role: 'dispatcher' }],
    [original, { _id: nextDriver, role: 'driver' }], [{ ...original, photoSource: 'upload' }, { _id: driver, role: 'driver' }]]) {
    assert.equal(complete({ driver }, incoming, { actor }), null);
  }
  const delivery = { driver };
  complete(delivery, original);
  recordProofReceipt(delivery, { notes: 'An ordinary edit' }, receiptAt);
  assert.equal(fleetProofForReporting(delivery.fleetProofReceipt, delivery.proof).completionDriverId, driver);
  delivery.proof.photoUrl = null;
  recordProofReceipt(delivery, { photoUrl: null }, receiptAt);
  assert.equal(delivery.fleetProofReceipt, null);
});

test('a native shutter fix stays bound to its order, actor, original photograph and coordinates', () => {
  const orderId = 'c'.repeat(24);
  const cameraBinding = {orderId, actorId:driver, capturedAt:original.photoCapturedAt};
  const fix = {version:1, observedAt:'2026-11-28T04:00:03.000Z', accuracyMetres:8};
  const incoming = {...original, timestamp:'2026-11-28T04:00:05.000Z', cameraBinding, location:handset, handsetFix:fix};
  const delivery = {_id:orderId,driver};
  complete(delivery,incoming,{location:handset});
  const read = () => fleetProofForReporting(delivery.fleetProofReceipt,delivery.proof,orderId);
  assert.deepEqual(read().handsetFix,fix);
  assert.equal(fleetProofForReporting(delivery.fleetProofReceipt,delivery.proof,'d'.repeat(24)).handsetFix,undefined);
  assert.equal(fleetProofForReporting(delivery.fleetProofReceipt,{...delivery.proof,location:{...handset,lng:54}},orderId).handsetFix,undefined);
  complete(delivery,incoming,{location:handset});
  assert.deepEqual(read().handsetFix,fix);
  complete(delivery,{...incoming,handsetFix:{...fix,accuracyMetres:2}},{location:handset});
  assert.equal(read().handsetFix,undefined);
  for(const patched of [
    {handsetFix:{...fix,accuracyMetres:0}},
    {handsetFix:{...fix,observedAt:'2026-11-28T03:58:00.000Z'}}, {handsetFix:{...fix,observedAt:'2026-11-28T04:00:04.000Z'},photoCapturedAt:'2026-11-28T04:02:00.000Z'},
    {cameraBinding:{...cameraBinding,actorId:nextDriver}}, {cameraBinding:{...cameraBinding,orderId:nextDriver}},
    {cameraBinding:null}, {photoSource:'upload'}, {handsetFix:{...fix,observedAt:'2026-11-28T04:00:03'}},
    {handsetFix:{...fix,observedAt:'tomorrow'}}, {timestamp:'2026-11-28T04:00:02.000Z'},
    {timestamp:'2026-11-28T04:01:01.000Z'},
  ]) {
    const fresh={_id:orderId,driver};
    complete(fresh,{...incoming,...patched},{location:handset});
    assert.equal(fleetProofForReporting(fresh.fleetProofReceipt,fresh.proof,orderId)?.handsetFix,undefined);
  }
  const legacy={_id:orderId,driver};
  complete(legacy,original);
  complete(legacy,incoming,{location:handset});
  assert.equal(fleetProofForReporting(legacy.fleetProofReceipt,legacy.proof,orderId)?.handsetFix,undefined);
});

test('multipart submission keeps a valid bound device clock and retains receipt time for legacy clients', () => {
  const received = new Date('2026-01-05T03:10:00.000Z');
  const submitted = '2026-01-05T03:01:00.000Z';
  assert.equal(multipartProofTimestamp({cameraBinding:{},timestamp:submitted},received).toISOString(),submitted);
  assert.equal(multipartProofTimestamp({timestamp:submitted},received),received);
  assert.equal(multipartProofTimestamp({cameraBinding:{},timestamp:'2026-01-05T03:01:00'},received),received);
  assert.equal(multipartProofTimestamp({cameraBinding:{},timestamp:'2026-01-05T03:11:00Z'},received),received);
});

test('a coarse valid reading retains its actual uncertainty in the protected receipt', () => {
  const orderId = 'c'.repeat(24), delivery = {_id:orderId,driver};
  const handsetFix = {version:1,observedAt:original.photoCapturedAt,accuracyMetres:200};
  const proof = {...original,timestamp:original.photoCapturedAt,location:handset,handsetFix,
    cameraBinding:{orderId,actorId:driver,capturedAt:original.photoCapturedAt}};
  complete(delivery,proof,{location:handset});
  assert.equal(fleetProofForReporting(delivery.fleetProofReceipt,delivery.proof,orderId).handsetFix.accuracyMetres,200);
  const other = {_id:orderId,driver};
  complete(other,proof,{location:{...handset,lat:26}});
  assert.equal(fleetProofForReporting(other.fleetProofReceipt,other.proof,orderId).handsetFix,undefined);
});

test('an enhanced camera claim cannot inherit another primary URL or multipart image', () => {
  const orderId = 'c'.repeat(24), selected = original.photoUrl;
  const binding = {orderId,actorId:driver,capturedAt:original.photoCapturedAt};
  const incoming = {...original,cameraBinding:binding,images:[selected]};
  assert.equal(cameraRequestMatches(incoming,orderId,driver,[selected]),true);
  assert.equal(cameraRequestMatches(incoming,orderId,driver,['/different.jpg']),false);
  assert.equal(cameraRequestMatches({...incoming,images:['/different.jpg']},orderId,driver),false);
  assert.equal(cameraRequestMatches(incoming,orderId,nextDriver),false);
  assert.equal(cameraRequestMatches(incoming,'d'.repeat(24),driver),false);
  // A legacy multipart file can still complete, but its merged reference
  // cannot create an enhanced receipt without an original in the submission.
  const delivery={_id:orderId,driver,proof:{...original,receivedAt:receiptAt}};
  recordProofReceipt(delivery,{cameraBinding:binding,photoSource:'camera',photoCapturedAt:original.photoCapturedAt},
    receiptAt,{actor:{_id:driver,role:'driver'},handsetLocation:handset});
  assert.equal(fleetProofForReporting(delivery.fleetProofReceipt,delivery.proof,orderId),null);
});
