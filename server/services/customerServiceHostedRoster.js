import {serviceError} from './customerServicePolicy.js';

const unavailable = () => serviceError('The live Nutrition customer roster is unavailable. Please retry.', 503);
const pageSize = 100;
const maxAccounts = 10000;

async function listCustomerRoster(options) {
  const {default: matter} = await import('./matterApiService.js');
  return matter.listCustomerRoster(options);
}

export function configuredNutritionRoster(env, options) {
  if (env.CUSTOMER_SERVICE_LIVE_NUTRITION_ROSTER !== 'true') return null;
  return createHostedNutritionRoster(options);
}

function rosterField(value, limit) {
  if (value === null) return '';
  if (typeof value !== 'string' || value.length > limit) throw unavailable();
  return value.trim();
}

export function createHostedNutritionRoster({list = listCustomerRoster, clock = Date.now, ttlMs = 60000} = {}) {
  let cached, expiresAt = 0, retryAt = 0, pending;
  async function refresh() {
    const signal = AbortSignal.timeout(30000);
    const accounts = new Map();
    const observedAt = new Date(clock()).toISOString();
    let total;
    for (let page = 1; ; page++) {
      const {data, meta} = await list({page, pageSize, signal});
      if (!Array.isArray(data) || meta?.page !== page || meta.page_size !== pageSize ||
          !Number.isSafeInteger(meta.total_records) || meta.total_records < 0 || meta.total_records > maxAccounts ||
          (total !== undefined && total !== meta.total_records)) throw unavailable();
      total = meta.total_records;
      const pages = Math.ceil(total / pageSize);
      if (meta.total_pages !== pages || data.length !== Math.min(pageSize, Math.max(0, total - (page - 1) * pageSize)) ||
          (page < pages ? meta.next_page !== page + 1 : meta.next_page !== null)) throw unavailable();
      for (const row of data) {
        const id = typeof row?.customer_id === 'number' && Number.isSafeInteger(row.customer_id)
          ? String(row.customer_id) : row?.customer_id;
        if (typeof id !== 'string' || !/^[0-9]{1,120}$/.test(id) || /^0+$/.test(id) ||
            row.deleted_at !== null || row.anonymized_at !== null) throw unavailable();
        const customerId = 'matter:' + id;
        if (accounts.has(customerId)) throw unavailable();
        accounts.set(customerId, {key: customerId, customerId, user_id: id,
          name: rosterField(row.name, 200) || 'Name not recorded', email: rosterField(row.email, 320),
          phone: rosterField(row.phone, 80), source: 'nutrition_customer_api', sourceObservedAt: observedAt});
      }
      if (page >= pages) break;
    }
    cached = {accounts, source: {state: 'available', message: 'Nutrition customer roster',
      coverage: 'eligible_nutrition_registrations', observedAt}};
    expiresAt = clock() + ttlMs;
    return cached;
  }
  return {
    async read() {
      if (cached && clock() < expiresAt) return cached;
      if (clock() < retryAt) throw unavailable();
      if (!pending) {
        pending = refresh().catch(() => {
          cached = undefined;
          retryAt = clock() + 5000;
          throw unavailable();
        }).finally(() => { pending = undefined; });
      }
      return pending;
    }
  };
}

export function searchNutritionRoster({accounts, linked, restricted, q, status, subscriptionIndex, page, pageSize}) {
  const query = q.trim().toLowerCase();
  const permitted = [...accounts.values()].filter(row => !restricted || linked.has(row.customerId));
  const plansFor = row => subscriptionIndex?.byUser.get(row.user_id) || [];
  const matching = permitted.filter(row => {
    if (status && !plansFor(row).some(plan => plan.status.toLowerCase() === status.toLowerCase())) return false;
    return !query || [row.user_id, row.name, row.email, row.phone, row.customerId].some(value => value.toLowerCase().includes(query));
  });
  matching.sort((a, b) => Number(b.user_id === query) - Number(a.user_id === query) ||
    a.name.localeCompare(b.name) || a.user_id.localeCompare(b.user_id));
  const actualPage = Math.min(page, Math.max(1, Math.ceil(matching.length / pageSize)));
  const records = matching.slice((actualPage - 1) * pageSize, actualPage * pageSize).map(row => ({
    ...row, matchState: linked.has(row.customerId) ? 'linked_identity_unverified' : 'no_linked_conversations',
    subscriptions: plansFor(row), subscriptionState: subscriptionIndex?.source.state || 'unavailable'
  }));
  return {page: actualPage, pageSize, total: matching.length, directoryCustomers: permitted.length,
    linkedCustomers: permitted.filter(row => linked.has(row.customerId)).length, records};
}
