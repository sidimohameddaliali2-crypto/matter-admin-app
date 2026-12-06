export function dubaiDateKey(value = new Date()) {
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export const collectionIsOpen = status => ['pending', 'assigned', 'on_route', 'picked_up', 'failed'].includes(status);
export const canChangeDay = row => collectionIsOpen(row.status) && !row.collectionArchive?.archivedAt && Boolean(row.updatedAt);
export const canCancelPickup = row => canChangeDay(row) && row.status !== 'picked_up' && ['to_assign', 'in_progress'].includes(row.pickup?.outcome);
export const canReopenPickup = row => row.status === 'cancelled' && !row.collectionArchive?.archivedAt && Boolean(row.collectionRequest?.cancellation?.previousStatus) && Boolean(row.updatedAt);
export function waitingDays(value) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return null;
  return Math.max(0, Math.round((Date.parse(dubaiDateKey()) - Date.parse(dubaiDateKey(value))) / 86400000));
}
export async function exportCollectionRows(api, params, fileName) {
  const response = await api.get('/collections/export', { params, responseType: 'blob' });
  const url = URL.createObjectURL(new Blob([response.data], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a'); link.href = url; link.download = fileName; document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
}

export function isCollectionDay(key) {
  const date = new Date(key + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(key + 'T') &&
    [2, 5, 6].includes(date.getUTCDay());
}

export function addDaysToKey(key, days) {
  const date = new Date(key + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function mondayKey(key) {
  const day = new Date(key + 'T12:00:00Z').getUTCDay();
  return addDaysToKey(key, -((day + 6) % 7));
}

const needs = (count, what) => count + (count === 1 ? ' needs ' : ' need ') + what;

export function pickupDayTone(day, today) {
  if (!day?.booked) return 'empty';
  const done = day.completed + (day.handled || 0);
  if (done === day.booked) return 'done';
  if (day.date < today) return 'late';
  if (day.needDriver) return 'attention';
  if (day.followUp) return 'late';
  return 'assigned';
}

export function pickupDayText(day, today) {
  const detail = day && !day.usual && day.booked ? 'Extra day' : '';
  if (!day?.booked) return { line: 'No pickups', detail };
  const done = day.completed + (day.handled || 0);
  const open = day.inProgress + day.needDriver;
  if (done === day.booked) return { line: 'All ' + day.booked + ' done', detail };
  if (day.date < today) return { line: open ? open + ' not collected' : needs(day.followUp, 'follow-up'), detail };
  if (day.needDriver) return { line: needs(day.needDriver, 'a driver'), detail };
  if (day.followUp) return { line: needs(day.followUp, 'follow-up'), detail };
  if (day.date === today && day.completed) return { line: day.completed + ' of ' + day.booked + ' collected', detail };
  return { line: day.booked + ' with a driver', detail };
}
