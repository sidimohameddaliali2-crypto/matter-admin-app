import test from 'node:test';
import assert from 'node:assert/strict';
import {
  captureError,
  captureFatal,
  errorTrackingMiddleware,
  errorTrackingOptions,
  initErrorTracking,
  redactText,
  resetErrorTrackingForTests,
  sampleRate,
  scrubEvent,
} from './errorTracking.js';

const fakeSdk = () => {
  const calls = { init: [], capture: [], flush: [] };
  return {
    calls,
    init: (options) => calls.init.push(options),
    captureException: (error, hint) => calls.capture.push({ error, hint }),
    flush: async (timeout) => { calls.flush.push(timeout); return true; },
  };
};

test.afterEach(() => resetErrorTrackingForTests());

test('stays off without a DSN and never calls the SDK', () => {
  const sdk = fakeSdk();
  assert.equal(errorTrackingOptions({}), null);
  assert.equal(initErrorTracking({ env: { SENTRY_DSN: '  ' }, sdk }), false);
  assert.equal(sdk.calls.init.length, 0);
  captureError(new Error('ignored'));
  assert.equal(sdk.calls.capture.length, 0);
});

test('builds privacy-safe options from the environment', () => {
  const options = errorTrackingOptions({
    SENTRY_DSN: 'https://public@example.invalid/1',
    NODE_ENV: 'production',
    MATTER_RELEASE_SHA: 'abc1234',
    SENTRY_TRACES_SAMPLE_RATE: '0.05',
    MATTER_API_WEB_ONLY: '1',
  });
  assert.equal(options.environment, 'production');
  assert.equal(options.release, 'abc1234');
  assert.equal(options.sendDefaultPii, false);
  assert.equal(options.includeLocalVariables, false);
  assert.equal(options.tracesSampleRate, 0.05);
  assert.equal(options.initialScope.tags.role, 'web');
  const kept = options.integrations([{ name: 'Http' }, { name: 'OnUncaughtException' }, { name: 'OnUnhandledRejection' }]);
  assert.deepEqual(kept.map((item) => item.name), ['Http']);
  assert.equal(options.beforeBreadcrumb({ category: 'console', message: 'login a@b.co' }), null);
});

test('rejects an invalid release and sample rate', () => {
  const options = errorTrackingOptions({ SENTRY_DSN: 'https://k@example.invalid/1', MATTER_RELEASE_SHA: 'main; rm', SENTRY_TRACES_SAMPLE_RATE: '7' });
  assert.equal(options.release, undefined);
  assert.equal(options.tracesSampleRate, 0);
  assert.equal(sampleRate('abc'), 0);
  assert.equal(sampleRate('1'), 1);
});

test('scrubs request bodies, secrets and contact details from events', () => {
  const event = scrubEvent({
    message: 'Failed for driver jane.doe@example.com on +971 50 123 4567',
    request: {
      method: 'POST',
      url: 'https://matterapp.online/api/auth/login?token=abc',
      data: { email: 'jane.doe@example.com', password: 'hunter2' },
      cookies: { session: 'x' },
      query_string: 'token=abc',
      headers: { Authorization: 'Bearer abc', Cookie: 's=1', 'User-Agent': 'okhttp', 'X-Request-ID': 'r1' },
    },
    user: { id: 42, email: 'jane.doe@example.com', ip_address: '1.2.3.4' },
    exception: { values: [{ value: 'Duplicate key jane.doe@example.com', stacktrace: { frames: [{ vars: { password: 'x' }, context_line: "const owner = 'jane.doe@example.com';" }] } }] },
    breadcrumbs: [{ message: 'call 0501234567', data: { apiKey: 'k', url: '/x' } }],
    extra: { customer: { phone: '0501234567', name: 'Jane' }, jwtToken: 'abc' },
  });
  const serialized = JSON.stringify(event);
  for (const secret of ['hunter2', 'jane.doe@example.com', 'Bearer abc', 'token=abc', '1.2.3.4', '123 4567', '0501234567']) {
    assert.ok(!serialized.includes(secret), `leaked ${secret}`);
  }
  assert.deepEqual(event.request, {
    method: 'POST',
    headers: { 'User-Agent': 'okhttp', 'X-Request-ID': 'r1' },
  });
  assert.deepEqual(event.user, { id: '42' });
  assert.equal(event.extra.customer.name, 'Jane');
  assert.equal(event.breadcrumbs[0].data.url, '/x');
  assert.equal(event.exception.values[0].stacktrace.frames[0].vars, undefined);
});

test('drops concrete request paths and strips query strings from outgoing call breadcrumbs', () => {
  const event = scrubEvent({
    request: { method: 'GET', url: 'https://matterapp.online/api/customers/email/jane%40example.com', headers: {} },
    breadcrumbs: [
      { category: 'http', message: 'GET https://maps.googleapis.com/maps/api/geocode/json?address=Villa%2012&key=AIzaSecret failed. Why?', data: { url: 'https://maps.googleapis.com/maps/api/geocode/json?address=Villa%2012&key=AIzaSecret', 'http.query': 'address=Villa%2012&key=AIzaSecret', 'http.fragment': 'x', method: 'GET' } },
      { category: 'navigation', data: { from: '/api/member/auth/invite/abc?token=t1', to: '/x#frag' } },
    ],
    message: 'Lookup /api/customers/email/jane%40example.com failed',
  });
  const serialized = JSON.stringify(event);
  for (const secret of ['AIzaSecret', 'Villa', 'jane%40example.com', 'token=t1', 'frag']) assert.ok(!serialized.includes(secret), `leaked ${secret}`);
  assert.deepEqual(event.request, { method: 'GET', headers: {} });
  assert.equal(event.breadcrumbs[0].data.url, 'https://maps.googleapis.com/maps/api/geocode/json');
  assert.equal(event.breadcrumbs[0].message, 'GET https://maps.googleapis.com/maps/api/geocode/json failed. Why?');
  assert.deepEqual(event.breadcrumbs[1].data, { from: '/api/member/auth/invite/abc', to: '/x' });
});

test('leaves ordinary text alone', () => {
  assert.equal(redactText('Cannot read properties of undefined (reading "bag")'), 'Cannot read properties of undefined (reading "bag")');
  assert.equal(redactText('E11000 at line 12'), 'E11000 at line 12');
});

test('middleware reports server errors but not client errors, and always passes the error on', () => {
  const sdk = fakeSdk();
  assert.equal(initErrorTracking({ env: { SENTRY_DSN: 'https://k@example.invalid/1' }, sdk }), true);
  const middleware = errorTrackingMiddleware();
  const req = { method: 'GET', activityRoute: { path: '/api/bags/:id' }, requestId: 'req-1' };
  const forwarded = [];
  const serverError = new Error('boom');
  const notFound = Object.assign(new Error('missing'), { status: 404 });
  const upstream = Object.assign(new Error('bad gateway'), { statusCode: 502 });
  for (const error of [serverError, notFound, upstream]) middleware(error, req, {}, (value) => forwarded.push(value));
  assert.deepEqual(forwarded, [serverError, notFound, upstream]);
  assert.deepEqual(sdk.calls.capture.map((call) => call.error), [serverError, upstream]);
  assert.deepEqual(sdk.calls.capture[0].hint.tags, { method: 'GET', route: '/api/bags/:id', status_code: '500', request_id: 'req-1' });
});

test('a failing SDK never breaks the request path', () => {
  const sdk = { ...fakeSdk(), captureException: () => { throw new Error('transport down'); } };
  initErrorTracking({ env: { SENTRY_DSN: 'https://k@example.invalid/1' }, sdk });
  let passed = false;
  errorTrackingMiddleware()(new Error('boom'), { method: 'GET' }, {}, () => { passed = true; });
  assert.equal(passed, true);
});

test('a failing init leaves tracking off', () => {
  const sdk = { ...fakeSdk(), init: () => { throw new Error('bad dsn'); } };
  assert.equal(initErrorTracking({ env: { SENTRY_DSN: 'nonsense' }, sdk }), false);
});

test('fatal errors are flushed with a bounded wait before exit', async () => {
  const sdk = fakeSdk();
  initErrorTracking({ env: { SENTRY_DSN: 'https://k@example.invalid/1' }, sdk });
  await captureFatal(new Error('crash'), 'uncaughtException');
  assert.equal(sdk.calls.capture[0].hint.level, 'fatal');
  assert.deepEqual(sdk.calls.capture[0].hint.tags, { fatal: 'uncaughtException' });
  assert.deepEqual(sdk.calls.flush, [2000]);
});
