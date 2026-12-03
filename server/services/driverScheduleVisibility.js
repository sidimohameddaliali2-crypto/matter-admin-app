import { openCollectionStatuses } from './collectionOperations.js';

// An unfinished collection keeps its booking date but remains actionable after midnight.
export function driverScheduleFilter(now = new Date(), env = process.env) {
  const offset = Number.parseInt(env.LOCAL_TIMEZONE_OFFSET_MINUTES || '240', 10) * 60000;
  const local = new Date(now.getTime() + offset);
  const start = new Date(Date.parse(`${local.toISOString().slice(0, 10)}T00:00:00Z`) - offset);
  const early = String(env.ENABLE_EARLY_NEXT_DAY || '1') === '1'
    && local.getUTCHours() >= Number.parseInt(env.NEXT_DAY_AVAILABLE_HOUR || '16', 10);
  const end = new Date(start.getTime() + (early ? 2 : 1) * 86400000 - 1);
  return {
    $and: [
      { $or: [{ type: { $ne: 'Collection' } }, { 'collectionArchive.archivedAt': null }] },
      { $or: [
        { scheduledTime: { $gte: start, $lte: end } },
        { type: 'Collection', status: { $in: openCollectionStatuses }, scheduledTime: { $lt: start } }
      ] }
    ]
  };
}
