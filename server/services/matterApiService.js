import { instrumentAxios } from '../observability/axiosTrace.js';
import axios from 'axios';
import dotenv from 'dotenv';
import crypto from 'crypto';
import { cacheGet, cacheSet } from '../config/cache.js';
import { boundedMap } from './boundedMap.js';
import { normalizeMatterAllergens } from './matterAllergens.js';
import { menuNutritionForDate } from './menuPlanSchedule.js';
import { isDateKey } from '../utils/businessDate.js';
import { readMatterGet } from './matterReadRetry.js';
import { observeWebsiteDeadline, websiteDeadlineSource, withholdOverlappingWebsiteDeadlines } from './matterBookingDeadline.js';
import { resolveMatterDeliveryAddress, resolveMatterDeliveryForDate, matterMealContract, matterWeekendEnabled, matterDoubleDeliveryDates } from './matterSubscriptionContract.js';

const NUTRITION_CACHE_TTL_SECONDS = 15 * 60;

dotenv.config();

const MATTER_ERROR_MESSAGES = {
  UNAUTHENTICATED: 'Matter API token is missing or invalid.',
  WRITE_NOT_ALLOWED: 'Matter restricts pause writes to a single pilot customer right now — this subscription is not yet in scope for write access.',
};

export function describeMatterApiError(error) {
  const code = error?.response?.data?.error?.code;
  const rawMessage = error?.response?.data?.error?.message || error?.response?.data?.message;
  if (code && MATTER_ERROR_MESSAGES[code]) return MATTER_ERROR_MESSAGES[code];
  if (rawMessage) return rawMessage;
  if (code) return `Matter API error: ${code}`;
  return null;
}

const formatAddress = (addr) => {
  if (!addr) return '';
  return [addr.building, addr.unit ? `Unit ${addr.unit}` : null, addr.floor, addr.area, addr.emirate]
    .filter(Boolean)
    .join(', ');
};

const ADDRESS_COMPLETENESS_FIELDS = ['area', 'building', 'street', 'unit', 'floor'];
const addressCompleteness = (addr) => ADDRESS_COMPLETENESS_FIELDS.filter((f) => addr?.[f]).length;

export function selectBestAddress(addresses) {
  const list = Array.isArray(addresses) ? addresses : [];
  if (list.length === 0) return null;

  const current = list.find((a) => a.current_delivery_address === true);
  if (current) return current;

  const active = list.filter((a) => a.status === 'active');
  const pool = active.length > 0 ? active : list;
  const primary = pool.find((a) => a.type === 'primary' && addressCompleteness(a) > 0);
  if (primary) return primary;
  return pool.reduce((best, a) => (addressCompleteness(a) > addressCompleteness(best) ? a : best), pool[0]);
}


const activeDeliveryDates = (subscription) => (subscription?.delivery_schedule || [])
  .filter((entry) => entry?.status === 'active' && entry?.date)
  .map((entry) => String(entry.date).slice(0, 10))
  .sort();
const deliverySubscriptionStatuses = ['active', 'paused', 'cancelled'];
const deliverySubscriptionKey = (subscription) => subscription.customer_id == null || subscription.subscription_id == null
  ? null : JSON.stringify([String(subscription.customer_id), String(subscription.subscription_id)]);
const activatedDeliverySubscriptions = (subscriptions) => {
  const byId = new Map(subscriptions
    .filter(subscription => deliverySubscriptionStatuses.includes(subscription.subscription_status) && deliverySubscriptionKey(subscription))
    .map(subscription => [deliverySubscriptionKey(subscription), subscription]));
  const byPredecessor = new Map();
  for (const sub of byId.values()) {
    const key = deliverySubscriptionKey({ customer_id: sub.customer_id, subscription_id: sub.replaces_subscription_id });
    if (!key) continue;
    if (!byPredecessor.has(key)) byPredecessor.set(key, []);
    byPredecessor.get(key).push(sub);
  }
  return { byId, byPredecessor };
};
const activatedSuccessorFor = (root, activated) => {
  const successors = activated.byPredecessor.get(deliverySubscriptionKey(root)) || [];
  if (successors.length > 1) throw Object.assign(new Error('Multiple activated Matter renewals match this subscription.'), { statusCode: 409 });
  return successors[0] || (root.upcoming_plan && activated.byId.get(deliverySubscriptionKey(root.upcoming_plan)));
};
const resolveRenewalBoundary = (root, activated) => {
  const successor = activatedSuccessorFor(root, activated);
  if (!successor) {
    if (!root.upcoming_plan) return { effectiveRoot: root, nextStart: null, standalone: false };
    const embedded = menuNutritionForDate(buildNutritionResult(root), root.upcoming_plan.starting_date);
    return { effectiveRoot: root, nextStart: embedded.starting_date, standalone: false };
  }
  const nextStart = String(successor.starting_date ?? '').slice(0, 10);
  if (!isDateKey(nextStart) || String(successor.customer_id) !== String(root.customer_id)
    || String(successor.subscription_id) === String(root.subscription_id)
    || String(successor.replaces_subscription_id ?? '') !== String(root.subscription_id)) {
    throw Object.assign(new Error('The activated Matter renewal or its start date could not be verified.'), { statusCode: 409 });
  }
  return { effectiveRoot: { ...root, upcoming_plan: null, next_subscription_starting_date: nextStart }, nextStart, standalone: true };
};
const canSupplyDelivery = (subscription, date) =>
  (deliverySubscriptionStatuses.includes(subscription.subscription_status)
    && (!subscription.cycle_end_date || String(subscription.cycle_end_date).slice(0, 10) >= date))
  || (subscription.upcoming_plan && (!subscription.upcoming_plan.cycle_end_date
    || String(subscription.upcoming_plan.cycle_end_date).slice(0, 10) >= date));

export const buildNutritionResult = (subscription, upcoming = false, parentSubscriptionId = null, serviceDate = null) => ({
  ...(subscription.next_subscription_starting_date && { next_subscription_starting_date: subscription.next_subscription_starting_date }),
  replaces_subscription_id: subscription.replaces_subscription_id ?? null,
  starting_date: subscription.starting_date ? String(subscription.starting_date).slice(0, 10) : null,
  is_upcoming_plan: upcoming,
  source_parent_subscription_id: parentSubscriptionId,
  upcoming_plan: !upcoming && subscription.upcoming_plan ? buildNutritionResult(subscription.upcoming_plan, true, subscription.subscription_id, serviceDate) : null,
  delivery_address_resolution: serviceDate ? resolveMatterDeliveryForDate(subscription, serviceDate) : resolveMatterDeliveryAddress(subscription.customer_addresses),
  meal_contract: matterMealContract(subscription),
  double_delivery_dates: matterDoubleDeliveryDates(subscription),
  source_fetched_at: new Date().toISOString(),
  source_updated_at: subscription.updated_at ?? null,
  subscription_id: subscription.subscription_id,
  customer_id: subscription.customer_id ?? null,
  macros: subscription.macros || null,
  total_calories: subscription.total_calories ?? null,
  snacks_per_day: subscription.snacks_per_day ?? null,
  plan_name: subscription.plan?.name ?? null,
  meal_frequency: subscription.plan?.meal_frequency ?? null,
  breakfast_included: typeof subscription.breakfast_included === 'boolean' ? subscription.breakfast_included : null,
  active_delivery_dates: Array.isArray(subscription.delivery_schedule)
    ? activeDeliveryDates(subscription)
    : null,
  paused_delivery_dates: Array.isArray(subscription.delivery_schedule)
    ? [...new Set([...subscription.delivery_schedule.filter(day => day.status === 'paused').map(day => String(day.date).slice(0, 10)),
      ...(subscription.pauses?.paused_days || []).map(day => String(day).slice(0, 10))])] : null,
  reserved_resume_dates: Array.isArray(subscription.pauses?.resumed_days) ? subscription.pauses.resumed_days.map(day => String(day).slice(0, 10)) : null,
  weekend_enabled: Array.isArray(subscription.delivery_schedule) ? matterWeekendEnabled(subscription) : null,
  cycle_end_date: subscription.cycle_end_date ? String(subscription.cycle_end_date).slice(0, 10) : null,
  customer_addresses: subscription.customer_addresses || [],
  delivery_window: serviceDate ? resolveMatterDeliveryForDate(subscription, serviceDate).window : subscription.delivery_window || null,
  exclusions: Array.isArray(subscription.exclusions) ? subscription.exclusions.map((ex) => ex.title).filter(Boolean) : null,
  allergens: normalizeMatterAllergens(subscription.allergens),
  customer_email: subscription.email ?? null,
  customer_name: subscription.name || null,
  phone: subscription.phone || null
});

class MatterApiService {
  constructor() {
    this.baseURL = process.env.MATTER_API_BASE_URL;
    this.token = process.env.MATTER_API_TOKEN;
  }

  client() {
    if (!this.baseURL || !this.token) {
      throw new Error('Matter API is not configured (missing MATTER_API_BASE_URL or MATTER_API_TOKEN)');
    }

    return instrumentAxios(axios.create({
      baseURL: this.baseURL,
      headers: { Authorization: `Bearer ${this.token}` },
      timeout: 15000
    }), 'matter-nutrition');
  }

  async listSubscriptions({ page = 1, pageSize = 50, email, customerId, updatedSince, signal } = {}) {
    const response = await readMatterGet(this.client(), '/subscriptions', {
      signal,
      params: {
        page,
        page_size: pageSize,
        email,
        customer_id: customerId,
        updated_since: updatedSince
      }
    });

    return response.data;
  }

  async getSubscription(subscriptionId, { signal } = {}) {
    const response = await readMatterGet(this.client(), `/subscriptions/${subscriptionId}`, { signal });
    return response.data;
  }

  async getSubscriptionNutritionByEmail(email) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const cacheKey = `matter:nutrition:v5:email:${normalizedEmail}`;
    const cached = normalizedEmail ? await cacheGet(cacheKey) : null;
    if (cached) return cached;

    const list = await this.listSubscriptions({ email, pageSize: 1 });
    const match = list?.data?.[0];
    if (!match) return null;

    const detail = await this.getSubscription(match.subscription_id);
    const subscription = detail?.data;
    if (!subscription) return null;

    const result = buildNutritionResult(subscription);

    if (normalizedEmail) await cacheSet(cacheKey, result, NUTRITION_CACHE_TTL_SECONDS);
    return result;
  }

  async getSubscriptionNutritionBySubscriptionId(subscriptionId) {
    if (!subscriptionId) return null;
    const cacheKey = `matter:nutrition:v5:sub:${subscriptionId}`;
    const cached = await cacheGet(cacheKey);
    if (cached) return cached;

    const detail = await this.getSubscription(subscriptionId);
    const subscription = detail?.data;
    if (!subscription) return null;

    const result = buildNutritionResult(subscription);

    await cacheSet(cacheKey, result, NUTRITION_CACHE_TTL_SECONDS);
    return result;
  }

  async getSubscriptionNutritionByCustomerId(customerId) {
    if (!customerId) return null;
    const cacheKey = `matter:nutrition:v5:cust:${customerId}`;
    const cached = await cacheGet(cacheKey);
    if (cached) return cached;

    const list = await this.listSubscriptions({ customerId, pageSize: 10 });
    const rows = list?.data || [];
    const match = rows.find((row) => row.subscription_status === 'active') || rows[0];
    if (!match) return null;

    const detail = await this.getSubscription(match.subscription_id);
    const subscription = detail?.data;
    if (!subscription) return null;

    const result = buildNutritionResult(subscription);
    await cacheSet(cacheKey, result, NUTRITION_CACHE_TTL_SECONDS);
    return result;
  }

  async getKitchenNutrition({ subscriptionId, customerId, email, date } = {}) {
    try {
      const normalize = (value) => String(value || '').trim().toLowerCase();
      const fail = (message) => { const error = new Error(message); error.statusCode = 409; throw error; };
      const one = (list) => {
        const rows = list?.data || [];
        const active = rows.filter((row) => row.subscription_status === 'active');
        const current = rows.filter(row => ['active', 'paused'].includes(row.subscription_status));
        const candidates = active.length === 1 ? active : current.length ? current : rows;
        if (Number(list?.meta?.total_pages || 1) === 1) {
          if (current.length === 2) {
            const [a, b] = current;
            if (a.customer_id != null && String(a.customer_id) === String(b.customer_id)) {
              if (String(a.replaces_subscription_id ?? '') === String(b.subscription_id)) return a;
              if (String(b.replaces_subscription_id ?? '') === String(a.subscription_id)) return b;
            }
          }
          if (candidates.length === 1) return candidates[0];
        }
        fail('Kitchen subscription lookup is missing or ambiguous; verify the Matter customer ID and website email.');
      };
      const load = async (id) => {
        const data = (await this.getSubscription(id))?.data;
        if (!data || String(data.subscription_id) !== String(id)) fail('The current Matter subscription could not be verified.');
        return data;
      };
      const loadPrimary = async (row, rows) => {
        const source = await load(row.subscription_id);
        const successor = activatedSuccessorFor(source, activatedDeliverySubscriptions(rows));
        if (!successor) return source;
        const renewal = await load(successor.subscription_id);
        if (String(renewal.customer_id) !== String(source.customer_id)
          || String(renewal.subscription_id) === String(source.subscription_id)
          || String(renewal.replaces_subscription_id) !== String(source.subscription_id)) {
          fail('The activated Matter renewal could not be verified.');
        }
        return renewal;
      };
      const byCustomer = async (id) => {
        if (!String(id ?? '').trim()) fail('Permanent Matter customer ID is missing. Verify this account in Matter.');
        const list = await this.listSubscriptions({ customerId: id, pageSize: 100 });
        if (list?.success !== false && Array.isArray(list?.data) && !list.data.length && Number(list.meta?.total_pages || 1) === 1) {
          const error = new Error('No current subscription is returned by Matter. The saved customer ID is retained for renewal.');
          error.statusCode = 404;
          error.code = 'MATTER_SUBSCRIPTION_UNAVAILABLE';
          throw error;
        }
        if (date) {
          if (list?.success === false || !Array.isArray(list?.data) || Number(list.meta?.total_pages || 1) > 1) {
            fail('Matter subscriptions could not be verified for this delivery date.');
          }
          const candidates = list.data.filter(row => deliverySubscriptionStatuses.includes(row.subscription_status)
            || row.upcoming_plan);
          const roots = await boundedMap(candidates, 5, async row => {
            const data = await load(row.subscription_id);
            if (String(data.customer_id ?? '') !== String(id)) fail('Matter customer identity could not be verified.');
            return { ...data, email: data.email || row.email, subscription_status: data.subscription_status || row.subscription_status };
          });
          const activated = activatedDeliverySubscriptions(roots);
          const scheduled = roots.flatMap(root => {
            const { effectiveRoot, nextStart, standalone } = resolveRenewalBoundary(root, activated);
            if (standalone && date >= nextStart) return [];
            const plan = menuNutritionForDate(buildNutritionResult(effectiveRoot), date);
            if (plan.starting_date && date < plan.starting_date) return [];
            if (!Array.isArray(plan.active_delivery_dates)) fail('Matter delivery schedule could not be verified.');
            return plan.active_delivery_dates.includes(date) ? [{ root: effectiveRoot, plan }] : [];
          });
          const matches = scheduled.filter(({ plan }) => !plan.cycle_end_date || date <= plan.cycle_end_date);
          if (!matches.length && scheduled.length) {
            fail('Matter lists this delivery beyond its plan cycle. Verify the scheduled date and cycle in Matter before editing.');
          }
          if (matches.length !== 1) fail('Matter could not verify one active delivery for this customer/date.');
          return matches[0].root;
        }
        const row = one(list);
        const data = await loadPrimary(row, list.data);
        if (String(data.customer_id ?? '') !== String(id)) fail('Matter customer identity does not match the requested permanent ID.');
        return data;
      };
      let subscription;
      const requestedEmail = normalize(email);
      if (customerId) subscription = await byCustomer(customerId);
      else if (requestedEmail) {
        const list = await this.listSubscriptions({ email: requestedEmail, pageSize: 100 });
        if ((list?.data || []).length) {
          if (date) {
            const ids = new Set(list.data.map(row => String(row.customer_id ?? '').trim()));
            if (list.success === false || Number(list.meta?.total_pages || 1) !== 1 || ids.size !== 1 || ids.has('')
              || list.data.some(row => normalize(row.email) !== requestedEmail)) fail('Matter email/customer identity is missing or ambiguous.');
            subscription = await byCustomer([...ids][0]);
          } else {
            const row = one(list);
            if (normalize(row.email) !== requestedEmail) fail('Matter subscription email does not match the requested customer.');
            subscription = await loadPrimary(row, list.data);
            if (normalize(subscription.email) !== requestedEmail) fail('Matter subscription email does not match the requested customer.');
          }
        } else if (subscriptionId) {
          const legacy = await load(subscriptionId);
          subscription = await byCustomer(legacy.customer_id);
        } else one(list);
      } else if (subscriptionId) {
        const legacy = await load(subscriptionId);
        subscription = await byCustomer(legacy.customer_id);
      } else fail('A Matter customer ID or verified website email is required.');
      if (!String(subscription?.customer_id ?? '').trim()) fail('Permanent Matter customer ID is missing. Verify this account in Matter.');
      const nutrition = buildNutritionResult(subscription, false, null, date || null);
      if (!date) return nutrition;
      const selected = menuNutritionForDate(nutrition, date);
      if (!selected.active_delivery_dates?.includes(date) || (selected.starting_date && date < selected.starting_date)
        || (selected.cycle_end_date && date > selected.cycle_end_date)) fail('Matter could not verify one active delivery for this customer/date.');
      return selected;
    } catch (error) {
      if (!error.isAxiosError) throw error;
      const safe = new Error(describeMatterApiError(error) || 'Matter lookup failed. Please retry.');
      safe.statusCode = error.response?.status || 502;
      safe.code = error.code;
      throw safe;
    }
  }

  async withPriorKitchenSubscription(nutrition, earliestDate) {
    const previousId = nutrition?.replaces_subscription_id;
    if (!previousId || !isDateKey(earliestDate) || !isDateKey(nutrition.starting_date) || earliestDate >= nutrition.starting_date) return nutrition;
    const unavailable = () => Object.assign(new Error('Matter could not verify the previous plan for this menu. Please reopen the menu and try again.'), { statusCode: 409 });
    let previous;
    try {
      previous = (await this.getSubscription(previousId))?.data;
    } catch {
      throw unavailable();
    }
    if (!previous || String(previousId) === String(nutrition.subscription_id)
      || String(previous.subscription_id) !== String(previousId)
      || String(previous.customer_id) !== String(nutrition.customer_id)
      || !Array.isArray(previous.delivery_schedule)) throw unavailable();
    return { ...nutrition, previous_plan: buildNutritionResult({ ...previous, upcoming_plan: null }) };
  }

  async getSubscriptionPauses(subscriptionId) {
    const response = await this.client().get(`/subscriptions/${subscriptionId}/pauses`);
    return response.data;
  }

  async createSubscriptionPause(subscriptionId, { pausedDays, chosenDays, reason }) {
    const response = await this.client().post(
      `/subscriptions/${subscriptionId}/pauses`,
      { paused_days: pausedDays, chosen_days: chosenDays, reason },
      { headers: { 'Idempotency-Key': crypto.randomUUID() } }
    );
    return response.data;
  }

  async listAllSubscriptions({ onProgress } = {}) {
    const pageSize = 100;
    let page = 1;
    let totalPages = 1;
    const all = [];

    do {
      const result = await this.listSubscriptions({ page, pageSize });
      if (!Array.isArray(result?.data)) throw new Error('Matter subscription page is incomplete');
      all.push(...result.data);
      totalPages = result?.meta?.total_pages ?? 1;
      if (!Number.isSafeInteger(totalPages) || totalPages < page) throw new Error('Matter subscription pagination is incomplete');
      await onProgress?.({ phase: 'listing', completed: page, total: totalPages });
      page += 1;
    } while (page <= totalPages);

    return all;
  }

  async findSubscriptionsWithDeliveryInRange(startDateKey, endDateKey, { includeKitchenInputs = false, includeBookingEvidence = false, includePaused = false, onProgress } = {}) {
    const all = await this.listAllSubscriptions({ onProgress });
    const candidates = all.filter(sub => canSupplyDelivery(sub, startDateKey));

    const CONCURRENCY = 20;
    const failures = [];
    const recordFailure = (error, subscriptionId) => {
      if (error.code === 'MATTER_IMPORT_INTERRUPTED') throw error;
      console.error(`delivery-in-range check failed for subscription ${subscriptionId}:`, error.message);
      failures.push({ subscriptionId: String(subscriptionId), message: 'Unable to verify delivery schedule' });
    };
    let checked = 0;
    await onProgress?.({ phase: 'checking', completed: 0, total: candidates.length, failed: 0 });

    const details = (await boundedMap(candidates, CONCURRENCY, async (sub) => {
      try {
        const detail = (await this.getSubscription(sub.subscription_id))?.data;
        if (!detail || String(detail.subscription_id ?? '') !== String(sub.subscription_id)
          || (sub.customer_id != null && String(detail.customer_id ?? '') !== String(sub.customer_id))) {
          throw new Error('Matter subscription identity could not be verified');
        }
        const observedAt = includeBookingEvidence && sub.customer_id != null
          && String(detail.subscription_id ?? '') === String(sub.subscription_id)
          && String(detail.customer_id ?? '') === String(sub.customer_id) ? new Date().toISOString() : null;
        return { ...detail, observedAt, name: detail.name || sub.name, email: detail.email || sub.email,
          subscription_status: detail.subscription_status || sub.subscription_status };
      } catch (error) {
        recordFailure(error, sub.subscription_id);
        return null;
      } finally {
        await onProgress?.({ phase: 'checking', completed: ++checked, total: candidates.length, failed: failures.length });
      }
    })).filter(Boolean);
    const activated = activatedDeliverySubscriptions([...all, ...details]);
    const matches = details.flatMap((detail) => {
        try {
          const { effectiveRoot: root, nextStart } = resolveRenewalBoundary(detail, activated);
          const versions = [root];
          if (root.upcoming_plan) {
            if (String(root.upcoming_plan.starting_date).slice(0, 10) <= endDateKey
              && (!root.upcoming_plan.cycle_end_date || String(root.upcoming_plan.cycle_end_date).slice(0, 10) >= startDateKey)) {
              versions.push({ ...root.upcoming_plan, is_upcoming_plan: true });
            }
          }
          return versions.flatMap(version => {
            const detail = { data: version };
            const sub = version;
            const schedule = detail?.data?.delivery_schedule;
            if (!Array.isArray(schedule)) throw new Error('Delivery schedule is missing');
            const deliveryDates = [...new Set(schedule
              .filter((entry) => {
                const d = String(entry?.date).slice(0, 10);
                if (!isDateKey(d)) throw new Error('Delivery schedule contains an invalid service date');
                return (entry.status === 'active' || (includePaused && entry.status === 'paused')) && d >= startDateKey && d <= endDateKey
                  && (!version.starting_date || d >= String(version.starting_date).slice(0, 10))
                  && (!version.cycle_end_date || d <= String(version.cycle_end_date).slice(0, 10))
                  && (version.is_upcoming_plan || !nextStart || d < nextStart);
              })
              .map((entry) => String(entry.date).slice(0, 10)))]
              .sort();
            if (deliveryDates.length === 0) return [];
            let bookingSource = null;
            if (root.observedAt && String(detail.data.customer_id) === String(root.customer_id)) {
              try { bookingSource = websiteDeadlineSource(detail.data, root.observedAt); }
              catch {
                bookingSource = { observedAt: root.observedAt, subscriptionId: String(sub.subscription_id),
                  matterCustomerId: String(sub.customer_id), addressId: '', unreadable: true };
              }
            }
            return deliveryDates.map((deliveryDate) => {
              const dated = resolveMatterDeliveryForDate(detail.data, deliveryDate);
              return {
              ...(includeBookingEvidence && { bookingObservation: observeWebsiteDeadline(bookingSource, deliveryDate) }),
              ...(includeKitchenInputs ? { kitchen_inputs: buildNutritionResult({ ...detail.data, email: detail.data.email || sub.email }, version.is_upcoming_plan === true, version.is_upcoming_plan ? root.subscription_id : null, deliveryDate) } : {}),
              subscription_id: sub.subscription_id,
              replaces_subscription_id: sub.replaces_subscription_id ?? null,
              customer_id: detail.data.customer_id ?? sub.customer_id,
              name: detail.data.name || sub.name,
              email: detail.data.email || sub.email,
              phone: detail.data.phone || '',
              address: formatAddress(dated.address),
              address_detail: dated.address,
              address_resolution: dated,
              source_fetched_at: new Date().toISOString(),
              source_updated_at: detail.data.updated_at ?? null,
              customer_addresses: detail.data.customer_addresses || [],
              delivery_window: dated.window,
              delivery_schedule: schedule.filter(entry => String(entry.date).slice(0, 10) === deliveryDate),
              delivery_status: dated.entry?.status ?? null,
              meal_frequency: detail.data.plan?.meal_frequency ?? null,
              active_delivery_dates: activeDeliveryDates(detail.data),
              double_delivery_dates: matterDoubleDeliveryDates(detail.data),
              snacks_per_day: detail.data.snacks_per_day ?? null,
              breakfast_included: typeof detail.data.breakfast_included === 'boolean' ? detail.data.breakfast_included : null,
              exclusions: (detail.data.exclusions || []).map((ex) => ex.title).filter(Boolean),
              is_upcoming_plan: version.is_upcoming_plan === true,
              subscription_status: sub.subscription_status,
              plan_name: detail.data.plan?.name ?? null,
              cycle_end_date: sub.cycle_end_date ?? null,
              renewal_due_date: sub.renewal_due_date ?? null,
              renewal_eligible: sub.renewal_eligible ?? null,
              delivery_date: deliveryDate
              };
            });
          });
        } catch (error) {
          recordFailure(error, detail.subscription_id);
          return [];
        }
    });

    if (failures.length) {
      const error = new Error(`Delivery roster is incomplete: ${failures.length} subscription lookup(s) failed. Retry before preparing kitchen quantities or importing deliveries.`);
      error.code = 'INCOMPLETE_DELIVERY_ROSTER';
      error.statusCode = 503;
      error.discovery = { complete: false, candidates: candidates.length, verified: candidates.length - failures.length, failed: failures.length, errors: failures };
      throw error;
    }
    if (includeBookingEvidence) withholdOverlappingWebsiteDeadlines(matches);
    return matches;
  }

  async findSubscriptionsWithDeliveryOnDate(dateKey, options) {
    return this.findSubscriptionsWithDeliveryInRange(dateKey, dateKey, options);
  }

  async #fetchDetailsConcurrently(subs, mapFn, concurrency = 20) {
    const results = [];
    for (let i = 0; i < subs.length; i += concurrency) {
      const batch = subs.slice(i, i + concurrency);
      const batchResults = await Promise.all(batch.map(async (sub) => {
        try {
          const detail = await this.getSubscription(sub.subscription_id);
          const subscription = detail?.data;
          if (!subscription) return null;
          return mapFn(sub, subscription);
        } catch (error) {
          console.error(`Failed to fetch detail for subscription ${sub.subscription_id}:`, error.message);
          return null;
        }
      }));
      results.push(...batchResults.flat().filter((r) => r !== null && r !== undefined));
    }
    return results;
  }

  async listActiveCustomerContacts() {
    const all = await this.listAllSubscriptions();
    const activeSubs = all.filter((sub) => sub.subscription_status === 'active');

    return this.#fetchDetailsConcurrently(activeSubs, (sub, subscription) => ({
      name: subscription.name || sub.name,
      email: subscription.email || sub.email,
      phone: subscription.phone || '',
      address: formatAddress(selectBestAddress(subscription.customer_addresses))
    }));
  }

  async listActiveSubscriptionFinancials() {
    const all = await this.listAllSubscriptions();
    const activeSubs = all.filter((sub) => sub.subscription_status === 'active');

    return this.#fetchDetailsConcurrently(activeSubs, (sub, subscription) => ({
      subscription_id: sub.subscription_id,
      customer_id: sub.customer_id,
      email: subscription.email || sub.email,
      gross_paid: subscription.gross_paid ?? null,
      currency: subscription.currency ?? null
    }));
  }

  async listActiveSubscriptionAnalytics() {
    const all = await this.listAllSubscriptions();
    const activeSubs = all.filter((sub) => sub.subscription_status === 'active');

    return this.#fetchDetailsConcurrently(activeSubs, (sub, subscription) => {
      const activeAddress = selectBestAddress(subscription.customer_addresses);
      return {
        subscription_id: sub.subscription_id,
        plan_name: subscription.plan?.name || sub.plan?.name || null,
        created_at: subscription.created_at || subscription.starting_date || null,
        zone: activeAddress?.area || null
      };
    });
  }
}

export default new MatterApiService();
