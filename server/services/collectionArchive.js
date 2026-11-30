import { businessDayStart, isDateKey, toBusinessDateKey } from '../utils/businessDate.js';
import { openCollectionStatuses } from './collectionOperations.js';
import { refundError } from './collectionRefund.js';

export function collectionArchiveFilter(before, now = new Date()) {
  if (!isDateKey(before) || before > toBusinessDateKey(now)) throw refundError('Choose today or an earlier cutoff date in Dubai.');
  // Older imports can store ISO text rather than BSON dates. Compare the actual
  // instant in either case; malformed/missing dates must never enter a bulk archive.
  const scheduled = { $convert: { input: '$scheduledTime', to: 'date', onError: null, onNull: null } };
  return { type: 'Collection', 'collectionArchive.archivedAt': null,
    $expr: { $and: [{ $ne: [scheduled, null] }, { $lt: [scheduled, businessDayStart(before)] }] } };
}
export function collectionArchiveUpdate(record, actor, reason, now = new Date()) {
  if (!['admin', 'super_admin'].includes(actor?.role)) throw refundError('Admin access is required.', 403);
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 1000) throw refundError('Enter an archive reason (maximum 1,000 characters).');
  const name = [actor.profile?.firstName, actor.profile?.lastName].filter(Boolean).join(' ') || actor.email;
  return { $set: { collectionArchive: { archivedAt: now, archivedBy: actor._id, archivedByName: name, reason: reason.trim(), previousStatus: record.status }, ...(openCollectionStatuses.includes(record.status) ? { status: 'cancelled' } : {}) }, $push: { timeline: { status: 'collection_archived', timestamp: now, notes: `Archived by ${name}: ${reason.trim()}` } } };
}
