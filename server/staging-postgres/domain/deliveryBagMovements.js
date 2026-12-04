// Staging-only policy snapshot from backend PR #259, commit 7408d41.
// Keep the custody/proof behavior aligned with the reviewed mobile PRs.
import { acquisitionForProof } from './arrivalSourceEvidence.js';
import { bagEventId } from './bagEventIdentity.js';
import { normalizeBagId } from './bagInventoryAudit.js';

function labelList(...fields) {
  return [...new Set(fields.flat().filter(value => typeof value === 'string' && value.trim()).map(normalizeBagId))];
}

// Persist only well-formed receipts bound to this order and label. Older builds
// also send verified=true for typed input; that field does not establish a scan.
function acquisitionForLabel(proof, bagId, orderId, incoming) {
  // qrSkipped describes the outgoing bag. An incoming collection can still
  // have its own camera receipt at the same food stop.
  const input = incoming && proof.qrSkipped ? {...proof,qrSkipped:false} : proof;
  return acquisitionForProof(input,bagId,orderId);
}

export function cleanBagProof(proof, orderId) {
  if (!proof || !Object.hasOwn(proof, 'bagAcquisitions')) return proof;
  const labels = labelList((Array.isArray(proof.bagAcquisitions) ? proof.bagAcquisitions : []).map(row => row?.bagId));
  const bagAcquisitions = [];
  const incoming = new Set(labelList(proof.returnedBags,proof.scannedBags));
  for (const bagId of labels) {
    const evidence = acquisitionForLabel(proof, bagId, orderId, incoming.has(bagId));
    if (evidence) bagAcquisitions.push({orderId:String(orderId),bagId,method:evidence.acquisition,...(evidence.scannedAt && {scannedAt:evidence.scannedAt})});
  }
  return {...proof, bagAcquisitions};
}

export function isBagCollection(delivery, proof) {
  return delivery.type === 'Collection' || (delivery.type === 'Task' && (delivery.taskType === 'Bag Collection' || proof?.type === 'bag_collection'));
}

export function previousCompletedBagProof(delivery) {
  if (!['delivered','completed','collected'].includes(delivery.status)) return null;
  return delivery.proof?.toObject?.() || (delivery.proof && {...delivery.proof}) || null;
}


export async function recordDeliveryBagMovements(delivery, payload, user, previousProof = null, { moveBag, recordBagException }) {
  const exceptions = [];
  if (!['delivered','completed','collected'].includes(payload.status)) return exceptions;
  const proof = payload.proof?.toObject?.() || payload.proof || {};
  const collection = isBagCollection(delivery, proof);
  const outgoing = collection ? [] : labelList(payload.bagIds, proof.bagIds, payload.bagId, proof.bagId);
  const incoming = labelList(proof.returnedBags, ...(collection ? [proof.scannedBags, payload.bagIds, proof.bagIds, payload.bagId, proof.bagId] : []));
  // A photo records the visit, not a physical collection. Keep the stop open
  // and preserve one durable exception when no incoming label was supplied.
  if (collection && !incoming.length) {
    exceptions.push(await recordBagException('', {
      action:'collect', eventId:bagEventId(`delivery:${delivery._id}:collect:`, ''),
      deliveryId:String(delivery._id),
    }, user, 'Scan the collected bag labels before completing this collection. The photo is saved for review.'));
  }
  const overlap = new Set(outgoing.filter(code => incoming.includes(code)));
  const accepted = {deliver:[], collect:[]};
  const cameraCodes = [];
  const acceptedReceipts = [];
  let firstAssignment;
  for (const [action, codes] of [['deliver',outgoing], ['collect',incoming]]) {
    for (const bagId of codes) {
      const acquisition = acquisitionForLabel(proof, bagId, delivery._id, action === 'collect');
      const command = {action,eventId:bagEventId(`delivery:${delivery._id}:${action}:`,bagId), ...acquisition,
        physicalScan:acquisition?.acquisition === 'qr',scanCode:bagId,occurredAt:acquisition?.scannedAt || proof.timestamp || payload.capturedAt,
        note:`${action} at delivery ${delivery._id}`,deliveryId:String(delivery._id),customerId:delivery.customerId};
      if (overlap.has(bagId)) {
        if (action === 'deliver') exceptions.push(await recordBagException(bagId,command,user,'A bag was reported as both delivered and collected at the same stop.'));
        continue;
      }
      if (user.role !== 'driver') {
        exceptions.push(await recordBagException(bagId,command,user,'Customer bag custody requires the assigned driver’s handover evidence.'));
        continue;
      }
      try {
        const result = await moveBag(bagId, command, user);
        const acceptedId = normalizeBagId(result.bag.bagId);
        accepted[action].push(acceptedId);
        // A replay returns the original movement, which may predate scan provenance.
        const event = result.bag.history?.find(entry => entry.eventId === command.eventId);
        if (action === 'deliver' && !firstAssignment) firstAssignment = {bagId:acceptedId,assignedAt:event?.timestamp || result.bag.assignedTo?.assignmentTime,assignedBy:user._id,status:'delivered'};
        if (event?.physicalScan === true && event.acquisition === 'qr' && event.scannedAt) {
          cameraCodes.push(acceptedId);
          acceptedReceipts.push({orderId:String(delivery._id),bagId:acceptedId,method:'qr',scannedAt:event.scannedAt});
        }
      } catch (error) {
        if (!error.bagException) throw error;
        exceptions.push(error.bagException);
      }
    }
  }
  if (firstAssignment && !['delivered','returned'].includes(delivery.bagAssignment?.status)) {
    // A receipt can arrive after the bag movement but before a failed food
    // save is retried. Keep that later warehouse acknowledgement authoritative.
    const receipt = delivery.bagReturnReceipts?.find(entry => normalizeBagId(entry.bagId) === firstAssignment.bagId);
    delivery.bagAssignment = receipt ? {...firstAssignment,status:'returned',returnedAt:receipt.receivedAt} : firstAssignment;
  }
  const expected = collection ? incoming : outgoing;
  const bagVerified = expected.length > 0 && expected.every(code => cameraCodes.includes(code));
  // This service owns bag evidence only. Preserve photo and tracking fields
  // already validated and persisted by the completion route.
  const safeProof = {};
  for (const field of ['verified','type','deliveryMethod','qrSkipped','notes','bagAcquisitions']) {
    if (proof[field] !== undefined) safeProof[field] = proof[field];
  }
  if (outgoing.length || incoming.length || proof.verified === true || proof.notes === 'Delivery verified with QR code' || ['qr_verified','bag_collection_qr'].includes(proof.deliveryMethod) || proof.type === 'qr_and_photo') {
    safeProof.verified = bagVerified;
    if (!bagVerified && safeProof.notes === 'Delivery verified with QR code') safeProof.notes = 'Delivery reported without a verified bag handover.';
    if (!bagVerified && ['qr_verified','bag_collection_qr'].includes(safeProof.deliveryMethod)) safeProof.deliveryMethod = 'bag_reported';
    if (!bagVerified && safeProof.type === 'qr_and_photo') safeProof.type = 'bag_reported';
  }
  const saved = previousProof || {};
  const priorOutgoing = labelList(saved.bagId,saved.bagIds);
  const delivered = labelList(priorOutgoing,accepted.deliver);
  const collected = labelList(saved.returnedBags,accepted.collect);
  // Completion retries may contain just a status or an additional label. Keep
  // previously saved evidence without using it to authorize a new movement.
  const receipts = new Map((saved.bagAcquisitions || []).map(entry=>[normalizeBagId(entry.bagId),entry]));
  for (const entry of safeProof.bagAcquisitions || []) if (!receipts.has(normalizeBagId(entry.bagId))) receipts.set(normalizeBagId(entry.bagId),entry);
  // A fresh camera handover supersedes earlier reported input on the delivery.
  // The original manual attempt remains independently available in its review.
  for (const receipt of acceptedReceipts) receipts.set(receipt.bagId,receipt);
  if (receipts.size || safeProof.bagAcquisitions) safeProof.bagAcquisitions = [...receipts.values()];
  const previouslyAccepted = new Set(collection ? labelList(saved.scannedBags,saved.returnedBags) : priorOutgoing);
  const savedScans = new Set(saved.bagScanCodes || []);
  const olderRejectedAttempt = exceptions.length > 0 && !accepted.deliver.length && !accepted.collect.length
    && saved.verified === true && expected.length > 0 && expected.every(code =>
      previouslyAccepted.has(code) && savedScans.has(code) && receipts.get(code)?.method === 'qr');
  if (previousProof && ((!outgoing.length && !incoming.length) || olderRejectedAttempt)) {
    for (const field of ['verified','type','deliveryMethod','qrSkipped']) {
      if (saved[field] !== undefined || olderRejectedAttempt) safeProof[field] = saved[field];
    }
    if (olderRejectedAttempt) safeProof.notes = saved.notes;
  }
  delivery.proof = {...(delivery.proof?.toObject?.() || delivery.proof || {}),...safeProof,
    bagId:delivered[0],bagIds:delivered,bagScanCodes:labelList(saved.bagScanCodes,cameraCodes),
    returnedBags:collected,scannedBags:collection ? labelList(saved.scannedBags,accepted.collect) : saved.scannedBags};
  return exceptions;
}
