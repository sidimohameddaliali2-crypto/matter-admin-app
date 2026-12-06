import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createTraceabilityRouter } from './traceability.js';

test('activity history passes the date and person filters and rejects a bad date', async (t) => {
  const calls = [];
  const app = express();
  app.use('/api/traceability', createTraceabilityRouter({
    authenticate: (_req, _res, next) => next(),
    authorize: (_req, _res, next) => next(),
    activityReader: async (input) => { calls.push(input); return { events: [], nextCursor: null }; },
  }));
  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/traceability/activity`;
  const ok = await fetch(`${base}?since=2026-12-06T00:00:00%2B04:00&person=${encodeURIComponent(' Mariam Haddad ')}`);
  assert.equal(ok.status, 200);
  assert.equal(calls[0].since, '2026-12-05T20:00:00.000Z');
  assert.equal(calls[0].person, 'Mariam Haddad');
  const bad = await fetch(`${base}?since=yesterday-ish`);
  assert.equal(bad.status, 400);
  assert.equal(calls.length, 1);
});
