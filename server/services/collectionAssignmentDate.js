import { toBusinessDateKey } from '../utils/businessDate.js';
export function collectionAssignmentDateError(delivery, now = new Date()) {
  if (delivery.type !== 'Collection') return null;
  const date = toBusinessDateKey(delivery.scheduledTime);
  if (!date) return 'This collection has an invalid date. Reschedule in Collection first.';
  return date < toBusinessDateKey(now) ? 'This collection is past its scheduled date. Reschedule in Collection first, then assign a driver.' : null;
}
