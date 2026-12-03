import {readNutritionCustomerDirectory} from './customerServiceNutritionDirectory.js';
import {serviceError} from './customerServicePolicy.js';

const unavailable = () => serviceError('The live Nutrition customer roster is unavailable. Please retry.', 503);

// Activation selects the existing Nutrition Customers integration. Its session
// and action belong to the hosted read-only service and are managed upstream.
export function configuredNutritionRoster(env, {fetchImpl = fetch} = {}) {
  if (env.CUSTOMER_SERVICE_LIVE_NUTRITION_ROSTER !== 'true') return null;
  return createHostedNutritionRoster(() => {
    if (!env.CUSTOMER_SERVICE_NUTRITION_ACTION) throw unavailable();
    return readNutritionCustomerDirectory({env, fetchImpl, pageSize: 100, rosterEligibility: true,
      signal: AbortSignal.timeout(30000)});
  });
}

export function createHostedNutritionRoster(load, {clock = Date.now, ttlMs = 60000} = {}) {
  let cached, expiresAt = 0, retryAt = 0, pending;
  async function refresh() {
    const {customers, report} = await load();
    if (!Array.isArray(customers) || report?.source !== 'nutrition_admin_customers' ||
        report.reconciled !== true || report.fullAdminCustomerDirectory !== true || report.sourcePagesExhausted !== true ||
        !Number.isFinite(Date.parse(report.observedAt)) || report.sourceCustomerTotal !== customers.length ||
        report.uniqueCustomers !== customers.length) throw unavailable();
    const accounts = new Map();
    for (const customer of customers) {
      if (customer.eligibleForAutomaticMatching === false) continue;
      const id = customer.matterCustomerId;
      if (customer.eligibleForAutomaticMatching !== true || typeof id !== 'string' || !/^[0-9]{1,120}$/.test(id) ||
          customer.customerId !== 'matter:' + id || accounts.has(customer.customerId)) throw unavailable();
      accounts.set(customer.customerId, {key: customer.customerId, customerId: customer.customerId, user_id: id,
        name: customer.name || 'Name not recorded', email: customer.email || '', phone: customer.phone || '',
        source: report.source, sourceObservedAt: report.observedAt});
    }
    cached = {accounts, source: {state: 'available', message: 'Nutrition customer roster',
      coverage: report.coverage, observedAt: report.observedAt}};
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
