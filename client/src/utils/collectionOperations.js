export function dubaiDateKey(value = new Date()) {
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export const collectionIsOpen = status => ['pending', 'assigned', 'on_route', 'picked_up', 'failed'].includes(status);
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

export function pickupDayTone(day, today) {
  if (!day?.booked) return 'empty';
  if (day.needDriver || day.followUp) return 'attention';
  if (day.completed + (day.handled || 0) === day.booked) return 'done';
  return day.date < today ? 'attention' : 'assigned';
}

export function pickupDayText(day, today) {
  if (!day?.booked) return { line: 'No pickups', detail: '' };
  const line = day.date < today ? `${day.completed + (day.handled || 0)} of ${day.booked} done` : `${day.booked} booked`;
  const detail = day.needDriver ? `${day.needDriver} need${day.needDriver === 1 ? 's' : ''} a driver`
    : day.followUp ? `${day.followUp} follow-up` : !day.usual ? 'Extra day'
      : day.date >= today && day.inProgress ? `${day.inProgress} assigned` : '';
  return { line, detail };
}

// Mirrors server/services/collectionAccess.js. The server decides; this only picks which buttons to show.
export function collectionAccessFor(user) {
  if (!user) return null;
  const permissions = user.permissions || {};
  if (user.role === 'super_admin') return 'dispatch';
  if (['admin', 'manager', 'dispatcher'].includes(user.role) && permissions.deliveries === true) return 'dispatch';
  if (!['driver', 'kitchen', 'yellowblock_user', 'store_keeper'].includes(user.role) && permissions.customer_service === true) return 'cs';
  return null;
}
