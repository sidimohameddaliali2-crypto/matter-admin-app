import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import DriverLocationPoint from '../models/DriverLocationPoint.js';

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const id = value => String(value?._id || value?.id || value || '');
const token = value => typeof value === 'string' && /^[A-Za-z0-9:._-]{1,160}$/.test(value);

export function observedTime(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(value);
  if (!match || /[+-]14:(?!00)/.test(value)) return null;
  const [, year, month, day, hour, minute, second] = match;
  const wall = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}.000Z`);
  if (!Number.isFinite(+wall) || wall.toISOString().slice(0, 19) !== `${year}-${month}-${day}T${hour}:${minute}:${second}`) return null;
  const instant = new Date(value);
  return Number.isFinite(+instant) ? instant : null;
}

export function locationBatch(input, driver, now = new Date()) {
  if (!Array.isArray(input?.points) || !input.points.length || input.points.length > 100) {
    throw fail('Provide between 1 and 100 recorded location points.');
  }
  const rows = new Map();
  for (const point of input.points) {
    if (!point || !token(point.clientId) || !token(point.runId)) throw fail('Each point needs its original client ID and run ID.');
    const { latitude, longitude } = point;
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      throw fail('Location coordinates are invalid.');
    }
    const recordedAt = observedTime(point.recordedAt);
    if (!recordedAt || +recordedAt > +now + 5 * 60_000) {
      throw fail('The original location time is invalid. Check the phone clock.');
    }
    const optional = {};
    for (const field of ['accuracy', 'speed', 'heading']) {
      const value = point[field];
      if (value == null) continue;
      if (!Number.isFinite(value) || (['accuracy', 'speed'].includes(field) && value < 0) || (field === 'heading' && (value < 0 || value >= 360))) {
        throw fail(`Location ${field} is invalid.`);
      }
      optional[field] = value;
    }
    const payload = { clientId: point.clientId, runId: point.runId, latitude, longitude, ...optional, recordedAt };
    const fingerprint = digest(payload);
    const key = digest([driver, point.clientId]);
    if (rows.has(key) && rows.get(key).fingerprint !== fingerprint) throw fail('A location ID was reused with different evidence.', 409);
    rows.set(key, { _id: key, driver: new mongoose.Types.ObjectId(driver), ...payload, receivedAt: now, fingerprint });
  }
  return [...rows.values()];
}

export async function ingestDriverLocations(driverId, actor, body, { model = DriverLocationPoint, now = new Date() } = {}) {
  if (!mongoose.isValidObjectId(driverId) || actor?.role !== 'driver' || id(actor) !== String(driverId)) {
    throw fail('Only the signed-in driver can upload their recorded route.', 403);
  }
  const rows = locationBatch(body, String(driverId), now);
  try {
    await model.bulkWrite(rows.map(row => ({ updateOne: {
      filter: { _id: row._id, fingerprint: row.fingerprint }, update: { $setOnInsert: row }, upsert: true,
    } })), { ordered: false });
  } catch (error) {
    const duplicateErrors = error.writeErrors?.length > 0 && error.writeErrors.every(item => item.code === 11000);
    if (error.code !== 11000 && !duplicateErrors) throw error;
  }
  const saved = await model.find({ _id: { $in: rows.map(row => row._id) }, driver: driverId }).lean();
  const byId = new Map(saved.map(row => [row._id, row]));
  const conflicts = rows.filter(row => byId.has(row._id) && byId.get(row._id).fingerprint !== row.fingerprint).map(row => row.clientId);
  const acknowledgedClientIds = rows.filter(row => byId.get(row._id)?.fingerprint === row.fingerprint).map(row => row.clientId);
  if (conflicts.length && !acknowledgedClientIds.length) {
    throw fail('A location ID was already stored with different evidence. Keep the local record for review.', 409);
  }
  return { acknowledgedClientIds, ...(conflicts.length && { conflictingClientIds: conflicts }) };
}

export async function postDriverLocations(req, res) {
  try {
    const data = await ingestDriverLocations(req.params.id, req.user, req.body);
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(error.statusCode || 503).json({ success: false, message: error.statusCode ? error.message : 'Route history could not be confirmed. Keep the saved points and retry.' });
  }
}
