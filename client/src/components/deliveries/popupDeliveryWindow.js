const timestampPattern = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$/i;
const monthLengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function parseDeliveryInstant(value) {
  if (typeof value !== 'string' && typeof value !== 'number' && !(value instanceof Date)) return null;
  let input = value;
  if (typeof value === 'string') {
    const match = timestampPattern.exec(value);
    if (!match) return null;
    const [year, month, day, hour, minute, second] = match.slice(1, 7).map(part => Number(part || 0));
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const monthLength = month === 2 && leap ? 29 : monthLengths[month - 1];
    if (!monthLength || day < 1 || day > monthLength || hour > 23 || minute > 59 || second > 59) return null;
    // Legacy stored clocks without an offset represent Dubai local time.
    input = value.replace(' ', 'T') + (match[7] ? '' : '+04:00');
  }
  const ms = new Date(input).getTime();
  return Number.isFinite(ms) ? ms : null;
}

// Match the list's established precedence. Some legacy delivery paths set
// deliveredTime only, and completed collections can supply collectedAt.
function completionTimes(delivery) {
  return [
    { source: 'Completion time', time: parseDeliveryInstant(delivery.completedAt) },
    { source: 'Delivered time', time: parseDeliveryInstant(delivery.deliveredTime) },
    { source: 'Collected time', time: parseDeliveryInstant(delivery.collectionDetails?.collectedAt) },
  ].filter(clock => clock.time !== null);
}

function classify(completed, start, end) {
  if (completed === null || end === null) return 'unknown';
  if (completed < start) return 'early';
  if (completed > end) return 'late';
  return 'on-time';
}

export function deliveryWindow(delivery) {
  const end = parseDeliveryInstant(delivery.scheduledTime);
  const start = end === null ? null : end - 3 * 60 * 60 * 1000;
  const [completion, ...otherClocks] = completionTimes(delivery);
  const completed = completion?.time ?? null;
  const alternatives = otherClocks.filter(clock => clock.time !== completed);
  const status = classify(completed, start, end);
  const significantConflict = alternatives.some(clock =>
    Math.abs(clock.time - completed) >= 60_000 || classify(clock.time, start, end) !== status);
  const difference = status === 'early' ? start - completed : status === 'late' ? completed - end : 0;
  return { start, end, completed, completion, alternatives, significantConflict, status, difference };
}
