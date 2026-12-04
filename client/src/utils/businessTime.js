export const BUSINESS_TZ_OFFSET_MINUTES = Number(process.env.REACT_APP_LOCAL_TIMEZONE_OFFSET_MINUTES || 240);
const MS_PER_MINUTE = 60 * 1000;

const pad2 = (n) => String(n).padStart(2, '0');

export function toBusinessComponents(dateInput) {
  if (!dateInput) return null;
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  const shifted = new Date(d.getTime() + BUSINESS_TZ_OFFSET_MINUTES * MS_PER_MINUTE);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
  };
}

export function formatBusinessDateInput(dateInput) {
  const c = toBusinessComponents(dateInput);
  if (!c) return '';
  return `${c.year}-${pad2(c.month + 1)}-${pad2(c.day)}`;
}

export function formatBusinessTimeInput(dateInput) {
  const c = toBusinessComponents(dateInput);
  if (!c) return '';
  return `${pad2(c.hours)}:${pad2(c.minutes)}`;
}

export function formatBusinessTime(dateInput) {
  const c = toBusinessComponents(dateInput);
  if (!c) return 'N/A';
  return `${pad2(c.hours)}:${pad2(c.minutes)}`;
}

export function formatBusinessDateTime(dateInput) {
  const c = toBusinessComponents(dateInput);
  if (!c) return 'N/A';
  return `${pad2(c.month + 1)}/${pad2(c.day)}/${c.year} ${pad2(c.hours)}:${pad2(c.minutes)}`;
}

export function formatClockFromSecondsSinceMidnight(seconds) {
  if (seconds == null || Number.isNaN(seconds)) return null;
  const totalMinutes = Math.round(seconds / 60);
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  let h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${pad2(m)} ${ampm}`;
}

export function businessComponentsToUtcDate(dateStr, timeStr) {
  if (!dateStr || !timeStr) return null;
  const [year, month, day] = dateStr.split('-').map(Number);
  const [hours, minutes] = timeStr.split(':').map(Number);
  if (!year || !month || !day || Number.isNaN(hours) || Number.isNaN(minutes)) return null;
  const utcMillis = Date.UTC(year, month - 1, day, hours, minutes) - BUSINESS_TZ_OFFSET_MINUTES * MS_PER_MINUTE;
  const result = new Date(utcMillis);
  return Number.isNaN(result.getTime()) ? null : result;
}
