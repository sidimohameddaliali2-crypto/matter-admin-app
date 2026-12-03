import assert from 'node:assert/strict';
import test from 'node:test';
import {configuredNutritionRoster, createHostedNutritionRoster, searchNutritionRoster} from './customerServiceHostedRoster.js';
import matter from './matterApiService.js';

const env = {CUSTOMER_SERVICE_LIVE_NUTRITION_ROSTER: 'true'};
const row = (id, name = 'Fixture', fields = {}) => ({
  customer_id: id, name, email: null, phone: null, deleted_at: null, anonymized_at: null, ...fields
});
function pageOf(rows, page = 1, pageSize = 100) {
  const pages = Math.ceil(rows.length / pageSize);
  return {data: rows.slice((page - 1) * pageSize, page * pageSize),
    meta: {page, page_size: pageSize, total_pages: pages, total_records: rows.length,
      next_page: page < pages ? page + 1 : null}};
}
const unavailable = error => error.statusCode === 503 && !error.message.includes('fixture');

test('reads the proposed customers resource using the existing first-party bearer client', async t => {
  const api = new matter.constructor();
  api.baseURL = 'https://backend-v2.matternutrition.xyz/api/v1';
  api.token = 'synthetic-api-token';
  const client = api.client();
  let requests = 0;
  client.defaults.adapter = async config => {
    requests++;
    assert.equal(client.getUri(config), api.baseURL + '/customers?page=2&page_size=100');
    assert.equal(config.method, 'get');
    assert.equal(config.headers.Authorization, 'Bearer synthetic-api-token');
    assert.equal(config.headers.Cookie, undefined);
    assert.equal(config.maxRedirects, 0);
    assert.equal(config.maxContentLength, 1024 * 1024);
    return {status: 200, data: {data: []}, config};
  };
  t.mock.method(api, 'client', () => client);
  assert.deepEqual(await api.listCustomerRoster({page: 2}), {data: []});
  api.baseURL = 'https://admin.matternutrition.xyz';
  await assert.rejects(api.listCustomerRoster(), /origin/);
  assert.equal(requests, 1);
});

test('searches exact permanent IDs across eligible registrations without requiring a subscription', async () => {
  let reads = 0;
  const roster = configuredNutritionRoster(env, {list: async ({page, pageSize, signal}) => {
    reads++;
    assert.equal(signal.aborted, false);
    return pageOf([row(40, 'A phone collision', {phone: '5552577'}),
      row('2577', 'Z new registration'), row('0007', 'Earlier account')], page, pageSize);
  }});
  const [first, second] = await Promise.all([roster.read(), roster.read()]);
  assert.equal(first, second);
  assert.equal(reads, 1);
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

test('validates every API page, including empty rosters and changes between pages', async () => {
  assert.equal(configuredNutritionRoster({}), null);
  const rows = Array.from({length: 101}, (_, i) => row(i + 1));
  const options = {list: ({page, pageSize}) => pageOf(rows, page, pageSize)};
  assert.equal((await createHostedNutritionRoster(options).read()).accounts.size, 101);
  assert.equal((await createHostedNutritionRoster({list: () => pageOf([])}).read()).accounts.size, 0);
  for (const list of [
    () => {throw Error('private fixture error');},
    () => pageOf([row('bad-id')]),
    () => pageOf([row(1), row('1')]),
    () => pageOf([row(1, 'Fixture', {deleted_at: '2026-12-04'})]),
    () => pageOf([row(1, 'Fixture', {anonymized_at: '2026-12-04'})]),
    () => pageOf([row(1, 'Fixture', {anonymized_at: undefined})]),
    ({page}) => pageOf(page === 1 ? rows : rows.slice(0, 100), page),
    ({page}) => ({...pageOf(rows, page), data: page === 2 ? [row(1)] : rows.slice(0,100)}),
    ({page}) => ({...pageOf(rows, page), data: []})
  ]) await assert.rejects(createHostedNutritionRoster({list}).read(), unavailable);
});

test('refreshes from the host after one minute, rejects failed reads and recovers', async () => {
  let now = Date.parse('2026-12-04T00:00:00Z'), complete = true, reads = 0;
  const registrations = [row('0007')];
  const roster = createHostedNutritionRoster({clock: () => now, list: () => {
    reads++;
    if (!complete) throw Error('private fixture error');
    return pageOf(registrations);
  }});
  assert.equal((await roster.read()).accounts.has('matter:2577'), false);
  registrations.push(row('2577'));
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
