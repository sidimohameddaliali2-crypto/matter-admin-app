import api from '../../utils/api';
import { proofImageUrl } from '../../utils/dispatcher';
import { parseDeliveryInstant } from '../../utils/deliveryWindow';

const timeZone = 'Asia/Dubai';
const format = options => new Intl.DateTimeFormat('en-GB', { timeZone, ...options });
const day = format({ day: 'numeric', month: 'short', year: 'numeric' });
const shortDay = format({ day: 'numeric', month: 'short' });
const time = format({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const exact = format({ hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const precise = format({ hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23' });

export const deliveryDay = ms => day.format(ms);
export const deliveryShortDay = ms => shortDay.format(ms);
export const deliveryClock = ms => time.format(ms);
export const deliveryExactClock = ms => (ms % 1000 ? precise : exact).format(ms);
export const deliveryFullClock = ms => `${deliveryDay(ms)} · ${deliveryExactClock(ms)}`;

export function visibleEvidenceTime(value, reference) {
  const ms = parseDeliveryInstant(value);
  if (ms === null) return 'Not recorded';
  return reference !== null && deliveryDay(ms) === deliveryDay(reference)
    ? deliveryExactClock(ms)
    : deliveryFullClock(ms);
}

export function fullEvidenceTime(value) {
  const ms = parseDeliveryInstant(value);
  return ms === null ? 'Not recorded' : deliveryFullClock(ms);
}

export function resolveDeliveryPhotoUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return null;
  if (/^data:image\//i.test(url)) return url;
  // Legacy multipart completion persists a filename under the uploads mount.
  if (!/[\/:?#\\]/.test(url)) return proofImageUrl(url, api.defaults?.baseURL);
  try {
    const apiRoot = new URL(api.defaults?.baseURL || '/', window.location.href);
    apiRoot.pathname = apiRoot.pathname.replace(/\/api\/?$/, '').replace(/\/?$/, '/');
    apiRoot.search = '';
    apiRoot.hash = '';
    const resolved = new URL(url, apiRoot);
    return ['https:', 'http:'].includes(resolved.protocol) ? resolved.href : null;
  } catch {
    return null;
  }
}
