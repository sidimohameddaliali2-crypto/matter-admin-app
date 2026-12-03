// Share Customer Management's server-side client. Defer loading its environment
// and HTTP transport until a live read, so isolated fixtures stay offline.
async function listMatterSubscriptions(options) {
  const {default: matter} = await import('./matterApiService.js');
  return matter.listSubscriptions(options);
}

function identifier(value) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(value)) return value;
  throw Error('Missing Matter identity.');
}

export function createSupportSubscriptionSource({list = listMatterSubscriptions, clock = Date.now} = {}) {
  const pageSize = 100;
  let cachedIndex, pendingIndex;
  async function read(customerId) {
    try {
      if (customerId !== undefined) identifier(customerId);
      const byUser = new Map(), seen = new Set();
      let total;
      for (let page = 1; ; page++) {
        const {data, meta} = await list({page, pageSize, customerId});
        if (!Array.isArray(data) || !meta || meta.page !== page || meta.page_size !== pageSize ||
            !Number.isSafeInteger(meta.total_records) || meta.total_records < 0 || meta.total_records > 20000 ||
            (total !== undefined && total !== meta.total_records)) throw Error('Unverified subscription page.');
        total = meta.total_records;
        const pages = Math.ceil(total / pageSize);
        if (meta.total_pages !== pages || data.length !== Math.min(pageSize, Math.max(0,total-(page-1)*pageSize)) ||
            (page < pages ? meta.next_page !== page+1 : meta.next_page != null)) throw Error('Incomplete subscription list.');
        for (const row of data) {
          const owner = identifier(row.customer_id), id = identifier(row.subscription_id);
          if (seen.has(id) || (customerId !== undefined && owner !== customerId)) throw Error('Subscription identity mismatch.');
          seen.add(id);
          if (!byUser.has(owner)) byUser.set(owner, []);
          byUser.get(owner).push({subscriptionId: id, planName: row.plan?.name || '', status: row.subscription_status || '',
            startDate: row.starting_date || '', endDate: row.cycle_end_date || ''});
        }
        if (page >= pages) break;
      }
      return {byUser, source: {state: 'available', observedAt: new Date(clock()).toISOString()}};
    } catch {
      return {byUser: new Map(), source: {state: 'unavailable', observedAt: null}};
    }
  }
  return {
    async index() {
      if (cachedIndex && clock() - Date.parse(cachedIndex.source.observedAt) < 30000) return cachedIndex;
      if (!pendingIndex) pendingIndex = read().then(result => {
        cachedIndex = result.source.state === 'available' ? result : undefined;
        return result;
      }).finally(() => {pendingIndex = undefined;});
      return pendingIndex;
    },
    async account(userId) {
      if (!userId) return {subscriptions: [], subscriptionSource: {state: 'unverified', observedAt: null}};
      const {byUser, source} = await read(userId);
      return {subscriptions: byUser.get(userId) || [], subscriptionSource: source};
    }
  };
}

export const supportSubscriptionSource = createSupportSubscriptionSource();
