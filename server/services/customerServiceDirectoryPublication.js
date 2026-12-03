import {createHash} from 'node:crypto';
import {combineMysqlAndApiDirectories} from './customerServiceMysqlComposition.js';
import {validateMysqlSnapshot, validateApiSnapshot} from './customerServiceSupabaseApiMirror.js';

const timestamp = value => new Date(value).getTime();
const digest = value => createHash('sha256').update(value).digest('hex');

export function reconcileDirectorySources({mysql, api, previous, manifest, now = new Date()}) {
  validateMysqlSnapshot(mysql);
  validateApiSnapshot(api);
  const sourceTimes = [mysql.report.observedAt, api.report.observedAt].map(timestamp);
  const interval = Number(manifest.report?.automaticRefresh?.intervalMs);
  if (!Number.isSafeInteger(interval) || interval <= 0 ||
      sourceTimes.some(time => time > +now || time < +now - interval * 2)) {
    throw Error('Both sources must be freshly observed before publication.');
  }
  const mysqlIds = new Set(mysql.customers.map(row => row.matterCustomerId));
  const owners = new Map((mysql.report.subscriptionCustomerLinks || []).map(link => [link.subscriptionId, link.matterCustomerId]));
  for (const row of api.customers) {
    if (!mysqlIds.has(row.matterCustomerId) ||
        row.subscriptions.some(subscription => owners.get(subscription.id) !== row.matterCustomerId)) {
      throw Error('A current subscription has no matching Nutrition account and subscription owner.');
    }
  }
  const excluded = new Map(mysql.report.excludedSourceRecords.map(record => [record.customerId, record]));
  const current = combineMysqlAndApiDirectories(mysql, api);
  const byKey = new Map(current.customers.map(row => [row.customerId, row]));
  if (!manifest.activeGeneration || manifest.report?.uniqueCustomers !== previous.filter(row => row.active).length ||
      previous.some(row => row.active && row.generation !== manifest.activeGeneration) ||
      previous.length !== new Set(previous.map(row => row.customerId)).size) {
    throw Error('The saved directory does not reconcile with its active generation.');
  }
  const inputs = {nutrition: digest(JSON.stringify(mysql)), subscriptions: digest(JSON.stringify(api))};
  const generation = digest(JSON.stringify(inputs));
  const observedAt = new Date(Math.min(...sourceTimes));
  if (generation !== manifest.activeGeneration && (timestamp(mysql.report.observedAt) <= timestamp(manifest.report.nutritionDatabaseObservedAt) ||
      timestamp(api.report.observedAt) <= timestamp(manifest.report.apiObservedAt))) {
    throw Error('Both source snapshots must advance the saved observations.');
  }
  const rows = [];
  for (const old of previous) {
    const fresh = byKey.get(old.customerId);
    if (fresh) {
      if (old.matterCustomerId !== fresh.matterCustomerId) throw Error('Conflicting canonical customer identity.');
      rows.push({...old, ...fresh, sourceObservedAt: new Date(fresh.sourceObservedAt),
        sourceAliases: [...new Set([...(old.sourceAliases || []), fresh.customerId])],
        sourceStates: {...old.sourceStates, ...fresh.sourceStates}, phoneObservedAt: fresh.phone ? observedAt : null,
        sourceUpdatedAt: fresh.sourceUpdatedAt, eligibleForAutomaticMatching: true, active: true, generation});
      byKey.delete(old.customerId);
    } else if (excluded.has(old.customerId) || old.active && old.sourceStates?.nutritionDatabase?.state === 'available') {
      if (!excluded.has(old.customerId)) throw Error('A previously verified user disappeared without a source exclusion.');
      rows.push({...old, active: false, eligibleForAutomaticMatching: false, subscriptions: [], generation,
        sourceStates: {...old.sourceStates, nutritionDatabase: {state: excluded.get(old.customerId).reason, observedAt: mysql.report.observedAt}}});
    } else if (old.active) {
      rows.push({...old, generation});
    }
  }
  for (const fresh of byKey.values()) {
    rows.push({...fresh, active: true, generation, sourceAliases: [fresh.customerId], deliveryProfiles: [], deliveryCustomerIds: [],
      sourceObservedAt: new Date(fresh.sourceObservedAt), phoneObservedAt: fresh.phone ? observedAt : null});
  }
  const active = rows.filter(row => row.active);
  const publishedSubscriptions = active.filter(row => mysqlIds.has(row.matterCustomerId)).flatMap(row => row.subscriptions || []);
  if (publishedSubscriptions.length !== api.report.sourceSubscriptionTotal ||
      active.filter(row => mysqlIds.has(row.matterCustomerId)).length !== mysqlIds.size) {
    throw Error('Publication counts do not match source counts.');
  }
  const report = {...manifest.report, status: 'ready', observedAt: observedAt.toISOString(), uniqueCustomers: active.length,
    apiRead: api.report, nutritionDatabaseRead: mysql.report, apiSubscriptions: publishedSubscriptions.length,
    sourceSubscriptionTotal: publishedSubscriptions.length, apiCustomers: api.customers.length, nutritionDatabaseCustomers: mysqlIds.size,
    apiObservedAt: api.report.observedAt, nutritionDatabaseObservedAt: mysql.report.observedAt,
    sources: {...manifest.report.sources, api: {state: 'available', observedAt: api.report.observedAt},
      nutritionDatabase: {state: 'available', observedAt: mysql.report.observedAt}},
    inputDigests: inputs};
  return {rows, generation, observedAt, report, counts: {customers: active.length, apiCustomers: api.customers.length,
    remoteRecords: manifest.report.totalRemoteRecords}, duplicate: generation === manifest.activeGeneration};
}
