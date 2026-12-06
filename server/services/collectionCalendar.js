import { pickupOutcome } from './collectionPickup.js';
import { isUsualCollectionDay } from './collectionRequest.js';
import { addDaysToDateKey, businessDayStart, isDateKey, toBusinessDateKey } from '../utils/businessDate.js';

export const maxCalendarDays = 62;
export const calendarFields = 'status driver scheduledTime collectionDetails.syncReview.eventId collectionDetails.noBagsAvailable collectionDetails.partialReturn collectionArchive.archivedAt collectionRequest.followUpId';

export function calendarDays(query = {}) {
  const fail = message => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  const { from, to } = query;
  if (!isDateKey(from) || !isDateKey(to)) fail('Choose a valid date range.');
  if (from > to) fail('End date must be on or after start date.');
  const days = [];
  for (let day = from; day <= to; day = addDaysToDateKey(day, 1)) {
    days.push(day);
    if (days.length > maxCalendarDays) fail(`Choose ${maxCalendarDays} days or fewer.`);
  }
  return days;
}

export function calendarQuery(days) {
  return { type: 'Collection', status: { $ne: 'cancelled' },
    scheduledTime: { $gte: businessDayStart(days[0]), $lt: businessDayStart(addDaysToDateKey(days[days.length - 1], 1)) } };
}

export async function summarizeCalendar(rows, days) {
  const byDay = new Map(days.map(date => [date, { date, usual: isUsualCollectionDay(date), booked: 0, completed: 0, inProgress: 0, needDriver: 0, followUp: 0, handled: 0 }]));
  for await (const record of rows) {
    const day = record.scheduledTime && byDay.get(toBusinessDateKey(record.scheduledTime));
    if (!day) continue;
    const outcome = pickupOutcome(record);
    if (outcome === 'cancelled') continue;
    if (record.collectionArchive?.archivedAt && ['to_assign', 'in_progress'].includes(outcome)) continue;
    day.booked++;
    if (outcome === 'completed') day.completed++;
    else if (outcome === 'in_progress') day.inProgress++;
    else if (outcome === 'to_assign') day.needDriver++;
    else if (record.collectionRequest?.followUpId || record.collectionArchive?.archivedAt) day.handled++;
    else day.followUp++;
  }
  return [...byDay.values()];
}
