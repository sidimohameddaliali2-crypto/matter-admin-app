import { collectionScheduledTime, isUsualCollectionDay } from './collectionRequest.js';
import { openCollectionStatuses } from './collectionOperations.js';
import { toBusinessDateKey } from '../utils/businessDate.js';
import { refundError } from './collectionRefund.js';
export function collectionReschedule(record, input, actor, now = new Date()) {
  if (!['admin', 'super_admin', 'dispatcher', 'manager'].includes(actor?.role)) throw refundError('Collection scheduling access denied.', 403);
  if (record.type !== 'Collection' || record.collectionArchive?.archivedAt || !openCollectionStatuses.includes(record.status)) throw refundError('Only an open collection can be rescheduled.', 409);
  if (!input.expectedUpdatedAt || Date.parse(input.expectedUpdatedAt) !== new Date(record.updatedAt).getTime()) throw refundError('This collection changed. Refresh before rescheduling.', 409);
  if (typeof input.reason !== 'string' || !input.reason.trim() || input.reason.trim().length > 1000) throw refundError('Enter a reschedule reason (maximum 1,000 characters).');
  const scheduledTime = collectionScheduledTime(input.collectionDate, now, input.reason);
  const previous = toBusinessDateKey(record.scheduledTime);
  if (previous === input.collectionDate) throw refundError('Choose a different collection date.');
  const actorName = [actor.profile?.firstName, actor.profile?.lastName].filter(Boolean).join(' ') || actor.email;
  return { ...(record.driver && { $addToSet: { 'collectionRequest.assignedServiceDates': { $each: [previous, input.collectionDate] } } }), $set: { scheduledTime, ...(!isUsualCollectionDay(input.collectionDate) && { 'collectionRequest.offScheduleReason': input.reason.trim() }) }, ...(isUsualCollectionDay(input.collectionDate) && { $unset: { 'collectionRequest.offScheduleReason': '' } }), $push: { timeline: { status: 'collection_rescheduled', timestamp: now,
    timestampMeaning: 'recorded_action', actor: { id: String(actor._id), name: actorName },
    oldValues: { scheduledTime: record.scheduledTime, ...(record.collectionRequest?.offScheduleReason && { offScheduleReason: record.collectionRequest.offScheduleReason }) }, newValues: { scheduledTime, ...(!isUsualCollectionDay(input.collectionDate) && { offScheduleReason: input.reason.trim() }) },
    notes: `${isUsualCollectionDay(input.collectionDate) ? 'Collection rescheduled' : 'Collection rescheduled to an extra pickup day'} from ${previous} to ${input.collectionDate} (Dubai) by ${actorName}: ${input.reason.trim()}` } } };
}
