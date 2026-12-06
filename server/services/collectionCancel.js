import { pickupOutcome } from './collectionPickup.js';
import { openCollectionStatuses } from './collectionOperations.js';
import { refundError } from './collectionRefund.js';

const staffRoles = ['admin', 'super_admin', 'dispatcher', 'manager'];
const nameOf = actor => [actor.profile?.firstName, actor.profile?.lastName].filter(Boolean).join(' ') || actor.email;
function checkRequest(record, input, actor) {
  if (!staffRoles.includes(actor?.role)) throw refundError('Collection scheduling access denied.', 403);
  if (record.type !== 'Collection' || record.collectionArchive?.archivedAt) throw refundError('This pickup is archived. Restore it from Archived first.', 409);
  if (!input.expectedUpdatedAt || Date.parse(input.expectedUpdatedAt) !== new Date(record.updatedAt).getTime()) throw refundError('This pickup changed. Refresh and try again.', 409);
}

export function collectionCancel(record, input, actor, now = new Date()) {
  checkRequest(record, input, actor);
  if (record.status === 'picked_up') throw refundError('The driver has already picked up bags. Record what happened instead.', 409);
  if (!openCollectionStatuses.includes(record.status) || !['to_assign', 'in_progress'].includes(pickupOutcome(record))) throw refundError('Only a pickup that has not happened yet can be cancelled.', 409);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!reason || reason.length > 500) throw refundError('Enter a cancel reason (maximum 500 characters).');
  const actorName = nameOf(actor);
  return {
    $set: { status: 'cancelled', 'collectionRequest.cancellation': { reason, previousStatus: record.status, actor: actor._id, actorName, at: now } },
    $push: { timeline: { status: 'collection_cancelled', timestamp: now, timestampMeaning: 'recorded_action', actor: { id: String(actor._id), name: actorName },
      oldValues: { status: record.status }, newValues: { status: 'cancelled' }, notes: `Pickup cancelled by ${actorName}: ${reason}` } },
  };
}

export function collectionReopen(record, input, actor, now = new Date()) {
  checkRequest(record, input, actor);
  const previousStatus = record.collectionRequest?.cancellation?.previousStatus;
  if (record.status !== 'cancelled' || !openCollectionStatuses.includes(previousStatus)) throw refundError('Only a pickup cancelled from this page can be restored here.', 409);
  const actorName = nameOf(actor);
  return {
    $set: { status: previousStatus },
    $unset: { 'collectionRequest.cancellation': '' },
    $push: { timeline: { status: 'collection_reopened', timestamp: now, timestampMeaning: 'recorded_action', actor: { id: String(actor._id), name: actorName },
      oldValues: { status: 'cancelled', cancelReason: record.collectionRequest.cancellation.reason }, newValues: { status: previousStatus },
      notes: `Cancelled pickup restored by ${actorName}` } },
  };
}
