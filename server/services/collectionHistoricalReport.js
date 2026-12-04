import { refundError } from './collectionRefund.js';
import { isDateKey, businessDayStart, toBusinessDateKey } from '../utils/businessDate.js';
export function historicalCollectionUpdate(record, input, driver, actor, now = new Date()) {
  if (!['admin', 'super_admin'].includes(actor?.role)) throw refundError('Admin access is required.', 403);
  if (!isDateKey(input.businessDate) || input.businessDate > toBusinessDateKey(now)) throw refundError('Choose today or an earlier collection date.');
  if (!['collected', 'no_bag'].includes(input.outcome)) throw refundError('Choose collected or no bag outside.');
  if (!driver || driver.role !== 'driver' || driver.isActive === false) throw refundError('Choose a valid driver.');
  if (typeof input.eventId !== 'string' || !/^[\w-]{8,120}$/.test(input.eventId)) throw refundError('A valid report ID is required.');
  if (typeof input.reason !== 'string' || !input.reason.trim() || input.reason.length > 2000) throw refundError('Enter the source/report notes.');
  let source;
  try { if (typeof input.sourceUrl !== 'string' || input.sourceUrl.length > 2000) throw new Error(); source = new URL(input.sourceUrl); } catch { throw refundError('Enter the source sheet URL.'); }
  if (source.protocol !== 'https:' || source.hostname !== 'docs.google.com' || !source.pathname.startsWith('/spreadsheets/d/')) throw refundError('Use a Google Sheets source URL.');
  if (record && (record.type !== 'Collection' || !['pending', 'assigned', 'on_route', 'picked_up', 'failed'].includes(record.status) || record.collectionRefund?.status === 'refunded')) throw refundError('This collection is already closed or refunded. Review its history before changing it.', 409);
  if (record && (typeof input.expectedUpdatedAt !== 'string' || new Date(input.expectedUpdatedAt).getTime() !== new Date(record.updatedAt).getTime())) throw refundError('The collection changed. Refresh before recording it.', 409);
  const hasTime = typeof input.time === 'string' && input.time !== '';
  if (hasTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) throw refundError('Enter a valid Dubai collection time.');
  if (input.outcome === 'collected' && !hasTime) throw refundError('The collection time is required for a successful collection.');
  const occurredAt = hasTime ? new Date(`${input.businessDate}T${input.time}:00+04:00`) : null;
  if (occurredAt && occurredAt > now) throw refundError('The collection time cannot be in the future.');
  if (!input.photoUrl && (input.outcome === 'collected' || typeof input.photoMissingReason !== 'string' || !input.photoMissingReason.trim() || input.photoMissingReason.length > 1000)) throw refundError('Attach the collection photo, or explain the missing photo for a no-bag attempt.');
  const actorName = [actor.profile?.firstName, actor.profile?.lastName].filter(Boolean).join(' ') || actor.email;
  const driverName = [driver.profile?.firstName, driver.profile?.lastName].filter(Boolean).join(' ') || driver.email;
  const dates = [input.businessDate];
  if (record?.driver && record.scheduledTime) dates.push(toBusinessDateKey(record.scheduledTime));
  return { ...(record && { $addToSet: { 'collectionRequest.assignedServiceDates': { $each: [...new Set(dates)] } } }), $set: {
    status: input.outcome === 'collected' ? 'collected' : 'completed', driver: driver._id, scheduledTime: businessDayStart(input.businessDate),
    completedAt: occurredAt,
    'collectionDetails.noBagsAvailable': input.outcome === 'no_bag',
    'collectionDetails.collectedAt': input.outcome === 'collected' ? occurredAt : null,
    ...(input.photoUrl ? { 'collectionDetails.collectedPhotoUrl': input.photoUrl } : {}),
    'collectionDetails.manualReport': { identity: `${record?.customerId || input.customerId}:${input.businessDate}`, eventId: input.eventId, businessDate: input.businessDate, outcome: input.outcome, occurredAt, timePrecision: hasTime ? 'minute' : 'date_only', sourceUrl: source.href, reason: input.reason.trim(), photoMissingReason: input.photoUrl ? null : input.photoMissingReason.trim(), photoSha256: input.photoSha256, recordedAt: now, recordedBy: actor._id, recordedByName: actorName, driverName, previousScheduledTime: record?.scheduledTime, previousDriver: record?.driver, previousStatus: record?.status }
  }, $push: { timeline: { status: input.outcome === 'collected' ? 'collected' : 'completed', timestamp: now, notes: `Admin historical report for ${input.businessDate}${hasTime ? ` ${input.time} Dubai` : ' (time not supplied)'}: ${input.outcome === 'collected' ? 'bag collected' : 'no bag outside'}; driver ${driverName}. ${input.reason.trim()}` } } };
}
