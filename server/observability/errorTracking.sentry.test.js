import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { gunzipSync } from 'node:zlib';
import * as Sentry from '@sentry/node';
import { captureFatal, errorTrackingMiddleware, initErrorTracking } from './errorTracking.js';

test('the real SDK delivers scrubbed events to the configured DSN', async (t) => {
  const envelopes = [];
  const collector = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      envelopes.push(req.headers['content-encoding'] === 'gzip' ? gunzipSync(body).toString() : body.toString());
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    });
  });
  await new Promise((resolve) => collector.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await Sentry.close(1000);
    await new Promise((resolve) => collector.close(resolve));
  });
  const { port } = collector.address();
  assert.equal(initErrorTracking({
    env: { SENTRY_DSN: `http://publickey@127.0.0.1:${port}/1`, NODE_ENV: 'test', MATTER_RELEASE_SHA: 'abc1234' },
  }), true);

  errorTrackingMiddleware()(new Error('Lookup failed for jane.doe@example.com'), { method: 'POST', activityRoute: { path: '/api/auth/login' }, requestId: 'req-9' }, {}, () => {});
  await captureFatal(new Error('worker crashed'), 'uncaughtException');

  const payload = envelopes.join('\n');
  assert.match(payload, /\[email\]/);
  assert.match(payload, /worker crashed/);
  assert.match(payload, /"release":"abc1234"/);
  assert.match(payload, /"route":"\/api\/auth\/login"/);
  assert.ok(!payload.includes('jane.doe@example.com'));
});
