const toNum = (val) => {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = parseFloat(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
export const MAX_PLAUSIBLE_DISTANCE_KM = 300;

const pair = (lat, lng, depot) => {
  const a = toNum(lat);
  const b = toNum(lng);
  if (a === null || b === null) return null;
  if (Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  if (a === 0 && b === 0) return null;
  if (depot && haversineKm(a, b, depot.lat, depot.lng) > MAX_PLAUSIBLE_DISTANCE_KM) return null;
  return { lat: a, lng: b };
};

export function getDeliveryLatLng(delivery, depot) {
  if (!delivery) return null;

  const gps = delivery.gpsLocation;
  if (gps && !Array.isArray(gps) && gps.lat !== undefined && gps.lng !== undefined) {
    const p = pair(gps.lat, gps.lng, depot);
    if (p) return p;
  }
  if (Array.isArray(gps) && gps.length === 2) {
    const p = pair(gps[0], gps[1], depot);
    if (p) return p;
  }
  if (delivery.lat !== undefined && delivery.lng !== undefined) {
    const p = pair(delivery.lat, delivery.lng, depot);
    if (p) return p;
  }
  const geo = delivery.location?.coordinates;
  if (Array.isArray(geo) && geo.length >= 2) {
    const p = pair(geo[1], geo[0], depot);
    if (p) return p;
  }
  if (Array.isArray(delivery.coordinates) && delivery.coordinates.length >= 2) {
    const p = pair(delivery.coordinates[1], delivery.coordinates[0], depot);
    if (p) return p;
  }
  if (delivery.coordinates && !Array.isArray(delivery.coordinates)) {
    const p = pair(delivery.coordinates.lat, delivery.coordinates.lng, depot);
    if (p) return p;
  }
  if (delivery.latitude !== undefined && delivery.longitude !== undefined) {
    const p = pair(delivery.latitude, delivery.longitude, depot);
    if (p) return p;
  }
  return null;
}
