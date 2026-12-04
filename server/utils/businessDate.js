
export const EARLY_THRESHOLD_MINUTES = 180;
export function completionTiming(scheduledTime, deliveredTime) {
  const difference = new Date(deliveredTime).getTime() - new Date(scheduledTime).getTime();
  const windowStartDifference = difference + EARLY_THRESHOLD_MINUTES * 60000;
  return {
    earlyMinutes: Math.max(0, Math.round(-windowStartDifference / 60000)),
    lateMinutes: Math.max(0, Math.round(difference / 60000)),
    deliveryType: difference > 0 ? 'late' : windowStartDifference < 0 ? 'early' : 'on-time',
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function businessOffsetMs(env = process.env) {
  const minutes = Number.parseInt(
    env.LOCAL_TIMEZONE_OFFSET_MINUTES || env.BUSINESS_TZ_OFFSET_MINUTES || '240',
    10
  );
  return (Number.isNaN(minutes) ? 240 : minutes) * 60 * 1000;
}

export function isDateKey(value) {
  if (typeof value !== 'string' || !DATE_KEY_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

export function businessDayStart(dateKey) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - businessOffsetMs());
}

export function toBusinessDateKey(dateInput) {
  const instant = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(instant.getTime())) return null;
  return new Date(instant.getTime() + businessOffsetMs()).toISOString().slice(0, 10);
}

export function getBusinessDayBounds(dateInput) {
  let key;
  if (isDateKey(dateInput)) {
    key = dateInput;
  } else {
    key = toBusinessDateKey(dateInput);
    if (!key) throw new Error('Invalid date for business day bounds');
  }
  const startOfDay = businessDayStart(key);
  return { startOfDay, endOfDayExclusive: new Date(startOfDay.getTime() + DAY_MS) };
}

export function businessDateKeyOf(value) {
  if (isDateKey(value)) return value;
  if (typeof value === 'string' && isDateKey(value.trim())) return value.trim();
  return toBusinessDateKey(value);
}

export function addDaysToDateKey(dateKey, days) {
  if (!isDateKey(dateKey)) return null;
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function eachBusinessDate(startValue, endValue) {
  const startKey = businessDateKeyOf(startValue);
  const endKey = businessDateKeyOf(endValue);
  if (!startKey || !endKey) throw new Error('Invalid date provided');
  if (endKey < startKey) throw new Error('End date cannot be earlier than start date');
  const days = [];
  for (let key = startKey; key <= endKey; key = addDaysToDateKey(key, 1)) {
    const { startOfDay, endOfDayExclusive } = getBusinessDayBounds(key);
    days.push({
      key,
      weekday: new Date(`${key}T00:00:00.000Z`).getUTCDay(),
      dayStart: startOfDay,
      dayEndExclusive: endOfDayExclusive,
      scheduledDate: new Date(`${key}T00:00:00.000Z`)
    });
  }
  return days;
}

export function resolveBusinessDateRange(startValue, endValue) {
  const start = isDateKey(startValue) ? businessDayStart(startValue) : new Date(startValue);
  let endExclusive;
  if (isDateKey(endValue)) {
    endExclusive = new Date(businessDayStart(endValue).getTime() + DAY_MS);
  } else {
    const end = new Date(endValue);
    endExclusive = Number.isNaN(end.getTime()) ? end : new Date(end.getTime() + 1);
  }
  if (!startValue || !endValue || Number.isNaN(start.getTime()) || Number.isNaN(endExclusive.getTime())) {
    return null;
  }
  if (endExclusive <= start) return null;
  return { start, endExclusive };
}

export function parseTimeOfDay(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return { hours, minutes };
}

export function setBusinessTimeOfDay(existingInstant, timeValue) {
  const time = parseTimeOfDay(timeValue);
  if (!time) {
    const err = new Error(`Invalid time "${timeValue}" — expected HH:mm (00:00-23:59)`);
    err.code = 'INVALID_TIME_OF_DAY';
    throw err;
  }
  const key = toBusinessDateKey(existingInstant);
  if (!key) throw new Error('Invalid date for business time edit');
  return new Date(businessDayStart(key).getTime() + (time.hours * 60 + time.minutes) * 60 * 1000);
}
