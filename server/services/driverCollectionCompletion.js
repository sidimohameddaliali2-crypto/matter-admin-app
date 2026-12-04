import { toBusinessDateKey } from '../utils/businessDate.js';
import { invalidateDriverWorklist } from '../services/driverWorklistSync.js';
import Delivery from '../models/Delivery.js';
import { collectionCompletion, collectionInputFingerprint } from './collectionCompletion.js';
import { withDeliveryHistoryTransaction, recordDeliveryHistoryReporting } from './deliveryHistory.js';
import { recordDeliveryBagMovements, savedCustodyFields, submittedProofFields } from './deliveryBagMovements.js';
import { cameraRequestMatches, multipartProofTimestamp, primaryProofPhoto } from './fleetProofReceipt.js';
import { recordProofReceipt } from './truckoomVisitRules.js';
import { normalizeBagId } from './bagInventoryAudit.js';

const fault = (message, statusCode) => Object.assign(new Error(message), { statusCode });

export function normalizeCollectionSubmission(input) {
  let proof;
  try { proof = typeof input.proof === 'string' ? JSON.parse(input.proof) : input.proof || {}; }
  catch { throw fault('Collection proof must be valid JSON.', 400); }
  if (!proof || typeof proof !== 'object' || Array.isArray(proof)) throw fault('Collection proof must be an object.', 400);


  if (proof.images != null && !Array.isArray(proof.images)) throw fault('Collection proof images must be an array.', 400);
  const photoReferences = [input.photoUrl, proof.photoUrl, ...(proof.images || [])]
    .filter(value => value !== undefined && value !== null && value !== '');
  if (photoReferences.some(value => typeof value !== 'string'
      || !(/^\/uploads\/[\w./%-]+$/.test(value) || /^https:\/\/[^\s]+$/.test(value)))) {
    throw fault('Provide a valid uploaded collection proof photo.', 400);
  }
  if (new Set(photoReferences).size > 1) throw fault('Collection proof photo references do not match. Keep the original evidence.', 409);
  const photoUrl = input.photoUrl || primaryProofPhoto(proof) || undefined;
  const submittedBagLists = [input.bagIds, input.scannedBags, proof.scannedBags, proof.bagIds].filter(value => value != null);
  if (submittedBagLists.some(list => !Array.isArray(list) || list.length > 100
      || list.some(value => typeof value !== 'string' || !value.trim() || value.length > 160))) {
    throw fault('Provide up to 100 valid bag labels.', 400);
  }
  const bagSets = submittedBagLists.map(list => JSON.stringify([...new Set(list.map(normalizeBagId))].sort()));
  if (new Set(bagSets).size > 1) throw fault('Collection bag lists do not match. Keep the original scanned labels.', 400);
  const bagIds = submittedBagLists[0] || [];
  const noBags = input.noBagsAvailable === true || input.noBagsAvailable === 'true';
  if (noBags && (bagIds.length || proof.returnedBags?.length)) throw fault('A no-bag result cannot include collected bag labels.', 400);
  const quantity = typeof input.reportedQuantity === 'string' && /^\d{1,3}$/.test(input.reportedQuantity)
    ? Number(input.reportedQuantity) : input.reportedQuantity;
  const incompleteIdentification = input.incompleteIdentification === 'true' ? true :
    input.incompleteIdentification === 'false' ? false : input.incompleteIdentification;
  const distinctLabels = new Set(bagIds.map(normalizeBagId));
  if (quantity != null && (!Number.isInteger(quantity) || quantity < distinctLabels.size || quantity > 100 ||
      (noBags ? quantity !== 0 : quantity < 1))) throw fault('Reported bag quantity conflicts with the submitted labels or outcome.', 400);
  if (incompleteIdentification != null && typeof incompleteIdentification !== 'boolean')
    throw fault('Incomplete identification must be true or false.', 400);
  if (noBags && incompleteIdentification) throw fault('A no-bag attempt cannot include unreadable labels.', 400);
  return { ...input, reportedQuantity: quantity, incompleteIdentification, eventId: input.eventId || input.operationId, photoUrl,
    occurredAt: input.occurredAt || proof.timestamp, bagIds,
    proof: { ...proof, ...(photoUrl && { photoUrl }), scannedBags: proof.scannedBags || bagIds,
      ...(input.bagAcquisitions && !proof.bagAcquisitions && { bagAcquisitions: input.bagAcquisitions }) } };
}

export async function completeDriverCollection(id, rawInput, actor) {
  const input = normalizeCollectionSubmission(rawInput);
  if (actor.role !== 'driver' && input.bagIds.length) throw fault('Only the collecting driver can record bag custody.', 403);
  if (!cameraRequestMatches(input.proof, String(id), String(actor._id), [input.photoUrl])) throw fault('Camera proof does not match this collection submission.', 409);
  return withDeliveryHistoryTransaction(async (session, enqueue) => {
    const record = await Delivery.findById(id).select('+fleetProofReceipt').session(session).lean();
    if (!record) throw fault('Collection not found.', 404);
    const now = new Date();
    const result = collectionCompletion(record, input, actor, now);
    if (result.duplicate) return { delivery: record, duplicate: true, bagExceptions: [] };
    const eventId = input.eventId || `legacy-collection:${id}`;
    const fingerprint = collectionInputFingerprint(input);
    const review = record.collectionDetails?.syncReview;
    if (review?.eventId === eventId) {
      if (String(review.actor) !== String(actor._id) || review.fingerprint !== fingerprint) throw fault('Collection update ID was already used for different proof. Keep the original evidence.', 409);
      return { delivery: record, duplicate: true, bagExceptions: review.bagExceptions, collectionOpen: true };
    }
    const working = { ...record, proof: { ...savedCustodyFields(record.proof), ...submittedProofFields(input.proof),
      timestamp: multipartProofTimestamp(input.proof, now) } };
    recordProofReceipt(working, input.proof, now, { actor,
      previousPhoto: primaryProofPhoto(record.proof), previousReceipt: record.fleetProofReceipt,
      handsetLocation: input.proof.location, replacedProof: true });
    const bagExceptions = await recordDeliveryBagMovements(working, { ...input, status: result.update.$set.status }, actor, { session, enqueue });
    const acceptedLabels = new Set(working.proof.returnedBags || []);
    const incomplete = input.incompleteIdentification === true || input.reportedQuantity > acceptedLabels.size;
    if (incomplete) bagExceptions.push({ subjectKey: 'collection', action: 'collect', reason: 'Identification incomplete', status: 'needs_review' });
    result.update.$set['collectionDetails.completionReceipt'].serviceDate = toBusinessDateKey(record.scheduledTime);
    const update = bagExceptions.length ? {
      $set: { proof: working.proof,
        'collectionDetails.syncReview': { eventId, fingerprint, actor: actor._id, receivedAt: now, occurredAt: result.update.$set.completedAt, serviceDate: toBusinessDateKey(record.scheduledTime), reportedQuantity: input.reportedQuantity,
          incompleteIdentification: incomplete, submittedLabels: input.bagIds, bagAcquisitions: input.proof.bagAcquisitions, bagExceptions } },
      $push: { timeline: { status: 'collection_review_saved', operationId: eventId, timestamp: now,
        timestampMeaning: 'recorded_action', actor: { id: String(actor._id) },
        newValues: { occurredAt: result.update.$set.completedAt, serviceDate: toBusinessDateKey(record.scheduledTime),
          reportedQuantity: input.reportedQuantity ?? null, incompleteIdentification: incomplete, photoUrl: input.photoUrl,
          submittedLabels: input.bagIds, bagAcquisitions: input.proof.bagAcquisitions, bagExceptions } } },
    } : { ...result.update, $set: { ...result.update.$set, proof: working.proof,
      'collectionDetails.reportedQuantity': result.update.$set['collectionDetails.noBagsAvailable'] ? 0 : input.reportedQuantity ?? null,
      'collectionDetails.validatedLabelCount': result.update.$set['collectionDetails.noBagsAvailable'] ? 0 : acceptedLabels.size || null,
      'collectionDetails.incompleteIdentification': false,
      'collectionDetails.partialReturn': !result.update.$set['collectionDetails.noBagsAvailable'] &&
        input.reportedQuantity != null && record.collectionRequest?.expectedQuantity != null && input.reportedQuantity < record.collectionRequest.expectedQuantity,
      'collectionDetails.bagIds': working.proof.scannedBags || [] },
      $unset: { 'collectionDetails.syncReview': '' } };
    const delivery = await Delivery.findOneAndUpdate({ _id: record._id, updatedAt: record.updatedAt,
      status: record.status, driver: record.driver, 'collectionArchive.archivedAt': null }, update,
    { session, new: true, runValidators: true });
    if (!delivery) throw fault('The collection changed. Refresh your route before retrying.', 409);
    if (working.fleetProofReceipt) {
      const receiptWrite = await Delivery.updateOne({ _id: record._id }, {
        $set: { fleetProofReceipt: working.fleetProofReceipt },
      }, { session, timestamps: false });
      if (receiptWrite.matchedCount !== 1) throw fault('The collection proof could not be confirmed. Keep it and retry.', 409);
    }
    await recordDeliveryHistoryReporting(session, enqueue, [record._id]);
    return { delivery, duplicate: false, bagExceptions, collectionOpen: Boolean(bagExceptions.length) };
  });
}

export async function collectionCompletionResponse(req, res, input) {
  const result = await completeDriverCollection(req.params.id, input, req.user);
  if (!result.duplicate) {
    req.app.get('io')?.emit('delivery:updated', result.delivery);
    invalidateDriverWorklist(req.app.get('io'), result.delivery, 'collection');
  }
  return res.status(result.collectionOpen ? 409 : 200).json({ success: !result.collectionOpen,
    message: result.collectionOpen ? 'Bag evidence saved for review. This collection remains open.'
      : result.delivery.collectionDetails?.noBagsAvailable ? 'No-bag attempt recorded.' : 'Collection recorded.',
    duplicate: result.duplicate, bagExceptions: result.bagExceptions, collectionOpen: Boolean(result.collectionOpen),
    data: { delivery: result.delivery } });
}
