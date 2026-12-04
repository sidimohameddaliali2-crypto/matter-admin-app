import test from 'node:test';
import assert from 'node:assert/strict';
import { createGallaboxSubscriptionLookup, normalizeLookupPhone } from './gallaboxSubscriptionLookup.js';

const phone = '+971501234567';
const today = () => new Date('2026-12-04T08:00:00Z');
const current = { subscription_id: '20', customer_id: '42', phone, subscription_status: 'active', starting_date: '2026-12-01', cycle_end_date: '2026-12-31' };
const page = (rows, number = 1, size = 100) => ({ data: rows.slice((number - 1) * size, number * size), meta: {
  page: number, page_size: size, total_records: rows.length, total_pages: Math.max(1, Math.ceil(rows.length / size)), next_page: number * size < rows.length ? number + 1 : null,
} });
function fixture(options = {}) {
  const calls = [];
  const records = options.rows || [current];
  const matter = {
    listSubscriptions: async input => { calls.push(['list', input]); return page(records.filter(row => !input.customerId || String(row.customer_id) === input.customerId), input.page); },
    getSubscription: async (identifier, input) => { calls.push(['detail', identifier, input]); return { data: records.find(row => String(row.subscription_id) === identifier) }; },
    ...options.matter,
  };
  const lookup = createGallaboxSubscriptionLookup({ now: today, ...options, matter,
    findCustomers: () => assert.fail('Internal customer database must never be read'),
  });
  return { lookup, calls, matter };
}

test('normalizes full international/UAE phones and refuses malformed or suffix-only input', () => {
  for (const input of [phone, '971501234567', '00971 50 123 4567', '0501234567', '501234567', '+971 (50) 123-4567']) assert.equal(normalizeLookupPhone(input), phone);
  assert.equal(normalizeLookupPhone('+44 7911 123456'), '+447911123456');
  for (const input of ['123', '+971501234567 ext 8', '++971501234567', '50*1234567', '', 971501234567, null]) assert.throws(() => normalizeLookupPhone(input));
});

test('customer absent internally is found entirely from MATTER details, then verified by permanent ID', async () => {
  const f = fixture({ rows: [{ ...current, phone: '050 123 4567' }] });
  assert.deepEqual(await f.lookup(phone), { customer_id: '42', subscription_id: '20', subscription_status: 'active' });
  assert.equal(f.calls[0][1].customerId, undefined);
  assert.equal(f.calls.find(call => call[0] === 'list' && call[1].customerId)[1].customerId, '42');
  assert.equal(f.calls.filter(call => call[0] === 'detail').length, 2, 'Discovery detail cannot replace fresh current detail');
});

test('phone search follows every MATTER page, reads details missing in summaries, and does not match suffixes', async () => {
  const rows = [{ ...current, subscription_id: '19', customer_id: '41', phone: '+441501234567' }, current];
  const f = fixture({ rows, matter: {
    listSubscriptions: async input => page(rows.filter(row => !input.customerId || row.customer_id === input.customerId).map(({ phone, ...row }) => row), input.page, 1),
  } });
  assert.equal((await f.lookup('971501234567')).subscription_id, '20');
  await assert.rejects(f.lookup('+971551234567'), { code: 'CUSTOMER_NOT_FOUND' });
});

test('same phone on distinct permanent MATTER IDs is ambiguous even on a later page', async () => {
  const rows = [current, { ...current, subscription_id: '21', customer_id: '43', phone: '0501234567' }];
  const f = fixture({ rows, matter: { listSubscriptions: async input => page(rows, input.page, 1) } });
  await assert.rejects(f.lookup(phone), { code: 'AMBIGUOUS_CUSTOMER' });
});

test('renewal resolves the same permanent customer and never returns an old or future plan', async () => {
  const rows = [{ ...current, subscription_id: '19', subscription_status: 'cancelled' }, current,
    { ...current, subscription_id: '21', starting_date: '2027-01-01', cycle_end_date: '2027-01-31' }];
  assert.equal((await fixture({ rows }).lookup(phone)).subscription_id, '20');
  await assert.rejects(fixture({ rows: [current, { ...current, subscription_id: '21', subscription_status: 'paused' }] }).lookup(phone), { code: 'AMBIGUOUS_SUBSCRIPTION' });
});

test('expired, cancelled, future and invalid-date plans remain explicit errors', async () => {
  for (const [changes, expected] of [[{ starting_date: '2027-01-01', cycle_end_date: '2027-01-31' }, 'NO_CURRENT_SUBSCRIPTION'],
    [{ cycle_end_date: '2026-12-02' }, 'NO_CURRENT_SUBSCRIPTION'], [{ subscription_status: 'cancelled' }, 'NO_CURRENT_SUBSCRIPTION'],
    [{ cycle_end_date: null }, 'CURRENT_SUBSCRIPTION_UNVERIFIED']]) {
    await assert.rejects(fixture({ rows: [{ ...current, ...changes }] }).lookup(phone), { code: expected });
  }
  await assert.rejects(fixture({ now: () => new Date('2026-12-31T20:00:00Z') }).lookup(phone), { code: 'NO_CURRENT_SUBSCRIPTION' });
});

test('a shared five-minute directory avoids repeated scans but each result re-reads current details', async () => {
  let clock = 1000, fullScans = 0, details = 0;
  const f = fixture({ clock: () => clock, matter: {
    listSubscriptions: async input => { if (!input.customerId) fullScans++; return page([current]); },
    getSubscription: async () => { details++; await new Promise(resolve => setTimeout(resolve, 5)); return { data: current }; },
  } });
  await Promise.all([f.lookup(phone), f.lookup(phone)]);
  assert.equal(fullScans, 1); assert.equal(details, 3);
  await f.lookup(phone); assert.equal(fullScans, 1); assert.equal(details, 4);
  clock += 300000; await f.lookup(phone); assert.equal(fullScans, 2);
});

test('changed detail phone invalidates discovery and cannot return a cached subscription ID', async () => {
  let changed = false, reads = 0;
  const f = fixture({ matter: { getSubscription: async () => ({ data: { ...current, phone: ++reads > 1 && !changed ? '+971509876543' : phone } }) } });
  await assert.rejects(f.lookup(phone), { code: 'IDENTITY_UNVERIFIED' });
  changed = true;
  assert.equal((await f.lookup(phone)).subscription_id, '20');
  assert.equal(reads, 4, 'Mismatch forces a new complete discovery');
});

test('partial/malformed source pagination and duplicate or changed identities never publish a directory', async () => {
  for (const list of [() => ({ data: [current] }), () => ({ ...page([current]), success: false }),
    () => page([null]), () => ({ ...page([current]), data: [] }), () => page([current, current]),
    () => ({ ...page([current]), meta: { ...page([current]).meta, next_page: 2 } }),
    input => { const p = page([current, { ...current, subscription_id: '21' }], input.page, 1); if (input.page === 2) p.meta.total_records = 1; return p; }]) {
    await assert.rejects(fixture({ matter: { listSubscriptions: list } }).lookup(phone));
  }
  for (const changes of [{ customer_id: 'other' }, { subscription_id: 'other' }]) await assert.rejects(fixture({ matter: {
    getSubscription: async () => ({ data: { ...current, ...changes } }),
  } }).lookup(phone), { code: 'UPSTREAM_INVALID_RESPONSE' });
});

test('ignored permanent-ID filters and failed current detail cannot select another customer', async () => {
  const f = fixture({ matter: { listSubscriptions: async input => page([{ ...current, customer_id: input.customerId ? 'other' : '42' }]) } });
  await assert.rejects(f.lookup(phone), { code: 'UPSTREAM_INVALID_RESPONSE' });
});

test('unknown/missing phones and empty source return not found only after a complete scan', async () => {
  for (const rows of [[], [{ ...current, phone: null }], [{ ...current, phone: '+971509876543' }]]) await assert.rejects(fixture({ rows }).lookup(phone), { code: 'CUSTOMER_NOT_FOUND' });
  await assert.rejects(fixture({ matter: { listSubscriptions: async () => ({ data: [], meta: { page: 1, page_size: 100, total_records: 0, total_pages: 0, next_page: null } }) } }).lookup(phone), { code: 'CUSTOMER_NOT_FOUND' });
});

test('source failure is not cached; an expired index is never used during a failed refresh', async () => {
  let clock = 1000, fail = false;
  const f = fixture({ clock: () => clock, matter: { getSubscription: async () => { if (fail) throw Error('private upstream error'); return { data: current }; } } });
  await f.lookup(phone); clock += 300000; fail = true;
  await assert.rejects(f.lookup(phone)); await assert.rejects(f.lookup(phone));
  fail = false; assert.equal((await f.lookup(phone)).subscription_id, '20');
});

test('one cancelled caller cannot cancel another caller sharing MATTER discovery', async () => {
  let finish, started;
  const began = new Promise(resolve => { started = resolve; });
  const waiting = new Promise(resolve => { finish = resolve; });
  let scans = 0;
  const f = fixture({ matter: {
    listSubscriptions: async input => { if (!input.customerId) { scans++; started(); await waiting; } return page([current]); },
  } });
  const controller = new AbortController();
  const first = f.lookup(phone, { signal: controller.signal });
  await began; const second = f.lookup(phone);
  controller.abort(); finish();
  await assert.rejects(first);
  assert.equal((await second).subscription_id, '20'); assert.equal(scans, 1);
});

test('a failed detail cancels sibling reads and no partial directory survives recovery', async () => {
  const rows = [current, { ...current, subscription_id: '21', customer_id: '43', phone: '+971509876543' }];
  let failing = true, active = 0;
  const f = fixture({ rows, matter: { getSubscription: async (identifier, { signal }) => {
    if (!failing) return { data: rows.find(row => row.subscription_id === identifier) };
    if (identifier === '21') throw Error('fixture source failed');
    active++;
    try { await new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason), { once: true }); }); }
    finally { active--; }
  } } });
  await assert.rejects(f.lookup(phone)); assert.equal(active, 0);
  failing = false; assert.equal((await f.lookup(phone)).subscription_id, '20');
});

test('the scan is bounded to 1000 subscriptions and eight simultaneous details, and cancellation does not expose partial results', async () => {
  const oversized = { data: [], meta: { page: 1, page_size: 100, total_records: 1001, total_pages: 11, next_page: 2 } };
  await assert.rejects(fixture({ matter: { listSubscriptions: async () => oversized } }).lookup(phone), { code: 'LOOKUP_LIMIT_EXCEEDED' });
  const rows = Array.from({ length: 24 }, (_, i) => ({ ...current, subscription_id: String(i + 1), phone: '+971509876543' }));
  let active = 0, maximum = 0;
  const f = fixture({ rows, matter: { getSubscription: async identifier => {
    active++; maximum = Math.max(maximum, active); await new Promise(resolve => setTimeout(resolve, 2)); active--;
    return { data: rows.find(row => row.subscription_id === identifier) };
  } } });
  await assert.rejects(f.lookup(phone), { code: 'CUSTOMER_NOT_FOUND' }); assert.equal(maximum, 8);
  const controller = new AbortController(); controller.abort();
  const stopped = fixture(); await assert.rejects(stopped.lookup(phone, { signal: controller.signal })); assert.equal(stopped.calls.length, 0);
});

test('cold HTTP-mode lookups reply preparing promptly and share background discovery until ready', async () => {
  let finish, reads = 0;
  const waiting = new Promise(resolve => { finish = resolve; });
  const f = fixture({ matter: { listSubscriptions: async () => { reads++; await waiting; return page([current]); } } });
  for (let i = 0; i < 2; i++) await assert.rejects(f.lookup(phone, { waitForDirectory: false }), { code: 'LOOKUP_PREPARING', statusCode: 503 });
  assert.equal(reads, 1);
  finish(); await f.lookup.warm();
  assert.equal((await f.lookup(phone, { waitForDirectory: false })).subscription_id, '20');
});

test('refresh keeps a valid complete index available, replaces it atomically and refuses expired fallback', async () => {
  let clock = 1000, fail = false;
  const f = fixture({ clock: () => clock, matter: { getSubscription: async () => { if (fail) throw Error('fixture failed'); return { data: current }; } } });
  await f.lookup.warm();
  fail = true; await assert.rejects(f.lookup.warm({ force: true })); fail = false;
  assert.equal((await f.lookup(phone, { waitForDirectory: false })).subscription_id, '20');
  fail = true; clock += 300000; await assert.rejects(f.lookup.warm({ force: true }));
  await assert.rejects(f.lookup(phone, { waitForDirectory: false }), /fixture failed/);
});

test('closing the web lookup aborts refresh workers and prevents another scan', async () => {
  let entered;
  const began = new Promise(resolve => { entered = resolve; });
  const f = fixture({ matter: { getSubscription: async (identifier, { signal }) => {
    entered(); await new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  } } });
  const warm = f.lookup.warm(); await began; f.lookup.close();
  await assert.rejects(warm, { code: 'MATTER_UNAVAILABLE' });
  await assert.rejects(f.lookup.warm(), { code: 'MATTER_UNAVAILABLE' });
});

test('a source scan lasting beyond 25 seconds completes outside the HTTP request and becomes usable', async () => {
  let delayed = false;
  const f = fixture({ matter: { listSubscriptions: async ({ signal }) => {
    if (!delayed) {
      delayed = true;
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, 26000);
        const abort = () => { clearTimeout(timer); reject(signal.reason); };
        signal.addEventListener('abort', abort, { once: true });
      });
    }
    return page([current]);
  } } });
  await assert.rejects(f.lookup(phone, { waitForDirectory: false }), { code: 'LOOKUP_PREPARING' });
  await f.lookup.warm();
  assert.equal((await f.lookup(phone, { waitForDirectory: false })).subscription_id, '20');
  f.lookup.close();
});
