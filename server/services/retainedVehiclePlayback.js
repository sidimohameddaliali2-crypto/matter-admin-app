import { createHash } from 'node:crypto';
import TruckoomGpsReceipt from '../models/TruckoomGpsReceipt.js';
import TruckoomTrackHistory from '../models/TruckoomTrackHistory.js';
import { decodeGpsReceipt } from './truckoomGpsEvidence.js';
import { normalizeTrackLogs, UAE_OFFSET } from './truckoomTrackLogs.js';
import { getBusinessDayBounds, isDateKey } from '../utils/businessDate.js';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const validId = value => typeof value === 'string' && /^[\w-]{1,100}$/.test(value);
const inputError = () => Object.assign(new Error('Invalid playback query'), { status: 400 });
const changed = () => Object.assign(new Error('Playback source changed; restart the read'), { status: 409 });
const inconsistent = () => new Error('Invalid retained playback source');
const iso = value => value != null && Number.isFinite(+new Date(value)) ? new Date(value).toISOString() : null;
const preciseIso = value => typeof value === 'string' && iso(value) === value;
const safeRead = query => query.read('primary').readConcern('majority').maxTimeMS(5000).lean();

const validVehicle = value => typeof value === 'string' && !!value.trim() && value === value.trim()
  && value.length <= 80 && !/[\u0000-\u001f\u007f]/.test(value);

function input(query, now) {
  const { date, vehicleNo, cursor } = query;
  const inventory = query.inventory === '1';
  const includeUnclocked = query.includeUnclocked === '1';
  const asOf = typeof query.asOf === 'string' ? query.asOf.replace(/(T\d\d:\d\d:\d\d)Z$/, '$1.000Z') : query.asOf;
  if (!isDateKey(date) || (inventory ? vehicleNo !== undefined : !validVehicle(vehicleNo))
    || (query.inventory !== undefined && !inventory) || (query.includeUnclocked !== undefined && !includeUnclocked)
    || Object.keys(query).some(key => !['date', 'vehicleNo', 'asOf', 'cursor', 'limit', 'inventory', 'includeUnclocked'].includes(key))) throw inputError();
  const limit = query.limit ?? '500';
  if (typeof limit !== 'string' || !/^[1-9]\d{0,3}$/.test(limit) || +limit > 1000
    || (asOf !== undefined && (!preciseIso(asOf) || Date.parse(asOf) > +now))) throw inputError();
  let state;
  if (cursor !== undefined) {
    if (typeof cursor !== 'string' || cursor.length > 1500 || !/^[a-zA-Z0-9_-]+$/.test(cursor)) throw inputError();
    try { state = JSON.parse(Buffer.from(cursor, 'base64url').toString()); } catch { throw inputError(); }
    if (!state || state.v !== 1 || state.date !== date || state.vehicleNo !== vehicleNo
      || (state.includeUnclocked ?? false) !== includeUnclocked
      || !preciseIso(state.asOf) || Date.parse(state.asOf) > +now || typeof state.historical !== 'boolean'
      || (asOf !== undefined && (state.asOf !== asOf || !state.historical)) || !Number.isSafeInteger(state.offset) || state.offset < 0
      || state.offset > 32000000) throw inputError();
    if (inventory) {
      if (!['inventory-receipts', 'inventory-cache'].includes(state.phase)
        || (state.phase === 'inventory-receipts' && (!validId(state.id) || !preciseIso(state.time)))
        || (state.phase === 'inventory-cache' && (typeof state.id !== 'string' || state.id.length > 100))) throw inputError();
    } else if (!['receipt', 'after', 'cache'].includes(state.phase)
      || (state.phase !== 'cache' && (!validId(state.id) || !preciseIso(state.time)))
      || (state.phase !== 'after' && !validHash(state.digest))) throw inputError();
  }
  return { date, vehicleNo, inventory, includeUnclocked, asOf: state?.asOf ?? asOf ?? now.toISOString(), historical: state?.historical ?? asOf !== undefined,
    limit: +limit, state, ...getBusinessDayBounds(date) };
}

function cursor(q, stage) {
  return Buffer.from(JSON.stringify({ v: 1, date: q.date, vehicleNo: q.vehicleNo, asOf: q.asOf,
    historical: q.historical, includeUnclocked: q.includeUnclocked, ...stage })).toString('base64url');
}

function localClock(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(text)) return null;
  const naive = text.replace(' ', 'T') + '.000Z';
  return preciseIso(naive) ? new Date(Date.parse(naive) - UAE_OFFSET) : null;
}

function scopeFilter(q) {
  return { kind: 'history', ...(q.inventory ? {} : { 'scope.vehicleNo': q.vehicleNo }), 'scope.startDate': { $lte: q.date + ' 23:59:59' },
    'scope.endDate': { $gte: q.date + ' 00:00:00' }, responseReceivedAt: { $lte: new Date(q.asOf) } };
}

const sort = { responseReceivedAt: 1, _id: 1 };
function receiptFilter(q, state) {
  const filter = scopeFilter(q);
  if (state) filter.$or = [{ responseReceivedAt: { $gt: new Date(state.time) } },
    { responseReceivedAt: new Date(state.time), _id: { $gt: state.id } }];
  return filter;
}
const cacheSuffix = q => ':' + q.startOfDay.toISOString().slice(0, 10);

const mongo = {
  next(q, state) {
    return safeRead(TruckoomGpsReceipt.findOne(receiptFilter(q, state)).sort(sort).select('_id responseReceivedAt'));
  },
  inventoryReceipts(q, state) {
    return safeRead(TruckoomGpsReceipt.find(receiptFilter(q, state)).sort(sort)
      .select('_id scope.vehicleNo responseReceivedAt').limit(q.limit + 1));
  },
  inventoryCaches(q, state) {
    const id = { $regex: cacheSuffix(q) + '$' };
    if (state?.id) id.$gt = state.id;
    return safeRead(TruckoomTrackHistory.find({ _id: id }).sort({ _id: 1 })
      .select('_id sourceReceipt.responseReceivedAt fetchedAt responseReceivedAt').limit(q.limit + 1));
  },
  receipt(q, id) {
    return safeRead(TruckoomGpsReceipt.findOne({ ...scopeFilter(q), _id: id }).select('+payload'));
  },
  firstIdentical(q, receipt) {
    return safeRead(TruckoomGpsReceipt.findOne({ ...scopeFilter(q), payloadSha256: receipt.payloadSha256,
      'scope.startDate': receipt.scope.startDate, 'scope.endDate': receipt.scope.endDate }).sort(sort).select('_id'));
  },
  cache(q) {
    // The writer keys each Dubai day's cache with the UTC date of its start.
    return safeRead(TruckoomTrackHistory.findById(q.vehicleNo + cacheSuffix(q)));
  },
};

function originalSource(q, receipt) {
  const { scope } = receipt;
  const start = localClock(scope?.startDate), end = localClock(scope?.endDate);
  const receivedAt = iso(receipt.responseReceivedAt), requestStartedAt = iso(receipt.requestStartedAt);
  if (receipt.kind !== 'history' || scope?.vehicleNo !== q.vehicleNo || !start || !end
    || Object.keys(scope).some(key => !['vehicleNo', 'startDate', 'endDate'].includes(key))
    || start > end || end < q.startOfDay || start >= q.endOfDayExclusive || !receivedAt || !requestStartedAt
    || requestStartedAt > receivedAt || receivedAt > q.asOf || !validId(receipt._id) || !validHash(receipt.payloadSha256)) throw inconsistent();
  const payload = decodeGpsReceipt(receipt);
  const source = { kind: 'history_receipt', id: receipt._id, sha256: receipt.payloadSha256, receivedAt,
    requestStartedAt, availability: 'received', scope, digestBasis: 'original-payload' };
  if (payload.shape === 'invalid_history_envelope') return { source: { ...source, state: 'invalid_envelope', qualityCount: 0 }, rows: [] };
  if (payload.shape !== 'vehicle_scoped_history_rows' || !Array.isArray(payload.rows)
    || payload.rows.some(row => String(row?.vehicleNumber).trim() !== q.vehicleNo)) throw inconsistent();
  const points = normalizeTrackLogs(payload.rows, q.vehicleNo, new Date(Math.max(+start, +q.startOfDay)),
    new Date(Math.min(+end + 1000, +q.endOfDayExclusive)));
  const acceptedResponse = Number(payload.result) === 1;
  const rows = [...points, ...points.qualityObservations];
  if (!acceptedResponse) {
    for (const row of rows) row.qualityFlags = [...(row.qualityFlags || []), 'provider_response_rejected'];
  }
  return { source: { ...source, state: acceptedResponse ? (points.length ? 'observed' : 'no_usable_fixes') : 'provider_rejected',
    qualityCount: acceptedResponse ? points.qualityObservations.length : rows.length, pointCount: acceptedResponse ? points.length : 0,
    excludedIdentityRows: Number.isSafeInteger(payload.excludedIdentityRows) ? payload.excludedIdentityRows : null },
    rows };
}

function outputPoint(q, source, point, index) {
  const latitude = Number.isFinite(point.latitude) ? point.latitude : null;
  const longitude = Number.isFinite(point.longitude) ? point.longitude : null;
  const gpsTime = iso(point.gpsTime), recordedAt = iso(point.recordedAt) || source.receivedAt;
  const flags = new Set(Array.isArray(point.qualityFlags) ? point.qualityFlags.filter(v => typeof v === 'string' && /^[a-z0-9_]{1,64}$/.test(v)) : []);
  if (!gpsTime) flags.add('missing_fix_clock');
  if (latitude === null || longitude === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || (latitude === 0 && longitude === 0)) flags.add('invalid_coordinates');
  if (!recordedAt) flags.add('missing_observation_receipt');
  if (gpsTime && recordedAt && gpsTime > recordedAt) flags.add('future_fix_time');
  const id = flags.size ? hash([source.id, index, gpsTime, latitude, longitude]) : hash([q.vehicleNo, gpsTime, latitude, longitude]);
  return { id, gpsTime, latitude, longitude, recordedAt, availability: recordedAt ? 'received' : 'unknown', qualityFlags: [...flags], sourceId: source.id };
}

async function cacheSource(q, store) {
  const cache = await store.cache(q);
  if (!cache) return null;
  const fetchedAt = iso(cache.fetchedAt), receipt = cache.sourceReceipt;
  const receivedAt = iso(receipt?.responseReceivedAt) || iso(cache.responseReceivedAt);
  if ((receivedAt && receivedAt > q.asOf) || (fetchedAt && fetchedAt > q.asOf)) return null;
  if (receipt) {
    if (!validId(receipt.receiptId) || !validHash(receipt.sha256) || receipt.kind !== 'history' || !receivedAt
      || (iso(cache.responseReceivedAt) && receivedAt !== iso(cache.responseReceivedAt))) throw inconsistent();
    const original = await store.receipt(q, receipt.receiptId);
    if (!original || original.payloadSha256 !== receipt.sha256 || receivedAt !== iso(original.responseReceivedAt)) throw inconsistent();
    originalSource(q, original);
  }
  const rows = [...(cache.points || []), ...(cache.qualityObservations || [])].filter(point => {
    const fix = iso(point.gpsTime), observed = iso(point.recordedAt) || receivedAt;
    return (!fix || (Date.parse(fix) >= +q.startOfDay && Date.parse(fix) < +q.endOfDayExclusive))
      && (observed ? observed <= q.asOf : !q.historical || q.includeUnclocked);
  });
  const source = { kind: 'history_cache', id: String(cache._id), receiptId: receipt?.receiptId ?? null,
    receiptSha256: receipt?.sha256 ?? null, receivedAt, fetchedAt, availability: receivedAt ? 'received' : 'row_clocks_only',
    digestBasis: 'cache-projection', state: rows.length ? 'observed' : 'no_qualified_rows',
    qualityCount: rows.filter(point => point.qualityFlags?.length).length, pointCount: rows.length };
  source.sha256 = hash([source, rows]);
  return { source, rows };
}

async function inventoryPage(q, store) {
  const vehicles = new Map();
  const add = (vehicleNo, count) => {
    if (!validVehicle(vehicleNo)) throw inconsistent();
    const vehicle = vehicles.get(vehicleNo) || { vehicleNo, receiptCount: 0, cacheCount: 0 };
    vehicle[count]++;
    vehicles.set(vehicleNo, vehicle);
  };
  let nextCursor = null;
  if (q.state?.phase !== 'inventory-cache') {
    const receipts = await store.inventoryReceipts(q, q.state);
    if (receipts.length) {
      const page = receipts.slice(0, q.limit);
      for (const record of page) add(record.scope?.vehicleNo, 'receiptCount');
      const last = page.at(-1);
      nextCursor = receipts.length > q.limit
        ? cursor(q, { phase: 'inventory-receipts', id: last._id, time: iso(last.responseReceivedAt), offset: 0 })
        : cursor(q, { phase: 'inventory-cache', id: '', offset: 0 });
      return { date: q.date, asOf: q.asOf, vehicles: [...vehicles.values()], nextCursor };
    }
  }
  const caches = await store.inventoryCaches(q, q.state?.phase === 'inventory-cache' ? q.state : null);
  const page = caches.slice(0, q.limit);
  const suffix = cacheSuffix(q);
  for (const record of page) {
    const receivedAt = iso(record.sourceReceipt?.responseReceivedAt) || iso(record.responseReceivedAt);
    if ((receivedAt && receivedAt > q.asOf) || (iso(record.fetchedAt) && iso(record.fetchedAt) > q.asOf)) continue;
    if (typeof record._id !== 'string' || !record._id.endsWith(suffix)) throw inconsistent();
    add(record._id.slice(0, -suffix.length), 'cacheCount');
  }
  if (caches.length > q.limit) nextCursor = cursor(q, { phase: 'inventory-cache', id: page.at(-1)._id, offset: 0 });
  return { date: q.date, asOf: q.asOf, vehicles: [...vehicles.values()], nextCursor };
}

export async function readRetainedVehiclePlayback(query, { store = mongo, now = new Date() } = {}) {
  const q = input(query, now), state = q.state;
  if (q.inventory) return inventoryPage(q, store);
  const data = { date: q.date, vehicleNo: q.vehicleNo, asOf: q.asOf, sources: [], points: [], nextCursor: null };
  let result, phase, position;
  if (state?.phase !== 'cache') {
    position = state?.phase === 'receipt' ? { _id: state.id, responseReceivedAt: state.time } : await store.next(q, state);
    if (position) {
      phase = 'receipt';
      const receipt = await store.receipt(q, position._id);
      if (!receipt || iso(position.responseReceivedAt) !== iso(receipt.responseReceivedAt)) throw inconsistent();
      result = originalSource(q, receipt);
      if (state?.phase !== 'receipt') {
        const original = await store.firstIdentical(q, receipt);
        if (!original) throw inconsistent();
        if (original._id !== receipt._id) {
          result.source.duplicateOf = original._id;
          result.rows = [];
        }
      }
    }
  }
  if (!result) {
    phase = 'cache';
    result = await cacheSource(q, store);
    if (!result && state?.phase === 'cache') throw changed();
    if (!result) return data;
  }
  const { source, rows } = result;
  const resume = state?.phase === phase;
  if (resume && (source.sha256 !== state.digest || state.offset > rows.length)) throw changed();
  const offset = resume ? state.offset : 0;
  data.sources.push(source);
  data.points = rows.slice(offset, offset + q.limit).map((point, index) => outputPoint(q, source, point, offset + index));
  const key = phase === 'receipt' ? { id: source.id, time: source.receivedAt } : {};
  if (offset + data.points.length < rows.length) {
    data.nextCursor = cursor(q, { phase, ...key, offset: offset + data.points.length, digest: source.sha256 });
  } else if (phase === 'receipt') {
    data.nextCursor = cursor(q, { phase: 'after', ...key, offset: 0 });
  }
  return data;
}
