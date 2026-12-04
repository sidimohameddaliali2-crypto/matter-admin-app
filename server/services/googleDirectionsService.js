import axios from 'axios';

const GOOGLE_DIRECTIONS_API_KEY = process.env.GOOGLE_DIRECTIONS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
const DIRECTIONS_URL = 'https://maps.googleapis.com/maps/api/directions/json';

const DIRECTIONS_CACHE_TTL_MS = 20000;
const directionsCache = new Map();

function cacheKey(points) {
  return points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|');
}

function pruneExpiredCacheEntries(now) {
  for (const [key, entry] of directionsCache) {
    if (now - entry.timestamp > DIRECTIONS_CACHE_TTL_MS) directionsCache.delete(key);
  }
}

export function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function decodePolyline(encoded) {
  const points = [];
  let index = 0, lat = 0, lng = 0;

  while (index < encoded.length) {
    let shift = 0, result = 0, b;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += (result & 1) ? ~(result >> 1) : (result >> 1);

    shift = 0; result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += (result & 1) ? ~(result >> 1) : (result >> 1);

    points.push({ latitude: lat * 1e-5, longitude: lng * 1e-5 });
  }

  return points;
}

export async function getDirections(points) {
  if (!GOOGLE_DIRECTIONS_API_KEY) {
    throw new Error('GOOGLE_DIRECTIONS_API_KEY is not configured');
  }
  if (!Array.isArray(points) || points.length < 2) {
    return { polyline: [], legs: [] };
  }

  const now = Date.now();
  const key = cacheKey(points);
  const cached = directionsCache.get(key);
  if (cached && now - cached.timestamp <= DIRECTIONS_CACHE_TTL_MS) {
    return cached.data;
  }
  pruneExpiredCacheEntries(now);

  const [origin, ...rest] = points;
  const destination = rest[rest.length - 1];
  const waypoints = rest.slice(0, -1);

  const params = {
    origin: `${origin.lat},${origin.lng}`,
    destination: `${destination.lat},${destination.lng}`,
    mode: 'driving',
    departure_time: 'now',
    traffic_model: 'best_guess',
    region: 'ae',
    key: GOOGLE_DIRECTIONS_API_KEY
  };
  if (waypoints.length > 0) {
    params.waypoints = waypoints.map((p) => `${p.lat},${p.lng}`).join('|');
  }

  let resp;
  try {
    resp = await axios.get(DIRECTIONS_URL, { params, timeout: 20000 });
  } catch (err) {
    const detail = err.response?.data?.error_message || err.message;
    throw new Error(`Google Directions request failed: ${detail}`);
  }

  if (resp.data?.status !== 'OK' || !resp.data.routes?.[0]) {
    const detail = resp.data?.error_message ? ` — ${resp.data.error_message}` : '';
    throw new Error(`Google Directions error: ${resp.data?.status}${detail}`);
  }

  const route = resp.data.routes[0];
  const polyline = decodePolyline(route.overview_polyline.points);

  const legs = (route.legs || []).map((leg) => ({
    distanceMeters: leg.distance?.value ?? 0,
    durationSeconds: leg.duration_in_traffic?.value ?? leg.duration?.value ?? 0,
    steps: (leg.steps || []).map((step) => ({
      text: stripHtml(step.html_instructions),
      distanceMeters: step.distance?.value ?? 0,
      maneuver: step.maneuver || null,
      startLocation: { latitude: step.start_location.lat, longitude: step.start_location.lng }
    }))
  }));

  const result = { polyline, legs };
  directionsCache.set(key, { timestamp: now, data: result });
  return result;
}
