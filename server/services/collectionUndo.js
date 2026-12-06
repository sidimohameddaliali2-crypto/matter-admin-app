import { refundError } from './collectionRefund.js';

export const undoWindowMs = 30000;
const staffRoles = ['admin', 'super_admin', 'dispatcher', 'manager'];
const labels = { collection_rescheduled: 'day change', collection_cancelled: 'cancel', driver_assigned: 'driver assignment', driver_reassigned: 'driver change' };
const nameOf = actor => [actor.profile?.firstName, actor.profile?.lastName].filter(Boolean).join(' ') || actor.email;

export function collectionUndo(record, input, actor, now = new Date()) {
  if (!staffRoles.includes(actor?.role)) throw refundError('Collection scheduling access denied.', 403);
  if (record.type !== 'Collection' || record.collectionArchive?.archivedAt) throw refundError('This pickup is archived, so the change cannot be undone.', 409);
  if (!input.expectedUpdatedAt || Date.parse(input.expectedUpdatedAt) !== new Date(record.updatedAt).getTime()) {
    throw refundError('This pickup changed again after your change, so Undo would overwrite someone else’s work. Make the change from the pickup instead.', 409);
  }
  const last = record.timeline?.at(-1);
  if (!last || !Object.hasOwn(labels, last.status)) throw refundError('There is no recent change to undo on this pickup.', 409);
  if (String(last.actor?.id) !== String(actor._id)) throw refundError('Only the person who made the change can undo it.', 409);
  if (now - new Date(last.timestamp) > undoWindowMs) throw refundError('The time to undo has passed. Make the change from the pickup instead.', 409);

  const $set = {}, $unset = {};
  const restored = {}, replaced = {};
  if (last.status === 'collection_rescheduled') {
    if (!last.oldValues?.scheduledTime) throw refundError('This day change has no earlier day to go back to.', 409);
    $set.scheduledTime = new Date(last.oldValues.scheduledTime);
    if (last.oldValues.offScheduleReason) $set['collectionRequest.offScheduleReason'] = last.oldValues.offScheduleReason;
    else $unset['collectionRequest.offScheduleReason'] = '';
    Object.assign(restored, { scheduledTime: $set.scheduledTime }, last.oldValues.offScheduleReason && { offScheduleReason: last.oldValues.offScheduleReason });
    replaced.scheduledTime = record.scheduledTime;
  } else if (last.status === 'collection_cancelled') {
    if (record.status !== 'cancelled' || !last.oldValues?.status) throw refundError('This pickup is no longer cancelled.', 409);
    $set.status = last.oldValues.status;
    $unset['collectionRequest.cancellation'] = '';
    restored.status = last.oldValues.status; replaced.status = 'cancelled';
  } else {
    const previous = last.oldValues?.driver?.id || null;
    $set.driver = previous;
    if (!previous && record.status === 'assigned') $set.status = 'pending';
    restored.driver = last.oldValues?.driver || null; replaced.driver = last.newValues?.driver || null;
    if ($set.status) { restored.status = 'pending'; replaced.status = record.status; }
  }
  const actorName = nameOf(actor);
  return {
    $set, ...(Object.keys($unset).length && { $unset }),
    $push: { timeline: { status: 'collection_change_undone', timestamp: now, timestampMeaning: 'recorded_action', actor: { id: String(actor._id), name: actorName },
      oldValues: { ...replaced, changedAt: new Date(last.timestamp) }, newValues: restored, notes: `Undid the ${labels[last.status]} by ${actorName}` } },
  };
}
