import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import BagReviewCase from '../models/BagReviewCase.js';
import { normalizeBagId } from './bagInventoryAudit.js';

export const isReviewableBagFailure = error => [404, 409].includes(error?.statusCode);

export function movementReviewIdentity(bagId, command, actor) {
  return createHash('sha256').update(JSON.stringify([
    normalizeBagId(bagId), String(actor?._id || ''), command.action,
    command.eventId, String(command.deliveryId || ''), command.customerId || '', command.reviewOperationId || 'legacy',
  ])).digest('hex');
}

export function movementReviewReceipt(review) {
  return { subjectKey: review.subjectKey, bagId: review.bagId,
    action: review.attempt.action, reason: review.attempt.reason, status: 'needs_review' };
}

export async function findBagMovementReview(bagId, command, actor, { session } = {}) {
  const subjectKey = `movement:${movementReviewIdentity(bagId, command, actor)}`;
  const review = await BagReviewCase.findOne({ subjectKey }).session(session || null).lean();
  return review ? movementReviewReceipt(review) : null;
}


export async function recordBagMovementReview(bagId, command, actor, error, { session } = {}) {
  const identity = movementReviewIdentity(bagId, command, actor);
  const subjectKey = `movement:${identity}`;
  const now = new Date();
  const validDate = value => value && Number.isFinite(+new Date(value)) ? new Date(value) : undefined;
  const review = await BagReviewCase.findOneAndUpdate({ _id: new mongoose.Types.ObjectId(identity.slice(0, 24)) }, {
    $setOnInsert: { subjectKey, bagId: normalizeBagId(bagId), kind: 'movement_exception', status: 'open', version: 1,
      attempt: { eventId: command.eventId, operationId: command.reviewOperationId || 'legacy', action: command.action, actor: actor._id,
        driver: actor.role === 'driver' ? actor._id : undefined, delivery: command.deliveryId || undefined,
        customerId: command.customerId, scanCode: command.scanCode || normalizeBagId(bagId),
        acquisition: command.acquisition || 'unknown', scannedAt: validDate(command.scannedAt),
        occurredAt: validDate(command.occurredAt),
        occurredAtSource: command.occurredAtSource || (command.occurredAt ? 'reported_time' : 'server_received'),
        receivedAt: now, reason: error.message,
        photoUrl: command.proofPhotoUrl },
      history: [{ status: 'open', note: error.message, actor: actor._id, timestamp: now }] },
  }, { upsert: true, new: true, runValidators: true, session, timestamps: false }).lean();
  return movementReviewReceipt(review);
}
