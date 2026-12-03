import test from 'node:test';
import assert from 'node:assert/strict';
import { createGallaboxSubscriptionLookup, normalizeLookupPhone, lookupPhonePattern } from './gallaboxSubscriptionLookup.js';

const phone = '+971501234567';
const today = () => new Date('2026-12-03T08:00:00Z');
const customer = { phone: '050 123 4567', matterCustomerId: '42' };
const current = { subscription_id: '20', customer_id: '42', phone, email: 'fixture@example.invalid', subscription_status: 'active', starting_date: '2026-12-01', cycle_end_date: '2026-12-31' };
const page = rows => ({ data: rows, meta: { page: 1, page_size: 100, total_records: rows.length, total_pages: 1, next_page: null } });
const fixture = (overrides = {}) => {
  const calls = [];
  const defaults = {
    findCustomers: async pattern => { assert.equal(pattern.test(customer.phone), true); return [customer]; },
    matter: {
      listSubscriptions: async options => { calls.push(['list', options]); return page([current]); },
      getSubscription: async identifier => { calls.push(['detail', identifier]); return { data: current }; },
    }, now: today,
  };
  return { lookup: createGallaboxSubscriptionLookup({ ...defaults, ...overrides }), calls, defaults };
};

test('full phone normalization supports Gallabox/international and UAE local variants, never suffix matching', () => {
  for (const input of [phone, '971501234567', '00971 50 123 4567', '0501234567', '501234567', '+971 (50) 123-4567']) {
    assert.equal(normalizeLookupPhone(input), phone); assert.equal(lookupPhonePattern(phone).test(input), true);
  }
  assert.equal(normalizeLookupPhone('+44 7911 123456'), '+447911123456');
  for (const input of ['123', '+971501234567 ext 8', '++971501234567', '50*1234567', '', 971501234567, null]) assert.throws(() => normalizeLookupPhone(input));
  for (const input of ['+441501234567', '+971551234567', '5012345679']) assert.equal(lookupPhonePattern(phone).test(input), false);
});

test('saved permanent ID fetches fresh detail and returns only verified identifiers/status', async () => {
  const { lookup, calls } = fixture();
  assert.deepEqual(await lookup(phone), { customer_id: '42', subscription_id: '20', subscription_status: 'active' });
  assert.equal(calls[0][1].customerId, '42'); assert.equal(calls[0][1].email, undefined);
});

test('missing and duplicate local customers stop before provider access', async () => {
  for (const [rows, code] of [[[], 'CUSTOMER_NOT_FOUND'], [[customer, customer], 'AMBIGUOUS_CUSTOMER']]) {
    const { lookup, calls } = fixture({ findCustomers: async () => rows });
    await assert.rejects(lookup(phone), { code }); assert.equal(calls.length, 0);
  }
});

test('email discovers identity only; renewed subscription is re-read by permanent ID and current phone is verified', async () => {
  const { defaults } = fixture(); let count = 0;
  const f = fixture({ findCustomers: async () => [{ phone, email: ' Fixture@Example.Invalid ', matterSubscriptionId: 'old' }], matter: {
    ...defaults.matter,
    getSubscription: async identifier => { if (identifier === 'old') throw { response: { status: 404 } }; return { data: current }; },
    listSubscriptions: async options => { if (count++ === 0) assert.equal(options.email, 'fixture@example.invalid'); else assert.equal(options.customerId, '42'); return page([current]); },
  } });
  assert.equal((await f.lookup(phone)).subscription_id, '20'); assert.equal(count, 2);
});

test('saved subscription can discover permanent owner without modifying the saved link', async () => {
  const local = { phone, matterSubscriptionId: '10' };
  const { defaults } = fixture();
  const f = fixture({ findCustomers: async () => [local], matter: { ...defaults.matter,
    getSubscription: async identifier => ({ data: identifier === '10' ? { ...current, subscription_id: '10', subscription_status: 'cancelled' } : current }),
  } });
  assert.equal((await f.lookup(phone)).subscription_id, '20'); assert.equal(local.matterSubscriptionId, '10');
});

test('ignored customer/email filters, changed identity and missing or mismatching detail phone are refused', async () => {
  const { defaults } = fixture();
  for (const changed of [{ customer_id: 'other' }, { subscription_id: 'other' }, { phone: '+971509876543' }, { phone: null }]) {
    const f = fixture({ matter: { ...defaults.matter, getSubscription: async () => ({ data: { ...current, ...changed } }) } });
    await assert.rejects(f.lookup(phone));
  }
  await assert.rejects(fixture({ matter: { ...defaults.matter, listSubscriptions: async () => page([{ ...current, customer_id: 'other' }]) } }).lookup(phone), { code: 'UPSTREAM_INVALID_RESPONSE' });
  await assert.rejects(fixture({ findCustomers: async () => [{ phone, email: 'other@example.invalid' }] }).lookup(phone), { code: 'UPSTREAM_INVALID_RESPONSE' });
});

test('multiple, upcoming, expired, cancelled and missing-date subscriptions are not silently selected', async () => {
  const { defaults } = fixture();
  for (const [changes, expected] of [[{ starting_date: '2027-01-01', cycle_end_date: '2027-01-31' }, 'NO_CURRENT_SUBSCRIPTION'],
    [{ cycle_end_date: '2026-12-02' }, 'NO_CURRENT_SUBSCRIPTION'], [{ subscription_status: 'cancelled' }, 'NO_CURRENT_SUBSCRIPTION'],
    [{ cycle_end_date: null }, 'CURRENT_SUBSCRIPTION_UNVERIFIED']]) {
    const f = fixture({ matter: { ...defaults.matter, getSubscription: async () => ({ data: { ...current, ...changes } }) } });
    await assert.rejects(f.lookup(phone), { code: expected });
  }
  const f = fixture({ matter: { listSubscriptions: async () => page([current, { ...current, subscription_id: '21', subscription_status: 'paused' }]),
    getSubscription: async identifier => ({ data: { ...current, subscription_id: identifier } }),
  } });
  await assert.rejects(f.lookup(phone), { code: 'AMBIGUOUS_SUBSCRIPTION' });
});

test('all pages reconcile; ambiguity on a later page and missing/partial/changing pagination fail closed', async () => {
  const { defaults } = fixture();
  const pages = options => ({ data: [{ ...current, subscription_id: String(options.page + 19) }], meta: {
    page: options.page, page_size: 1, total_records: 2, total_pages: 2, next_page: options.page === 1 ? 2 : null,
  } });
  await assert.rejects(fixture({ matter: { listSubscriptions: async options => pages(options),
    getSubscription: async identifier => ({ data: { ...current, subscription_id: identifier } }),
  } }).lookup(phone), { code: 'AMBIGUOUS_SUBSCRIPTION' });
  for (const list of [() => ({ data: [current] }), () => ({ ...page([current]), success: false }),
    () => page([null]), () => ({ ...page([current]), data: [] }),
    () => ({ ...page([current]), meta: { ...page([current]).meta, next_page: 2 } }),
    options => { const p = pages(options); if (options.page === 2) p.meta.total_records = 1; return p; }]) {
    await assert.rejects(fixture({ matter: { ...defaults.matter, listSubscriptions: async options => list(options) } }).lookup(phone));
  }
});

test('Dubai day boundaries, read budget and cancellation are respected', async () => {
  const f = fixture({ now: () => new Date('2026-12-31T20:00:00Z') });
  await assert.rejects(f.lookup(phone), { code: 'NO_CURRENT_SUBSCRIPTION' });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(fixture().lookup(phone, { signal: controller.signal }));
  const { defaults } = fixture();
  const oversized = { data: [], meta: { page: 1, page_size: 100, total_records: 301, total_pages: 4, next_page: 2 } };
  await assert.rejects(fixture({ matter: { ...defaults.matter, listSubscriptions: async () => oversized } }).lookup(phone), { code: 'LOOKUP_LIMIT_EXCEEDED' });
});
