import assert from 'node:assert/strict';
import test from 'node:test';
import {reconcileDirectorySources} from './customerServiceDirectoryPublication.js';

function sample() {
  const prior = '2026-11-09T08:51:57.000Z';
  const at = '2026-12-03T17:55:00.000Z';
  const bare = id => ({customerId: 'matter:' + id, matterCustomerId: id, subscriptions: [],
    name: 'Synthetic ' + id, eligibleForAutomaticMatching: true, sourceObservedAt: at});
  const mysql = {customers: [bare('1'),bare('2')], report: {source: 'nutrition_mysql_customers', observedAt: at,
    sourceRecordTotal: 3, sourceCustomerTotal: 2, uniqueCustomers: 2, sourcePagesExhausted: true,
    fullCustomerDirectory: true, atomicSnapshot: true, reconciled: true, countBefore: 3, countAfter: 3,
    excludedCount: 1, excludedSourceRecords: [{customerId: 'matter:3', matterCustomerId:'3', reason:'anonymized'}],
    subscriptionCustomerLinks: [{subscriptionId:'42', matterCustomerId:'2'}]}};
  const api = {customers: [{...bare('2'),subscriptions:[{id:'42',status:'active',plan:{name:'Lean'}}]}],
    report: {source:'matter_api_subscriptions',observedAt:at,uniqueCustomers:1,sourceSubscriptionTotal:1,
      detailsFailed:0,detailsRead:1,sourcePagesExhausted:true}};
  const old = {...bare('1'),active:true,generation:'old',sourceStates:{nutritionDatabase:{state:'available'}},
    deliveryProfiles:[{customerId:'route-1'}],subscriptions:[{id:'old-plan',status:'active'}]};
  const previous = [old,{...old,customerId:'matter:3',matterCustomerId:'3'},
    {customerId:'delivery:route-2',active:true,generation:'old',sourceObservedAt:prior,subscriptions:[]}];
  const manifest = {activeGeneration:'old',report:{uniqueCustomers:3,totalRemoteRecords:2,
    automaticRefresh:{intervalMs:1800000},nutritionDatabaseObservedAt:prior,apiObservedAt:prior}};
  return {mysql,api,previous,manifest,now:new Date('2026-12-03T18:00:00Z')};
}

test('publishes newly registered users, removes superseded subscriptions and keeps dated delivery observations', () => {
  const res = reconcileDirectorySources(sample());
  const byKey = new Map(res.rows.map(row => [row.customerId,row]));
  assert.equal(res.counts.customers,3);
  assert.deepEqual(byKey.get('matter:1').subscriptions,[]);
  assert.deepEqual(byKey.get('matter:1').deliveryProfiles,[{customerId:'route-1'}]);
  assert.equal(byKey.get('matter:2').subscriptions[0].id,'42');
  assert.equal(byKey.get('matter:3').active,false);
  assert.equal(byKey.get('delivery:route-2').sourceObservedAt,'2026-11-09T08:51:57.000Z');
});

test('rejects stale, incomplete, regressing and contradictory source pairs', () => {
  for (const change of [
    i => {i.mysql.report.observedAt='2026-11-09T08:51:57Z';},
    i => {i.mysql.report.countAfter=4;},
    i => {i.api.report.detailsFailed=1;},
    i => {i.mysql.report.subscriptionCustomerLinks[0].matterCustomerId='1';},
    i => {i.mysql.report.subscriptionCustomerLinks=[];},
    i => {i.manifest.report.apiObservedAt=i.api.report.observedAt;},
    i => {i.previous[0].generation='other';}
  ]) {
    const input = sample(); change(input);
    assert.throws(() => reconcileDirectorySources(input));
  }
});
