import axios from 'axios';

const OSRM_BASE_URL = process.env.OSRM_BASE_URL || 'https://router.project-osrm.org';
const OSRM_PROFILE = process.env.OSRM_PROFILE || 'driving';

export const UNREACHABLE_PENALTY = 999000;

export async function buildDistanceMatrix(points) {
  if (!Array.isArray(points) || points.length === 0) {
    return { distances: [], durations: [] };
  }
  if (points.length === 1) {
    return { distances: [[0]], durations: [[0]] };
  }

  const coordinates = points.map((p) => `${p.lng},${p.lat}`).join(';');
  const url = `${OSRM_BASE_URL}/table/v1/${OSRM_PROFILE}/${coordinates}`;

  let resp;
  try {
    resp = await axios.get(url, {
      params: { annotations: 'duration,distance' },
      timeout: 20000
    });
  } catch (err) {
    const detail = err.response?.data?.message || err.message;
    throw new Error(`OSRM table request failed (is OSRM_BASE_URL="${OSRM_BASE_URL}" reachable?): ${detail}`);
  }

  if (resp.data?.code !== 'Ok') {
    const detail = resp.data?.message ? ` — ${resp.data.message}` : '';
    throw new Error(`OSRM table error: ${resp.data?.code}${detail}`);
  }

  const { durations, distances } = resp.data;
  if (!durations || !distances) {
    throw new Error('OSRM table response is missing durations/distances.');
  }

  const n = points.length;
  const cleanDurations = Array.from({ length: n }, (_, i) => (
    Array.from({ length: n }, (_, j) => durations[i][j] ?? UNREACHABLE_PENALTY)
  ));
  const cleanDistances = Array.from({ length: n }, (_, i) => (
    Array.from({ length: n }, (_, j) => distances[i][j] ?? UNREACHABLE_PENALTY)
  ));

  return { distances: cleanDistances, durations: cleanDurations };
}

export async function buildOrderedRouteLegs(points) {
  if (!Array.isArray(points) || points.length < 2) {
    return { legDurations: [], legDistances: [] };
  }

  const coordinates = points.map((p) => `${p.lng},${p.lat}`).join(';');
  const url = `${OSRM_BASE_URL}/route/v1/${OSRM_PROFILE}/${coordinates}`;

  let resp;
  try {
    resp = await axios.get(url, {
      params: { overview: 'false', steps: 'false', annotations: 'duration,distance' },
      timeout: 20000
    });
  } catch (err) {
    const detail = err.response?.data?.message || err.message;
    throw new Error(`OSRM route request failed (is OSRM_BASE_URL="${OSRM_BASE_URL}" reachable?): ${detail}`);
  }

  if (resp.data?.code !== 'Ok' || !resp.data.routes?.[0]) {
    const detail = resp.data?.message ? ` — ${resp.data.message}` : '';
    throw new Error(`OSRM route error: ${resp.data?.code}${detail}`);
  }

  const legs = resp.data.routes[0].legs || [];
  return {
    legDurations: legs.map((l) => l.duration),
    legDistances: legs.map((l) => l.distance)
  };
}
