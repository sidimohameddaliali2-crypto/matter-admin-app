import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createGallaboxSubscriptionLookupRouter } from './gallaboxSubscriptionLookup.js';

const key = 'fixture-key-'.repeat(6);
async function fixture(options, work) {
  const app = express(); app.use('/api/integrations/gallabox', createGallaboxSubscriptionLookupRouter(options));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/integrations/gallabox/subscription-lookup`;
  const call = (body = { phone: '+971501234567' }, headers = { 'x-api-key': key }) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  try { await work(call); } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}

test('disabled/wrong/staff/broad delivery keys cannot access the lookup; revoked key takes effect', async () => {
  let reads = 0;
  await fixture({ env: {}, lookup: async () => { reads++; } }, async call => assert.equal((await call()).status, 503));
  const env = { GALLABOX_SUBSCRIPTION_LOOKUP_KEY: key, DELIVERY_API_KEY: 'unrelated-key' };
  await fixture({ env, lookup: async () => { reads++; return { subscription_id: 'fixture' }; } }, async call => {
    for (const headers of [{}, { Authorization: 'Bearer staff-token' }, { 'x-api-key': 'unrelated-key' }]) assert.equal((await call(undefined, headers)).status, 401);
    assert.equal(reads, 0); assert.equal((await call()).status, 200);
    env.GALLABOX_SUBSCRIPTION_LOOKUP_KEY = key + '-rotated'; assert.equal((await call()).status, 401);
  });
});

test('input and body validation run before source reads; errors never echo credentials/provider bodies', async () => {
  let reads = 0;
  await fixture({ env: { GALLABOX_SUBSCRIPTION_LOOKUP_KEY: key }, lookup: async () => { reads++; throw Error('provider-secret@example.invalid ' + key); } }, async call => {
    for (const body of [{}, { phone: 123 }, { phone: '123' }, { phone: '+971501234567', extra: true }, [], '{invalid']) assert.equal((await call(body)).status, 400);
    assert.equal(reads, 0);
    const response = await call(); assert.equal(response.status, 503);
    const text = await response.text(); assert.equal(text.includes(key), false); assert.equal(text.includes('provider-secret'), false);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  });
});

test('successful reply has verified IDs/status and safe business errors retain their codes', async () => {
  await fixture({ env: { GALLABOX_SUBSCRIPTION_LOOKUP_KEY: key }, lookup: async (phone, { signal }) => {
    assert.equal(phone, '+971501234567'); assert.ok(signal instanceof AbortSignal);
    return { customer_id: '42', subscription_id: '20', subscription_status: 'active' };
  } }, async call => {
    const response = await call(); const body = await response.json();
    assert.equal(body.success, true); assert.equal(body.data.subscription_id, '20'); assert.equal(body.source, 'matter');
    assert.equal(JSON.stringify(body).includes('+971'), false);
  });
  await fixture({ env: { GALLABOX_SUBSCRIPTION_LOOKUP_KEY: key }, lookup: async () => { throw Object.assign(Error('private source'), { code: 'AMBIGUOUS_CUSTOMER', statusCode: 409 }); } },
    async call => { const response = await call(); assert.equal(response.status, 409); assert.equal((await response.json()).code, 'AMBIGUOUS_CUSTOMER'); });
});

test('concurrent and per-minute limits bound authenticated reads without timers or writes', async () => {
  let finish; const waiting = new Promise(resolve => { finish = resolve; });
  let started = 0;
  await fixture({ env: { GALLABOX_SUBSCRIPTION_LOOKUP_KEY: key }, lookup: async () => { started++; await waiting; return {}; } }, async call => {
    const first = call(), second = call();
    while (started < 2) await new Promise(resolve => setTimeout(resolve, 5));
    const limited = await call(); assert.equal(limited.status, 429); finish(); await Promise.all([first, second]);
  });
  let now = 100000, reads = 0;
  await fixture({ env: { GALLABOX_SUBSCRIPTION_LOOKUP_KEY: key }, clock: () => now, lookup: async () => { reads++; return {}; } }, async call => {
    for (let i = 0; i < 60; i++) assert.equal((await call()).status, 200);
    assert.equal((await call()).status, 429); assert.equal(reads, 60);
    now += 60000; assert.equal((await call()).status, 200);
  });
});

test('deadline returns a safe timeout and keeps unfinished source work inside the concurrency bound', async () => {
  let finish; const waiting = new Promise(resolve => { finish = resolve; });
  await fixture({ env: { GALLABOX_SUBSCRIPTION_LOOKUP_KEY: key }, timeoutMs: 25, lookup: async () => { await waiting; return {}; } }, async call => {
    for (let i = 0; i < 2; i++) { const response = await call(); assert.equal(response.status, 504); assert.equal((await response.json()).code, 'LOOKUP_TIMEOUT'); }
    assert.equal((await call()).status, 429); finish();
  });
});
