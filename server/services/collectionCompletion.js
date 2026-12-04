import { openCollectionStatuses } from './collectionOperations.js';
import { refundError } from './collectionRefund.js';
import { effectivePermissions } from '../models/User.js';
import { createHash } from 'node:crypto';

export function collectionInputFingerprint(input) {
  const ordered = value => Array.isArray(value) ? value.map(ordered)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value;
  return createHash('sha256').update(JSON.stringify(ordered({
    noBagsAvailable: input.noBagsAvailable === true || input.noBagsAvailable === 'true',
    photoUrl: input.photoUrl || null, occurredAt: input.occurredAt || null,
    expectedScheduledTime: input.expectedScheduledTime || null, notes: input.notes || '',
    ...(input.reportedQuantity != null && { reportedQuantity: input.reportedQuantity }),
    ...(input.incompleteIdentification != null && { incompleteIdentification: input.incompleteIdentification }),
    bagIds: input.bagIds || [], proof: input.proof || null,
  }))).digest('hex');
}

export function collectionCompletion(record, input, actor, now = new Date()) {
  if (record.type !== 'Collection') throw refundError('This request is not a collection.');
  if (!['driver', 'admin', 'super_admin', 'dispatcher'].includes(actor?.role)) throw refundError('Collection access denied.', 403);
  if (!effectivePermissions(actor).deliveries) throw refundError('Collection access denied.', 403);
  const actorId = String(actor._id);
  if (actor.role === 'driver' && String(record.driver?._id || record.driver || '') !== actorId) throw refundError('This collection is not assigned to you. Refresh your route.', 403);
  const noBags = input.noBagsAvailable === true || input.noBagsAvailable === 'true';
  const eventId = input.eventId || `legacy-collection:${record._id}`;
  if (typeof eventId !== 'string' || !/^[a-zA-Z0-9:_-]{8,180}$/.test(eventId)) throw refundError('A valid collection update ID is required.');
  const receipt = record.collectionDetails?.completionReceipt;
  if (receipt?.eventId === eventId) {
    if (String(receipt.actor) !== actorId || receipt.noBagsAvailable !== noBags
      || receipt.fingerprint && receipt.fingerprint !== collectionInputFingerprint(input)) throw refundError('Collection update ID was already used for a different result.', 409);
    return { duplicate: true };
  }
  if (record.collectionArchive?.archivedAt || !openCollectionStatuses.includes(record.status)) throw refundError('This collection is closed or archived. Refresh your route.', 409);
  if (input.expectedScheduledTime !== undefined && Date.parse(input.expectedScheduledTime) !== new Date(record.scheduledTime).getTime()) throw refundError('This collection was rescheduled while your result was waiting to sync. Keep the proof and ask dispatch to review it.', 409);
  const photoUrl = typeof input.photoUrl === 'string' ? input.photoUrl.trim() : '';
  if (photoUrl && !(/^\/uploads\/[\w./%-]+$/.test(photoUrl) || /^https:\/\/[^\s]+$/.test(photoUrl))) throw refundError('Upload a valid collection proof photo.');
  if (!noBags && !photoUrl) throw refundError('A proof photo is required for collected bags.');
  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : now;
  if (!Number.isFinite(occurredAt.getTime()) || occurredAt > new Date(now.getTime() + 5 * 60000) || (record.createdAt && occurredAt < new Date(new Date(record.createdAt).getTime() - 5 * 60000))) throw refundError('The collection attempt time is invalid.');
  const status = noBags ? 'completed' : 'collected';
  const actorName = [actor.profile?.firstName, actor.profile?.lastName].filter(Boolean).join(' ') || actor.email;
  const note = typeof input.notes === 'string' ? input.notes.trim().slice(0, 2000) : '';
  return { duplicate: false, update: {
    $set: { status, completedAt: occurredAt, 'collectionDetails.attemptedAt': occurredAt,
      'collectionDetails.collectedAt': noBags ? null : occurredAt,
      'collectionDetails.noBagsAvailable': noBags,
      ...(photoUrl ? { 'collectionDetails.collectedPhotoUrl': photoUrl } : {}),
      'collectionDetails.completionReceipt': { eventId, actor: actor._id, actorName, noBagsAvailable: noBags, occurredAt, receivedAt: now, fingerprint: collectionInputFingerprint(input) } },
    $push: { timeline: { status, timestamp: now, timestampMeaning: 'recorded_action', actor: { id: actorId, name: actorName }, operationId: eventId,
      oldValues: { status: record.status }, newValues: { status, noBagsAvailable: noBags, attemptedAt: occurredAt },
      notes: `${noBags ? 'No bag outside' : 'Bag collected'} by ${actorName}. Attempt: ${occurredAt.toISOString()}.${note ? ` ${note}` : ''}` } }
  } };
}
