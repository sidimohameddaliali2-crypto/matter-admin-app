import { isDateKey, toBusinessDateKey } from '../utils/businessDate.js';

export const lookupError = (code, statusCode) => Object.assign(new Error(code), { code, statusCode });
const fail = (code, status) => { throw lookupError(code, status); };
const id = value => {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(text)) fail('UPSTREAM_INVALID_RESPONSE', 502);
  return text;
};

export function normalizeLookupPhone(value) {
  if (typeof value !== 'string' || value.length > 64 || !/^[+\d\s().-]+$/.test(value)) fail('INVALID_PHONE', 400);
  let phone = value.replace(/[\s().-]/g, '');
  if (phone.startsWith('00')) phone = '+' + phone.slice(2);
  if (/^05\d{8}$/.test(phone)) phone = '+971' + phone.slice(1);
  else if (/^5\d{8}$/.test(phone)) phone = '+971' + phone;
  else if (/^[1-9]\d{10,14}$/.test(phone)) phone = '+' + phone;
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) fail('INVALID_PHONE', 400);
  return phone;
}

export function createGallaboxSubscriptionLookup({ matter, now = () => new Date(), clock = () => Date.now() }) {
  let snapshot, refreshing, refreshController, lastFailure, closed = false;
  const usable = () => snapshot && clock() >= snapshot.at && clock() - snapshot.at < 300000;
  const readList = async (filter, signal, maxPages = 3) => {
    let rows = [], expected, totalPages, pageSize;
    const seen = new Set();
    for (let page = 1; page <= maxPages; page++) {
      signal?.throwIfAborted();
      const result = await matter.listSubscriptions({ ...filter, page, pageSize: 100, signal });
      const meta = result?.meta;
      if (result?.success === false || !Array.isArray(result?.data) || !meta || meta.page !== page || !Number.isInteger(meta.page_size)
        || meta.page_size < 1 || meta.page_size > 100 || !Number.isInteger(meta.total_records) || meta.total_records < 0
        || !Number.isInteger(meta.total_pages) || ![Math.max(1, Math.ceil(meta.total_records / meta.page_size)), ...(meta.total_records === 0 ? [0] : [])].includes(meta.total_pages)) fail('UPSTREAM_INVALID_RESPONSE', 502);
      if (meta.total_pages > maxPages || meta.total_records > maxPages * 100) fail('LOOKUP_LIMIT_EXCEEDED', 503);
      if (expected !== undefined && (meta.total_records !== expected || meta.total_pages !== totalPages || meta.page_size !== pageSize)) fail('UPSTREAM_CHANGED', 503);
      expected = meta.total_records; totalPages = meta.total_pages; pageSize = meta.page_size;
      if (result.data.length !== Math.min(meta.page_size, Math.max(0, expected - (page - 1) * meta.page_size))
        || meta.next_page !== (page < totalPages ? page + 1 : null)) fail('UPSTREAM_INVALID_RESPONSE', 502);
      for (const row of result.data) {
        if (!row || typeof row !== 'object') fail('UPSTREAM_INVALID_RESPONSE', 502);
        const subId = id(row.subscription_id); const ownerId = id(row.customer_id);
        if (seen.has(subId) || (filter.customerId && ownerId !== filter.customerId)) fail('UPSTREAM_INVALID_RESPONSE', 502);
        seen.add(subId); rows.push(row);
      }
      if (page >= totalPages) {
        if (rows.length !== expected) fail('UPSTREAM_INVALID_RESPONSE', 502);
        return rows;
      }
    }
    fail('LOOKUP_LIMIT_EXCEEDED', 503);
  };
  const detailFor = async (row, signal) => {
    signal?.throwIfAborted();
    const result = await matter.getSubscription(id(row.subscription_id), { signal });
    const detail = result?.data;
    if (result?.success === false || !detail || id(detail.subscription_id) !== id(row.subscription_id)
      || id(detail.customer_id) !== id(row.customer_id)) fail('UPSTREAM_INVALID_RESPONSE', 502);
    return detail;
  };
  const directory = ({ force = false } = {}) => {
    if (closed) return Promise.reject(lookupError('MATTER_UNAVAILABLE', 503));
    if (!force && usable()) return Promise.resolve(snapshot);
    if (refreshing) return refreshing;
    lastFailure = undefined;
    refreshing = (async () => {
      const controller = new AbortController(); refreshController = controller;
      const timeout = AbortSignal.timeout(120000);
      const signal = AbortSignal.any([controller.signal, timeout]);
      try {
        const rows = await readList({}, signal, 10);
        const phones = new Map();
        let next = 0, failure;
        const workers = Array.from({ length: Math.min(8, rows.length) }, async () => {
          try {
            while (next < rows.length) {
              signal.throwIfAborted();
              const row = rows[next++], detail = await detailFor(row, signal);
              let number;
              try { number = normalizeLookupPhone(detail.phone); } catch { continue; }
              if (!phones.has(number)) phones.set(number, new Set());
              phones.get(number).add(id(detail.customer_id));
            }
          } catch (error) { failure ||= error; controller.abort(error); }
        });
        await Promise.all(workers);
        if (timeout.aborted) fail('LOOKUP_TIMEOUT', 504);
        if (failure) throw failure;
        signal.throwIfAborted();
        snapshot = { at: clock(), phones };
        return snapshot;
      } catch (error) {
        lastFailure = timeout.aborted ? lookupError('LOOKUP_TIMEOUT', 504) : error;
        throw lastFailure;
      }
    })().finally(() => { refreshing = undefined; refreshController = undefined; });
    return refreshing;
  };
  const lookup = async (value, { signal, waitForDirectory = true } = {}) => {
    const phone = normalizeLookupPhone(value);
    signal?.throwIfAborted();
    if (closed) fail('MATTER_UNAVAILABLE', 503);
    if (!waitForDirectory && !usable()) {
      if (lastFailure && !refreshing) throw lastFailure;
      void directory().catch(() => {});
      fail('LOOKUP_PREPARING', 503);
    }
    const index = usable() ? snapshot : await directory();
    signal?.throwIfAborted();
    const owners = index.phones.get(phone);
    if (!owners?.size) fail('CUSTOMER_NOT_FOUND', 404);
    if (owners.size !== 1) fail('AMBIGUOUS_CUSTOMER', 409);
    const customerId = [...owners][0];
    const rows = await readList({ customerId }, signal);
    const plausible = rows.filter(row => ['active', 'paused'].includes(row.subscription_status));
    if (plausible.length > 5) fail('AMBIGUOUS_SUBSCRIPTION', 409);
    const current = [], today = toBusinessDateKey(now());
    for (const row of plausible) {
      signal?.throwIfAborted();
      const detail = await detailFor(row, signal);
      if (!['active', 'paused'].includes(detail.subscription_status)) continue;
      const start = String(detail.starting_date || '').slice(0, 10), end = String(detail.cycle_end_date || '').slice(0, 10);
      if (!isDateKey(start) || !isDateKey(end) || start > end) fail('CURRENT_SUBSCRIPTION_UNVERIFIED', 409);
      if (start <= today && end >= today) {
        let detailPhone;
        try { detailPhone = normalizeLookupPhone(detail.phone); } catch { fail('IDENTITY_UNVERIFIED', 409); }
        if (detailPhone !== phone) { snapshot = undefined; fail('IDENTITY_UNVERIFIED', 409); }
        current.push(detail);
      }
    }
    if (!current.length) fail('NO_CURRENT_SUBSCRIPTION', 404);
    if (current.length !== 1) fail('AMBIGUOUS_SUBSCRIPTION', 409);
    signal?.throwIfAborted();
    return { customer_id: customerId, subscription_id: id(current[0].subscription_id), subscription_status: current[0].subscription_status };
  };
  lookup.warm = directory;
  lookup.close = () => { closed = true; snapshot = undefined; refreshController?.abort(lookupError('MATTER_UNAVAILABLE', 503)); };
  return lookup;
}
