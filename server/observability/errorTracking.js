import * as SentrySdk from '@sentry/node';

const sensitiveKey = /pass|secret|token|auth|cookie|session|key|otp|pin|signature|credential|email|phone|mobile|address|iban|card/i;
const emailPattern = /[A-Z0-9._%+-]+(?:@|%40)[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const phonePattern = /\+?\d[\d\s().-]{7,}\d/g;
const keptHeaders = new Set(['user-agent', 'content-type', 'content-length', 'x-request-id']);
const REDACTED = '[redacted]';

let sentry = null;

export function redactText(value) {
  if (typeof value !== 'string') return value;
  return value.replace(emailPattern, '[email]').replace(phonePattern, '[number]');
}

export function stripQuery(value) {
  return typeof value === 'string' ? value.replace(/((?:[a-z][a-z0-9+.-]*:\/\/|\/)[^\s?#]*)[?#][^\s]*/gi, '$1') : value;
}

export function redactValue(value, depth = 0) {
  if (depth > 6) return REDACTED;
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = sensitiveKey.test(key) ? REDACTED : redactValue(item, depth + 1);
  }
  return out;
}

export function scrubEvent(event) {
  if (!event || typeof event !== 'object') return event;
  if (event.request) {
    const headers = {};
    for (const [name, value] of Object.entries(event.request.headers || {})) {
      if (keptHeaders.has(name.toLowerCase())) headers[name] = value;
    }
    event.request = {
      method: event.request.method,
      headers,
    };
  }
  if (event.user) event.user = event.user.id ? { id: String(event.user.id) } : undefined;
  if (typeof event.message === 'string') event.message = redactText(event.message);
  for (const exception of event.exception?.values || []) {
    exception.value = redactText(exception.value);
    for (const frame of exception.stacktrace?.frames || []) {
      delete frame.vars;
      frame.context_line = redactText(frame.context_line);
      if (Array.isArray(frame.pre_context)) frame.pre_context = frame.pre_context.map(redactText);
      if (Array.isArray(frame.post_context)) frame.post_context = frame.post_context.map(redactText);
    }
  }
  for (const crumb of event.breadcrumbs || []) {
    crumb.message = redactText(stripQuery(crumb.message));
    if (crumb.data) {
      const data = { ...crumb.data };
      delete data['http.query'];
      delete data['http.fragment'];
      for (const key of ['url', 'from', 'to']) if (typeof data[key] === 'string') data[key] = stripQuery(data[key]);
      crumb.data = redactValue(data);
    }
  }
  if (event.extra) event.extra = redactValue(event.extra);
  if (event.contexts) event.contexts = redactValue(event.contexts);
  return event;
}

export function sampleRate(raw) {
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0;
}

export function errorTrackingOptions(env = process.env) {
  const dsn = String(env.SENTRY_DSN || '').trim();
  if (!dsn) return null;
  const release = /^[a-f0-9]{7,40}$/.test(env.MATTER_RELEASE_SHA || '') ? env.MATTER_RELEASE_SHA : undefined;
  return {
    dsn,
    environment: String(env.SENTRY_ENVIRONMENT || env.NODE_ENV || 'development').trim(),
    release,
    serverName: 'matter-admin',
    sendDefaultPii: false,
    includeLocalVariables: false,
    tracesSampleRate: sampleRate(env.SENTRY_TRACES_SAMPLE_RATE),
    initialScope: { tags: { service: 'matter-admin', role: env.MATTER_API_WEB_ONLY === '1' ? 'web' : 'legacy-jobs' } },
    integrations: (defaults) => defaults.filter((item) => !['OnUncaughtException', 'OnUnhandledRejection'].includes(item.name)),
    beforeSend: scrubEvent,
    beforeBreadcrumb: (crumb) => (crumb.category === 'console' ? null : crumb),
  };
}

export function initErrorTracking({ env = process.env, sdk = SentrySdk } = {}) {
  const options = errorTrackingOptions(env);
  if (!options) return false;
  try {
    sdk.init(options);
    sentry = sdk;
    return true;
  } catch (error) {
    console.warn('Error tracking is disabled: Sentry could not start.', error?.message);
    return false;
  }
}

export function errorTrackingEnabled() {
  return sentry !== null;
}

export function captureError(error, context = {}) {
  if (!sentry) return;
  try {
    sentry.captureException(error, { tags: context.tags, extra: context.extra, level: context.level });
  } catch {
  }
}

export async function captureFatal(error, kind, timeoutMs = 2000) {
  if (!sentry) return;
  captureError(error, { level: 'fatal', tags: { fatal: kind } });
  try {
    await sentry.flush(timeoutMs);
  } catch {
  }
}

export function errorTrackingMiddleware() {
  return (err, req, _res, next) => {
    const status = Number(err?.status ?? err?.statusCode ?? 500);
    if (!(status >= 400 && status < 500)) {
      captureError(err, {
        tags: {
          method: req.method,
          route: req.activityRoute?.path || 'unmatched',
          status_code: String(Number.isFinite(status) ? status : 500),
          request_id: req.requestId,
        },
      });
    }
    next(err);
  };
}

export function resetErrorTrackingForTests() {
  sentry = null;
}
