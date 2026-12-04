import express from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import matter from '../services/matterApiService.js';
import { createGallaboxSubscriptionLookup, normalizeLookupPhone } from '../services/gallaboxSubscriptionLookup.js';

const hash = value => createHash('sha256').update(value).digest();
const messages = {
  INVALID_PHONE: 'Provide one international phone number.',
  CUSTOMER_NOT_FOUND: 'No customer phone matches in the verified MATTER subscription directory.',
  AMBIGUOUS_CUSTOMER: 'Multiple customer matches require staff review.',
  IDENTITY_UNVERIFIED: 'The phone and MATTER customer link could not be verified.',
  AMBIGUOUS_SUBSCRIPTION: 'Multiple subscription candidates require staff review.',
  CURRENT_SUBSCRIPTION_UNVERIFIED: 'Current subscription dates could not be verified.',
  NO_CURRENT_SUBSCRIPTION: 'No single active or paused subscription covers today. This does not establish delivery entitlement.',
  LOOKUP_LIMIT_EXCEEDED: 'Lookup exceeds the bounded read limit.',
  UPSTREAM_INVALID_RESPONSE: 'MATTER lookup could not be verified.',
  UPSTREAM_CHANGED: 'MATTER changed during lookup. Retry later.',
  LOOKUP_TIMEOUT: 'MATTER lookup timed out. Retry later.',
  LOOKUP_PREPARING: 'MATTER phone search is preparing. Retry in 10 seconds.',
  MATTER_UNAVAILABLE: 'MATTER lookup is unavailable. Retry later.',
};

export function createGallaboxSubscriptionLookupRouter({ env = process.env, clock = () => Date.now(), lookup, timeoutMs = 8000, schedule = setInterval, cancelSchedule = clearInterval } = {}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 8000) throw Error('Invalid lookup deadline');
  const router = express.Router();
  const resolve = lookup || createGallaboxSubscriptionLookup({ matter });
  const configured = () => typeof env.GALLABOX_SUBSCRIPTION_LOOKUP_KEY === 'string'
    && env.GALLABOX_SUBSCRIPTION_LOOKUP_KEY.length >= 32 && env.GALLABOX_SUBSCRIPTION_LOOKUP_KEY.length <= 256;
  let timer;
  if (env.MATTER_API_WEB_ONLY === '1' && env.LOCAL_PREVIEW_MODE !== '1' && configured() && resolve.warm) {
    const refresh = () => { if (configured()) void resolve.warm({ force: true }).catch(() => {}); };
    refresh(); timer = schedule(refresh, 120000); timer.unref?.();
  }
  router.close = () => { if (timer !== undefined) cancelSchedule(timer); resolve.close?.(); };
  let windowStart = 0, used = 0, active = 0;
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    const key = env.GALLABOX_SUBSCRIPTION_LOOKUP_KEY;
    if (typeof key !== 'string' || key.length < 32 || key.length > 256) return res.status(503).json({ success: false, code: 'LOOKUP_NOT_CONFIGURED' });
    const provided = req.get('x-api-key');
    if (typeof provided !== 'string' || provided.length > 256 || !timingSafeEqual(hash(provided), hash(key))) return res.status(401).json({ success: false, code: 'UNAUTHORIZED' });
    next();
  });
  router.post('/subscription-lookup', express.json({ limit: '2kb' }), async (req, res) => {
    if (!req.body || Array.isArray(req.body) || Object.keys(req.body).length !== 1 || Object.keys(req.query).length) return res.status(400).json({ success: false, code: 'INVALID_PHONE' });
    try { normalizeLookupPhone(req.body.phone); } catch { return res.status(400).json({ success: false, code: 'INVALID_PHONE' }); }
    const now = clock();
    if (now - windowStart >= 60000 || now < windowStart) { windowStart = now; used = 0; }
    if (used >= 60 || active >= 2) return res.set('Retry-After', '60').status(429).json({ success: false, code: 'RATE_LIMITED' });
    used++; active++;
    const signal = AbortSignal.timeout(timeoutMs);
    const pending = Promise.resolve().then(() => resolve(req.body.phone, { signal, waitForDirectory: false })).finally(() => { active--; });
    let onTimeout;
    const deadline = new Promise((resolve, reject) => { onTimeout = () => reject(signal.reason); signal.addEventListener('abort', onTimeout, { once: true }); });
    try {
      const data = await Promise.race([pending, deadline]);
      signal.throwIfAborted();
      res.json({ success: true, data, source: 'matter', checked_at: new Date(clock()).toISOString() });
    } catch (error) {
      const code = signal.aborted ? 'LOOKUP_TIMEOUT' : Object.hasOwn(messages, error.code) ? error.code : 'MATTER_UNAVAILABLE';
      const status = code === 'LOOKUP_TIMEOUT' ? 504 : Object.hasOwn(messages, code)
        && Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode <= 599 ? error.statusCode : 503;
      if (code === 'LOOKUP_PREPARING') res.set('Retry-After', '10');
      res.status(status).json({ success: false, code, message: messages[code] || 'Lookup unavailable. Retry later.' });
    } finally { signal.removeEventListener('abort', onTimeout); }
  });
  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.type === 'entity.too.large' ? 413 : 400).json({ success: false, code: 'INVALID_REQUEST' });
  });
  return router;
}
