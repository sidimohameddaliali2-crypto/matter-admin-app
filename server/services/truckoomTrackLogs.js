import { parseTruckoomAlertTime } from './truckoomVisitRules.js';

export const UAE_OFFSET = 4 * 60 * 60000;

export function parseTrackLogTime(value) {
  // Verified live: dd-MM-yyyy hh:mm:ss AM/PM, in UAE time, unlike UTC alerts.
  const match = String(value || '').match(/^(\d{2}-\d{2}-\d{4}) (\d{2}):(\d{2}):(\d{2}) (AM|PM)$/);
  if (!match) return null;
  const [, date, h, m, s, period] = match;
  if (+h < 1 || +h > 12) return null;
  const hour = (+h % 12) + (period === 'PM' ? 12 : 0);
  const wall = parseTruckoomAlertTime(`${date} ${String(hour).padStart(2, '0')}:${m}:${s}`);
  return wall ? new Date(+wall - UAE_OFFSET) : null;
}

export function normalizeTrackLogs(rows, vehicleNo, start, end) {
  if (!Array.isArray(rows)) throw new Error('Invalid Truckoom track history');
  const points = new Map(), qualityObservations = [];
  for (const row of rows) {
    if (String(row?.vehicleNumber).trim() !== String(vehicleNo)) continue;
    const at = parseTrackLogTime(row.timestamp);
    if (at && (+at < +start || +at >= +end)) continue;
    const latitude = row.latitude == null || String(row.latitude).trim() === '' ? NaN : Number(row.latitude);
    const longitude = row.longitude == null || String(row.longitude).trim() === '' ? NaN : Number(row.longitude);
    const validCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude)
      && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && !(latitude === 0 && longitude === 0);
    if (!at || !validCoordinates) {
      qualityObservations.push({ gpsTime: at, latitude: Number.isFinite(latitude) ? latitude : null,
        longitude: Number.isFinite(longitude) ? longitude : null,
        qualityFlags: [!at ? 'missing_fix_clock' : 'invalid_coordinates'] });
      continue;
    }
    points.set(`${+at}:${latitude}:${longitude}`, { latitude, longitude, gpsTime: at });
  }
  const valid = [...points.values()].sort((a, b) => a.gpsTime - b.gpsTime);
  Object.defineProperty(valid, 'qualityObservations', { value: qualityObservations });
  return valid;
}
