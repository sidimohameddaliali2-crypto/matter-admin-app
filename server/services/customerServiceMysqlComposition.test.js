import test from 'node:test';
import assert from 'node:assert/strict';
import {combineMysqlAndApiDirectories} from './customerServiceMysqlComposition.js';
const observedAt='2026-11-06T00:00:00Z';
const fixture=()=>({customers:[{customerId:'matter:1',matterCustomerId:'1',name:'Full current',phone:'0501111111',profileObservations:[]}],report:{observedAt,sourceCustomerTotal:1,reconciled:true,sourcePagesExhausted:true,fullCustomerDirectory:true}});
const api={customers:[{customerId:'matter:1',matterCustomerId:'1',name:'API current',phone:'0502222222',subscriptions:[{id:'s1'}],profileObservations:[]},{customerId:'matter:2',matterCustomerId:'2',name:'API only',subscriptions:[]}],report:{observedAt,sourceSubscriptionTotal:1}};
test('full profiles retain exact API subscription evidence and both independent contact observations',()=>{const result=combineMysqlAndApiDirectories(fixture(),api);assert.equal(result.customers.length,2);assert.equal(result.customers[0].name,'Full current');assert.deepEqual(result.customers[0].subscriptions,[{id:'s1'}]);assert.deepEqual(result.customers[0].profileObservations.map(p=>p.phone),['0501111111','0502222222']);assert.equal(result.customers[0].sourceStates.nutritionDatabase.observedAt,observedAt);assert.equal(result.customers[1].customerId,'matter:2');});
test('count mismatch, incomplete scope and duplicate canonical source records fail closed',()=>{for(const mutate of [d=>d.report.sourceCustomerTotal++,d=>d.report.reconciled=false,d=>d.report.sourcePagesExhausted=false,d=>{d.customers.push({...d.customers[0]});d.report.sourceCustomerTotal++;},d=>d.customers[0].customerId='matter:other']){const d=fixture();mutate(d);assert.throws(()=>combineMysqlAndApiDirectories(d,api));}});
test('subscription/import profile provenance survives model casting without losing original phone evidence',async()=>{const {default:Customer}=await import('../models/ServiceCustomer.js');const d=fixture();const evidence={name:'Historical record',email:'history@fixture.invalid',phone:'971501111111',rawPhone:'971501111111.0',source:'nutrition_mysql_offline_import',sourceRecordId:'row1',sourceSubscriptionId:'s1',sourceObservedAt:observedAt,sourceUpdatedAt:observedAt,sourceCreatedAt:observedAt,sourceProcessedAt:observedAt,eligibleForAutomaticMatching:true};d.customers[0].profileObservations.push(evidence);const combined=combineMysqlAndApiDirectories(d,api);const saved=new Customer(combined.customers[0]).toObject();assert.deepEqual(saved.profileObservations.find(p=>p.sourceRecordId==='row1'),evidence);});

test('conflicting authoritative subscription.user_id never attaches API context to another user', () => {
 const mysql = fixture();
 mysql.report.subscriptionCustomerLinks = [{ subscriptionId: 's1', matterCustomerId: '2' }];
 assert.throws(() => combineMysqlAndApiDirectories(mysql, api), /subscription ownership conflicts/i);
});

test('authoritative ownership comparisons preserve opaque user and subscription IDs', () => {
 const mysql = fixture();
 mysql.customers[0].customerId = 'matter:0001';
 mysql.customers[0].matterCustomerId = '0001';
 mysql.report.subscriptionCustomerLinks = [{ subscriptionId: '0007', matterCustomerId: '0001' }];
 const exactApi = { ...api, customers: [{ ...api.customers[0], customerId: 'matter:0001', matterCustomerId: '0001', subscriptions: [{ id: '0007' }] }] };
 const result = combineMysqlAndApiDirectories(mysql, exactApi);
 assert.equal(result.customers[0].matterCustomerId, '0001');
 assert.equal(result.customers[0].subscriptions[0].id, '0007');
 assert.throws(() => combineMysqlAndApiDirectories(mysql, { ...exactApi, customers: [{ ...exactApi.customers[0], customerId: 'matter:1', matterCustomerId: '1' }] }), /subscription ownership conflicts/i);
});
