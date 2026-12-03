import assert from 'node:assert/strict';
import test from 'node:test';
import {configuredNutritionRoster, createHostedNutritionRoster, searchNutritionRoster} from './customerServiceHostedRoster.js';

const env = {
  CUSTOMER_SERVICE_LIVE_NUTRITION_ROSTER: 'true',
  CUSTOMER_SERVICE_NUTRITION_COOKIE: 'fixture-service=synthetic',
  CUSTOMER_SERVICE_NUTRITION_ACTION: 'a'.repeat(40),
  MATTER_API_TOKEN: 'fixture-other-audience'
};

const row = (id, fullName, extra = {}) => ({
  id, fullName, deletedAt: null, accountStatus: 'active', hasActiveSubscription: false, ...extra
});
const response = data => new Response('0:{"a":"$@1"}\n1:' + JSON.stringify({
  data, currentPage: 1, lastPage: 1, perPage: 100, total: data.length
}) + '\n', {headers: {'content-type': 'text/x-component'}});
const unavailable = error => error.statusCode === 503 && !error.message.includes('fixture');

test('uses only the configured Nutrition integration and searches permanent IDs across all eligible registrations', async () => {
  let reads = 0;
  const roster = configuredNutritionRoster(env, {fetchImpl: async (url, options) => {
    reads++;
    assert.equal(url, 'https://admin.matternutrition.xyz/customers');
    assert.equal(options.headers.Cookie, env.CUSTOMER_SERVICE_NUTRITION_COOKIE);
    assert.equal(options.headers.Authorization, undefined);
    assert.equal(options.headers['next-action'], env.CUSTOMER_SERVICE_NUTRITION_ACTION);
    assert.equal(options.redirect, 'error');
    const [query] = JSON.parse(options.body);
    assert.equal(query.hasActiveSubscription, '$undefined');
    assert.equal(query.atRisk, '$undefined');
    return response([row(40, 'A phone collision', {telephone: '5552577'}),
      row('2577', 'Z new registration'), row('0007', 'Earlier account', {accountStatus: 'inactive'}),
      row(41, 'Deleted account', {deletedAt: '2026-12-01'}), row(42, 'Anonymized account', {accountStatus: 'anonymized'})]);
  }});
  const [first, second] = await Promise.all([roster.read(), roster.read()]);
  assert.equal(first, second);
  assert.equal(reads, 2, 'one scan and one verification read');
  assert.deepEqual([...first.accounts.keys()], ['matter:40','matter:2577','matter:0007']);
  const options = {accounts: first.accounts, linked: new Set(['matter:40']), restricted: false, q: '2577',
    status: '', page: 1, pageSize: 1, subscriptionIndex: {source: {state:'available'}, byUser: new Map([['40',[{status:'active'}]]])}};
  const exact = searchNutritionRoster(options);
  assert.equal(exact.total, 2);
  assert.equal(exact.records[0].user_id, '2577');
  assert.deepEqual(exact.records[0].subscriptions, []);
  assert.equal(searchNutritionRoster({...options, page: 2}).records[0].user_id, '40');
  assert.equal(searchNutritionRoster({...options, status: 'active'}).records[0].user_id, '40');
  const restricted = searchNutritionRoster({...options, restricted: true, page: 2});
  assert.equal(restricted.total, 1);
  assert.equal(restricted.directoryCustomers, 1);
  assert.equal(restricted.page, 1);
  assert.equal(restricted.records[0].user_id, '40');
});

test('keeps published mode separate and rejects an unconfigured, unauthorized, or changed live roster', async () => {
  assert.equal(configuredNutritionRoster({...env, CUSTOMER_SERVICE_LIVE_NUTRITION_ROSTER: 'false'}), null);
  for (const key of ['CUSTOMER_SERVICE_NUTRITION_COOKIE', 'CUSTOMER_SERVICE_NUTRITION_ACTION']) {
    let requests = 0;
    const roster = configuredNutritionRoster({...env, [key]: undefined}, {fetchImpl: async () => { requests++; }});
    await assert.rejects(roster.read(), unavailable);
    assert.equal(requests, 0);
  }
  for (const fixture of [
    () => new Response('private upstream error', {status: 403}),
    () => response([row(1, 'first'), row('1', 'duplicate')]),
    () => response([row(1, 'Missing lifecycle', {deletedAt: undefined})]),
    () => response([row(1, 'Unknown lifecycle', {accountStatus: 'unknown'})]),
    () => response([row('bad-id', 'Unexpected key')])
  ]) await assert.rejects(configuredNutritionRoster(env, {fetchImpl: fixture}).read(), unavailable);
});

test('a new upstream-only user is visible after expiry and partial responses never replace the roster', async () => {
  let now = Date.parse('2026-12-04T00:00:00Z'), complete = true, reads = 0;
  const registrations = ['0007'];
  const roster = createHostedNutritionRoster(async () => {
    reads++;
    return {customers: registrations.map(id => ({customerId: 'matter:' + id, matterCustomerId: id,
      eligibleForAutomaticMatching: true, name: 'Fixture ' + id})), report: {source: 'nutrition_admin_customers',
      reconciled: complete, fullAdminCustomerDirectory: true, sourcePagesExhausted: complete,
      observedAt: new Date(now).toISOString(), sourceCustomerTotal: registrations.length, uniqueCustomers: registrations.length}};
  }, {clock: () => now});
  assert.equal((await roster.read()).accounts.has('matter:2577'), false);
  registrations.push('2577');
  now += 60000;
  assert.equal((await roster.read()).accounts.get('matter:2577').user_id, '2577');
  now += 60000;
  complete = false;
  await assert.rejects(roster.read(), unavailable);
  await assert.rejects(roster.read(), unavailable);
  assert.equal(reads, 3);
  now += 5000;
  complete = true;
  registrations.shift();
  assert.deepEqual([...(await roster.read()).accounts.keys()], ['matter:2577']);
});
