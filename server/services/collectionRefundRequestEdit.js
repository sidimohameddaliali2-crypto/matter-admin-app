import { refundError } from './collectionRefund.js';
export const canEditCollectionRefundRequest = user => ['admin', 'super_admin'].includes(user?.role);
export function buildCollectionRefundRequestEdit(record, input, actor, now = new Date()) {
  if (!canEditCollectionRefundRequest(actor)) throw refundError('Admin access is required to edit refund requests.', 403);
  if (record.type !== 'Collection') throw refundError('Choose a bag collection request.', 409);
  if (record.collectionRefund?.status === 'refunded') throw refundError('This refund is already Done. Its request and payment history cannot be changed here.', 409);
  if (!Number.isInteger(input.version) || input.version !== (record.collectionRefund?.version || 0)) throw refundError('This collection or refund changed. Refresh before editing.', 409);
  if (typeof input.refundRequestedAfterCollection !== 'boolean') throw refundError('Choose whether a refund is requested after collection.');
  if (typeof input.reason !== 'string' || !input.reason.trim() || input.reason.trim().length > 1000) throw refundError('Enter a correction reason (maximum 1,000 characters).');
  if (typeof input.eventId !== 'string' || !/^[a-zA-Z0-9:_-]{8,180}$/.test(input.eventId)) throw refundError('A valid edit ID is required.');
  const previous = record.collectionRequest?.refundRequestedAfterCollection;
  if (previous === input.refundRequestedAfterCollection) throw refundError('Choose a different refund-request setting.');
  const actorName = [actor.profile?.firstName, actor.profile?.lastName].filter(Boolean).join(' ') || actor.email;
  return {
    $set: { 'collectionRequest.refundRequestedAfterCollection': input.refundRequestedAfterCollection },
    $inc: { 'collectionRefund.version': 1 },
    $push: { 'collectionRequest.editHistory': { eventId: input.eventId, previousRefundRequested: typeof previous === 'boolean' ? previous : null, refundRequested: input.refundRequestedAfterCollection, reason: input.reason.trim(), actor: actor._id, actorName, timestamp: now } }
  };
}
