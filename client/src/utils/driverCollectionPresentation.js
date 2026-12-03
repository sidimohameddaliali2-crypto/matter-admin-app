const validDate = value => value && Number.isFinite(new Date(value).getTime()) ? new Date(value) : null;
export const isDriverStopTerminal = status => ['delivered', 'completed', 'collected', 'cancelled'].includes(status);
export function isDriverScheduleVisible(delivery, now = new Date(), options = {}) {
  if (!delivery || (delivery.type === 'Collection' && delivery.collectionArchive?.archivedAt)) return false;
  const offset = (options.offsetMinutes ?? 240) * 60000;
  const local = new Date(now.getTime() + offset);
  const start = Date.parse(`${local.toISOString().slice(0, 10)}T00:00:00Z`) - offset;
  const early = (options.earlyNextDay ?? true) && local.getUTCHours() >= (options.nextDayHour ?? 16);
  const end = start + (early ? 2 : 1) * 86400000 - 1;
  return [delivery.scheduledTime, delivery.scheduledDate, delivery.deliveryDate].some(value => {
    const date = validDate(value)?.getTime();
    if (date === undefined) return false;
    const unfinished = ['pending', 'assigned', 'on_route', 'picked_up', 'failed'].includes(delivery.status)
      || (options.pendingSync && delivery.status !== 'cancelled');
    return (date >= start && date <= end) || (delivery.type === 'Collection' && unfinished && date < start);
  });
}
export function formatDriverTime(value) {
  const date = validDate(value);
  return date ? date.toLocaleTimeString('en-US', { timeZone: 'Asia/Dubai', hour: 'numeric', minute: '2-digit', hour12: true }) : 'Time not set';
}
export function formatDriverDateOnly(value) {
  const date = validDate(value);
  return date ? date.toLocaleDateString('en-US', { timeZone: 'Asia/Dubai', month: 'short', day: 'numeric', year: 'numeric' }) : 'Date not set';
}
export function formatDriverDate(value) {
  const date = validDate(value);
  return date ? `${formatDriverDateOnly(date)} ${date.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}` : 'Date not set';
}
export const driverScheduleLabel = delivery => delivery.type === 'Collection'
  ? `${formatDriverDateOnly(delivery.scheduledTime)} · Dubai · No fixed time`
  : formatDriverTime(delivery.scheduledTime);
export const driverCompletionInstant = delivery => delivery.type === 'Collection'
  ? delivery.collectionDetails?.collectedAt || delivery.collectionDetails?.attemptedAt || delivery.completedAt || delivery.collectionDetails?.manualReport?.occurredAt || null
  : delivery.deliveredTime || delivery.completedAt || null;
export const driverHistoryInstant = delivery => driverCompletionInstant(delivery) || delivery.scheduledTime;
export const driverOutcomeLabel = delivery => delivery.type === 'Collection'
  ? delivery.collectionDetails?.noBagsAvailable ? 'No bag outside' : 'Collected'
  : delivery.type === 'Task' ? 'Completed' : 'Delivered';
export function driverHistoryStart(period, now = new Date()) {
  if (period === 'today') {
    const key = new Date(now.getTime() + 4 * 3600000).toISOString().slice(0, 10);
    return new Date(`${key}T00:00:00+04:00`);
  }
  return new Date(now.getTime() - (period === 'month' ? 30 : 7) * 86400000);
}
