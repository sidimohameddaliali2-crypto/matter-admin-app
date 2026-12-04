import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toBusinessDateKey } from '../utils/businessDate.js';
import { invalidateDriverWorklist } from '../services/driverWorklistSync.js';
import Delivery from '../models/Delivery.js';
import DeliveryPhotoReceipt, { deliveryPhotoReceiptId } from '../models/DeliveryPhotoReceipt.js';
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

function doorCaptureInterval(input, id, actor) {
  const { proof } = input;
  const interval = proof.cameraCaptureInterval;
  const zoned = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
  const clock = value => typeof value === 'string' && zoned.test(value) ? Date.parse(value) : NaN;
  const start = clock(interval?.startedAt), finish = clock(interval?.finishedAt);
  if (!interval || interval.orderId !== String(id) || interval.actorId !== String(actor._id) ||
      proof.photoSource !== 'camera' || proof.cameraBinding !== undefined || proof.photoCapturedAt !== undefined ||
      proof.location !== undefined || proof.handsetFix !== undefined || input.location !== undefined ||
      !input.eventId || !Number.isFinite(clock(input.expectedScheduledTime)) ||
      !Number.isFinite(start) || !Number.isFinite(finish) || finish < start || finish - start > 60000 ||
      finish > Date.now() + 60000 || proof.timestamp !== interval.finishedAt || input.occurredAt !== interval.finishedAt) {
    throw fault('The door photo capture interval does not match this driver, collection and attempt.', 409);
  }
  return { orderId: interval.orderId, actorId: interval.actorId, startedAt: interval.startedAt, finishedAt: interval.finishedAt };
}

async function multipartDigest(path) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  return hash.digest('hex');
}

function replaceMultipartUrl(input, url) {
  return { ...input, photoUrl: url, proof: { ...input.proof, photoUrl: url,
    ...(input.proof.images && { images: input.proof.images.map(image => image === input.photoUrl ? url : image) }) } };
}

async function multipartFingerprint(record, input, actor, digest) {
  const eventId = input.eventId || `legacy-collection:${record._id}`;
  const details = record.collectionDetails;
  const receipt = details?.completionReceipt?.eventId === eventId ? details.completionReceipt : details?.syncReview;
  if (receipt?.eventId !== eventId || receipt.fingerprint?.startsWith('multipart:')) {
    return 'multipart:' + collectionInputFingerprint(replaceMultipartUrl(input, digest));
  }
  if (String(receipt.actor) !== String(actor._id) ||
      (actor.role === 'driver' && String(record.driver) !== String(actor._id))) {
    throw fault('Collection update ID was already used by another driver.', 409);
  }
  const originalUrl = receipt === details.completionReceipt ? details.collectedPhotoUrl :
    record.timeline?.find(entry => entry.operationId === eventId && entry.status === 'collection_review_saved')?.newValues?.photoUrl;
  const file = /^\/uploads\/(proofImages?-\d+-\d+(?:\.[\w.%-]*)?)$/.exec(originalUrl);
  if (!file) throw fault('The original collection photo cannot be matched. Keep its evidence.', 409);
  const stored = join(fileURLToPath(new URL('../uploads/', import.meta.url)), file[1]);
  let originalDigest;
  try { originalDigest = await multipartDigest(stored); }
  catch { throw fault('The original collection photo is unavailable for comparison. Keep its evidence.', 409); }
  if (originalDigest !== digest) {
    throw fault('Collection update ID was already used for different photo evidence.', 409);
  }
  return collectionInputFingerprint(replaceMultipartUrl(input, originalUrl));
}

export async function completeDriverCollection(id, rawInput, actor, contract, uploadedFile) {
  const input = normalizeCollectionSubmission(rawInput);
  if (actor.role !== 'driver' && input.bagIds.length) throw fault('Only the collecting driver can record bag custody.', 403);
  if (!cameraRequestMatches(input.proof, String(id), String(actor._id), [input.photoUrl])) throw fault('Camera proof does not match this collection submission.', 409);
  const noBags = input.noBagsAvailable === true || input.noBagsAvailable === 'true';
  const strictNoBags = contract === 3 && noBags;
  let uploadId, interval;
  if (input.proof.cameraCaptureInterval !== undefined) {
    if (!strictNoBags) throw fault('Door capture intervals require the versioned no-bag submission.', 400);
    interval = doorCaptureInterval(input, id, actor);
  }
  if (strictNoBags) {
    if (actor.role !== 'driver') throw fault('The assigned driver must record this camera attempt.', 403);
    if (!input.photoUrl || (!input.proof.cameraBinding && !interval)) throw fault('Take a door photo with the camera before recording no bags.', 400);
    uploadId = deliveryPhotoReceiptId(actor._id, input.photoClientId);
    if (input.proof.bagId || input.bagId || input.proof.bagAcquisitions?.length || input.bagAcquisitions?.length) {
      throw fault('A no-bag attempt cannot include collected bag labels.', 400);
    }
  }
  const uploadDigest = uploadedFile && await multipartDigest(uploadedFile.path);
  return withDeliveryHistoryTransaction(async (session, enqueue) => {
    const record = await Delivery.findById(id).select('+fleetProofReceipt').session(session).lean();
    if (!record) throw fault('Collection not found.', 404);
    const fingerprint = uploadDigest ? await multipartFingerprint(record, input, actor, uploadDigest) : collectionInputFingerprint(input);
    const now = new Date();
    const result = collectionCompletion(record, input, actor, now, fingerprint);
    let upload;
    if (strictNoBags) {
      upload = await DeliveryPhotoReceipt.findOne({
        _id: uploadId, clientId: input.photoClientId, actor: actor._id, orderId: id, url: input.photoUrl, confirmedAt: { $ne: null },
      }).select('contentHash contentType size').session(session).lean();
      if (!upload || (interval && (!/^[a-f0-9]{64}$/.test(upload.contentHash) || !/^image\//.test(upload.contentType) ||
          !Number.isSafeInteger(upload.size) || upload.size < 1))) throw fault('The door photo upload does not match this driver and collection.', 409);
    }
    if (result.duplicate) {
      if (strictNoBags) {
        const originalCapture = interval && record.timeline?.find(event => event.operationId === input.eventId)?.newValues;
        const matches = interval ? originalCapture?.photoClientId === input.photoClientId &&
          originalCapture?.cameraCaptureInterval?.startedAt === interval.startedAt && originalCapture?.cameraCaptureInterval?.finishedAt === interval.finishedAt : record.fleetProofReceipt;
        if (!record.collectionDetails.completionReceipt.fingerprint || !matches) {
          throw fault('The original attempt has no matching camera receipt. Keep its original evidence.', 409);
        }
      }
      return { delivery: record, duplicate: true, bagExceptions: [] };
    }
    if (noBags && (record.collectionDetails?.syncReview?.eventId || record.proof?.returnedBags?.length)) {
      throw fault('This collection already has pickup evidence. Review it before recording another outcome.', 409);
    }
    if (interval) {
      if (record.createdAt && Date.parse(interval.startedAt) < +new Date(record.createdAt) - 5 * 60000) {
        throw fault('The door capture predates this collection.', 409);
      }
      Object.assign(result.update.$push.timeline.newValues, {
        cameraCaptureInterval: interval, photoClientId: input.photoClientId,
      });
    }
    const eventId = input.eventId || `legacy-collection:${id}`;
    const review = record.collectionDetails?.syncReview;
    if (review?.eventId === eventId) {
      if (String(review.actor) !== String(actor._id) || review.fingerprint !== fingerprint) throw fault('Collection update ID was already used for different proof. Keep the original evidence.', 409);
      return { delivery: record, duplicate: true, bagExceptions: review.bagExceptions, collectionOpen: true };
    }
    const working = { ...record, proof: { ...savedCustodyFields(record.proof), ...submittedProofFields(input.proof),
      timestamp: interval ? new Date(interval.finishedAt) : multipartProofTimestamp(input.proof, now) } };
    recordProofReceipt(working, input.proof, now, { actor,
      previousPhoto: primaryProofPhoto(record.proof), previousReceipt: record.fleetProofReceipt,
      handsetLocation: input.proof.location, replacedProof: true });
    if (interval) delete working.proof.cameraCaptureInterval;
    if (strictNoBags && !interval && !working.fleetProofReceipt) throw fault('The camera capture could not be bound to this attempt.', 409);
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

export async function collectionCompletionResponse(req, res, input, contract, uploadedFile) {
  let result;
  try {
    result = await completeDriverCollection(req.params.id, input, req.user, contract, uploadedFile);
  } catch (error) {
    if (uploadedFile && error.statusCode >= 400 && error.statusCode < 500) await unlink(uploadedFile.path).catch(() => {});
    throw error;
  }
  if (uploadedFile && result.duplicate) await unlink(uploadedFile.path).catch(() => {});
  if (!result.duplicate) {
    req.app.get('io')?.emit('delivery:updated', result.delivery);
    invalidateDriverWorklist(req.app.get('io'), result.delivery, 'collection');
  }
  return res.status(result.collectionOpen ? 409 : 200).json({ success: !result.collectionOpen,
    message: result.collectionOpen ? 'Bag evidence saved for review. This collection remains open.'
      : result.delivery.collectionDetails?.noBagsAvailable ? 'No-bag attempt recorded.' : 'Collection recorded.',
    duplicate: result.duplicate, bagExceptions: result.bagExceptions, collectionOpen: Boolean(result.collectionOpen),
    data: { delivery: result.duplicate ? Delivery.hydrate(result.delivery) : result.delivery } });
}
