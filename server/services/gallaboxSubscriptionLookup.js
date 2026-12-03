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

export function lookupPhonePattern(phone) {
  const values = [phone, phone.slice(1), '00' + phone.slice(1)];
  if (/^\+9715\d{8}$/.test(phone)) values.push(phone.slice(4), '0' + phone.slice(4));
  const gap = '[\\s().-]*';
  const variants = values.map(value => [...value].map(char => char === '+' ? '\\+' : char).join(gap));
  return new RegExp('^\\s*(?:' + variants.join('|') + ')\\s*$');
}

// Read-only, bounded discovery. Local phones/emails supply candidates only;
// permanent IDs and the final phone/status/dates are verified against Matter.
export function createGallaboxSubscriptionLookup({ findCustomers, matter, now = () => new Date() }) {
  return async (value, { signal } = {}) => {
    const phone = normalizeLookupPhone(value);
    const candidates = (await findCustomers(lookupPhonePattern(phone))).filter(customer => {
      try { return normalizeLookupPhone(customer.phone) === phone; } catch { return false; }
    });
    if (!candidates.length) fail('CUSTOMER_NOT_FOUND', 404);
    if (candidates.length !== 1) fail('AMBIGUOUS_CUSTOMER', 409);
    const customer = candidates[0];

    const readList = async filter => {
      let rows = [], expected, totalPages, pageSize;
      const seen = new Set();
      for (let page = 1; page <= 3; page++) {
        signal?.throwIfAborted();
        const result = await matter.listSubscriptions({ ...filter, page, pageSize: 100, signal });
        const meta = result?.meta;
        if (result?.success === false || !Array.isArray(result?.data) || !meta || meta.page !== page || !Number.isInteger(meta.page_size)
          || meta.page_size < 1 || meta.page_size > 100 || !Number.isInteger(meta.total_records) || meta.total_records < 0
          || !Number.isInteger(meta.total_pages) || meta.total_pages !== Math.max(1, Math.ceil(meta.total_records / meta.page_size))) fail('UPSTREAM_INVALID_RESPONSE', 502);
        if (meta.total_pages > 3 || meta.total_records > 300) fail('LOOKUP_LIMIT_EXCEEDED', 503);
        if (expected !== undefined && (meta.total_records !== expected || meta.total_pages !== totalPages || meta.page_size !== pageSize)) fail('UPSTREAM_CHANGED', 503);
        expected = meta.total_records; totalPages = meta.total_pages; pageSize = meta.page_size;
        if (result.data.length !== Math.min(meta.page_size, Math.max(0, expected - (page - 1) * meta.page_size))
          || meta.next_page !== (page < totalPages ? page + 1 : null)) fail('UPSTREAM_INVALID_RESPONSE', 502);
        for (const row of result.data) {
          if (!row || typeof row !== 'object') fail('UPSTREAM_INVALID_RESPONSE', 502);
          const subId = id(row.subscription_id); const ownerId = id(row.customer_id);
          if (seen.has(subId) || (filter.customerId && ownerId !== filter.customerId)
            || (filter.email && String(row.email || '').trim().toLowerCase() !== filter.email)) fail('UPSTREAM_INVALID_RESPONSE', 502);
          seen.add(subId); rows.push(row);
        }
        if (page === totalPages) {
          if (rows.length !== expected) fail('UPSTREAM_INVALID_RESPONSE', 502);
          return rows;
        }
      }
      fail('LOOKUP_LIMIT_EXCEEDED', 503);
    };

    let customerId = customer.matterCustomerId ? id(customer.matterCustomerId) : null;
    if (!customerId && customer.matterSubscriptionId) {
      try {
        const detail = (await matter.getSubscription(id(customer.matterSubscriptionId), { signal }))?.data;
        let verifiedPhone;
        try { verifiedPhone = normalizeLookupPhone(detail?.phone); } catch { fail('IDENTITY_UNVERIFIED', 409); }
        if (!detail || id(detail.subscription_id) !== String(customer.matterSubscriptionId)
          || verifiedPhone !== phone) fail('IDENTITY_UNVERIFIED', 409);
        customerId = id(detail.customer_id);
      } catch (error) {
        if (error?.response?.status !== 404) throw error;
      }
    }
    if (!customerId) {
      const email = String(customer.email || '').trim().toLowerCase();
      if (!email) fail('CUSTOMER_LINK_UNAVAILABLE', 404);
      const discovered = await readList({ email });
      if (!discovered.length) fail('SUBSCRIPTION_NOT_FOUND', 404);
      const owners = new Set(discovered.map(row => id(row.customer_id)));
      if (owners.size !== 1) fail('AMBIGUOUS_CUSTOMER', 409);
      customerId = [...owners][0];
    }
    const rows = await readList({ customerId });
    const plausible = rows.filter(row => ['active', 'paused'].includes(row.subscription_status));
    if (plausible.length > 5) fail('AMBIGUOUS_SUBSCRIPTION', 409);
    const current = [], today = toBusinessDateKey(now());
    for (const row of plausible) {
      signal?.throwIfAborted();
      const detail = (await matter.getSubscription(id(row.subscription_id), { signal }))?.data;
      if (!detail || id(detail.subscription_id) !== id(row.subscription_id) || id(detail.customer_id) !== customerId) fail('UPSTREAM_INVALID_RESPONSE', 502);
      if (!['active', 'paused'].includes(detail.subscription_status)) continue;
      const start = String(detail.starting_date || '').slice(0, 10), end = String(detail.cycle_end_date || '').slice(0, 10);
      if (!isDateKey(start) || !isDateKey(end) || start > end) fail('CURRENT_SUBSCRIPTION_UNVERIFIED', 409);
      if (start <= today && end >= today) {
        let detailPhone;
        try { detailPhone = normalizeLookupPhone(detail.phone); } catch { fail('IDENTITY_UNVERIFIED', 409); }
        if (detailPhone !== phone) fail('IDENTITY_UNVERIFIED', 409);
        current.push(detail);
      }
    }
    if (!current.length) fail('NO_CURRENT_SUBSCRIPTION', 404);
    if (current.length !== 1) fail('AMBIGUOUS_SUBSCRIPTION', 409);
    signal?.throwIfAborted();
    return { customer_id: customerId, subscription_id: id(current[0].subscription_id), subscription_status: current[0].subscription_status };
  };
}
