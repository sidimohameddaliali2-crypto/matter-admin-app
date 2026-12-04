// Staging-only policy snapshot from backend PR #259, commit 7408d41.
// Keep the custody/proof behavior aligned with the reviewed mobile PRs.
import { createHash } from 'node:crypto';

const objectId = /^[a-f0-9]{24}$/;
const zonedClock = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function primaryProofPhoto(proof) {
  const photo = proof?.photoUrl || proof?.images?.[0];
  return typeof photo === 'string' && photo.trim() ? photo : null;
}

function handsetFingerprint(location) {
  const { lat, lng } = location || {};
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
    && (lat !== 0 || lng !== 0) ? fingerprint([lat, lng]) : null;
}

function photoFingerprint(proof) {
  const photo = primaryProofPhoto(proof);
  const camera = proof?.photoCapturedAt;
  if (!photo || proof.photoSource !== 'camera' || !camera || !Number.isFinite(+new Date(camera))) return null;
  return fingerprint([photo, new Date(camera).toISOString()]);
}

function originalHandsetFix(input, proof, orderId, actorId, photoSha, handsetSha) {
  const at = zonedClock.test(input?.observedAt) || input?.observedAt instanceof Date ? +new Date(input.observedAt) : NaN;
  const accuracy = input?.accuracyMetres;
  const camera = +new Date(proof.photoCapturedAt);
  const received = +new Date(proof.receivedAt);
  const submitted = proof.timestamp ? +new Date(proof.timestamp) : NaN;
  if (!objectId.test(orderId) || !handsetSha || input?.version !== 1 || !Number.isFinite(at)
      || !Number.isFinite(accuracy) || accuracy <= 0 || !Number.isFinite(received)
      || !Number.isFinite(submitted) || at > submitted || camera > submitted || submitted > received || Math.abs(at - camera) > 60000) return null;
  const observedAt = new Date(at).toISOString();
  const sha256 = fingerprint([orderId, actorId, photoSha, handsetSha, observedAt, accuracy]);
  return {version:1,observedAt,accuracyMetres:accuracy,sha256};
}

// The legacy multipart endpoint timestamps submissions at the server. An
// explicitly bound camera clock can carry the submitting device's own time.
export function multipartProofTimestamp(incoming, receivedAt) {
  const submitted = zonedClock.test(incoming?.timestamp) ? +new Date(incoming.timestamp) : NaN;
  return incoming?.cameraBinding && Number.isFinite(submitted) && submitted <= +receivedAt
    ? new Date(submitted) : receivedAt;
}

export function cameraRequestMatches(incoming, orderId, actorId, otherPhotoReferences = []) {
  const binding = incoming?.cameraBinding;
  if (binding === undefined) return true;
  const selected = primaryProofPhoto(incoming);
  const references = [incoming?.images?.[0], ...otherPhotoReferences].filter(Boolean);
  if (selected && references.some(reference => reference !== selected)) return false;
  return binding != null && objectId.test(orderId) && objectId.test(actorId)
    && binding.orderId === orderId && binding.actorId === actorId
    && incoming.photoSource === 'camera' && zonedClock.test(binding.capturedAt)
    && binding.capturedAt === incoming.photoCapturedAt && Number.isFinite(Date.parse(binding.capturedAt));
}

// The caller supplies the authenticated request actor and the location from
// this write. Existing proof.location is never an input to the receipt.
export function captureFleetProofReceipt(delivery, incoming, assignedDriverId, context) {
  const { actor, previousPhoto, previousReceipt, handsetLocation } = context || {};
  const actorId = String(actor?._id ?? actor?.id ?? '');
  const photo = primaryProofPhoto(delivery.proof);
  const photoCaptureSha256 = photoFingerprint(delivery.proof);
  if (actor?.role !== 'driver' || !objectId.test(actorId) || actorId !== assignedDriverId || !photoCaptureSha256
      || photo !== primaryProofPhoto(incoming)) return null;

  const orderId = String(delivery._id ?? delivery.id ?? '');
  const binding = incoming?.cameraBinding;
  if (!cameraRequestMatches(incoming,orderId,actorId)
      || (binding && +new Date(binding.capturedAt) !== +new Date(delivery.proof.photoCapturedAt))) return null;

  const replay = photo === previousPhoto;
  if (replay && (previousReceipt?.actorId !== actorId || previousReceipt.photoCaptureSha256 !== photoCaptureSha256)) return null;
  const handsetSha256 = handsetFingerprint(handsetLocation);
  const fix = binding && zonedClock.test(incoming.timestamp)
    && +new Date(incoming.timestamp) === +new Date(delivery.proof.timestamp)
    && handsetFingerprint(incoming.location) === handsetSha256 && originalHandsetFix(incoming.handsetFix, delivery.proof, orderId, actorId, photoCaptureSha256, handsetSha256);
  return { actorId, photoCaptureSha256, receivedAt: delivery.proof.receivedAt,
    ...(fix && (!replay || previousReceipt.handsetFix?.sha256 === fix.sha256) && {handsetFix:fix}),
    handsetSha256: replay && previousReceipt.handsetSha256 !== handsetSha256 ? null : handsetSha256 };
}

export function fleetProofForReporting(receipt, proof, deliveryId) {
  const photoCaptureSha256 = photoFingerprint(proof);
  if (!receipt || !photoCaptureSha256 || !objectId.test(receipt.actorId ?? '') || receipt.photoCaptureSha256 !== photoCaptureSha256
      || !receipt.receivedAt || !proof.receivedAt || +new Date(receipt.receivedAt) !== +new Date(proof.receivedAt)) return null;
  const handsetLocationBound = Boolean(receipt.handsetSha256 && receipt.handsetSha256 === handsetFingerprint(proof.location));
  const fix = handsetLocationBound && originalHandsetFix(receipt.handsetFix, proof, String(deliveryId ?? ''),
    receipt.actorId, photoCaptureSha256, receipt.handsetSha256);
  return { cameraReceiptBound: true, completionDriverId: receipt.actorId, handsetLocationBound,
    ...(fix && fix.sha256 === receipt.handsetFix.sha256 && {
      handsetFix:{version:1,observedAt:fix.observedAt,accuracyMetres:fix.accuracyMetres},
    }) };
}
