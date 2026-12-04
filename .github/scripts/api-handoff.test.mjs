import test from 'node:test';
import assert from 'node:assert/strict';
import { handoffApi } from './api-handoff.mjs';
import { customerServiceReadFailure } from './api-release.mjs';
import {compactReadPlan,compactReadComponents,populationFields} from '../../server/services/customerServiceReadPlan.js';

const candidate = { releaseId: 'new', role: 'web', port: 35001 };
const previous = { releaseId: 'old', role: 'web', port: 35000 };
function fixture(failure) {
  const calls = [];
  const ops = Object.fromEntries(['recordPending','start','ready','switchTraffic','publicReady','publishWebsite','commit','discard','restoreTraffic','rollbackWebsite','clearPending','retire','retirementResult'].map(name => [name, async (...args) => {
    calls.push({ name, args });
    if (failure?.(name, calls)) throw Error(name + ' failed');
    if (name === 'switchTraffic') return { drainToken: previous.port };
    if (name === 'publishWebsite') return { changed: true };
  }]));
  return { calls, ops, names: () => calls.map(call => call.name) };
}
test('candidate readiness and public verification precede publication; retirement follows durable commit', async () => {
  const fake = fixture(); await handoffApi({ candidate, previous, ops: fake.ops });
  assert.deepEqual(fake.names(), ['recordPending','start','ready','switchTraffic','publicReady','publishWebsite','commit','clearPending','retire','retirementResult']);
});
test('bad candidate never receives traffic; public failure restores verified old traffic before deleting candidate', async () => {
  const unready = fixture(name => name === 'ready');
  await assert.rejects(handoffApi({ candidate, previous, ops: unready.ops }), /ready failed/);
  assert.equal(unready.names().includes('switchTraffic'), false);
  const bad = fixture((name, calls) => name === 'publicReady' && calls.filter(call => call.name === name).length === 1);
  await assert.rejects(handoffApi({ candidate, previous, ops: bad.ops }), /publicReady failed/);
  assert.ok(bad.names().indexOf('restoreTraffic') < bad.names().indexOf('discard'));
  assert.equal(bad.names().includes('retire'), false);
});
test('uncertain switch/rollback retains both releases and pending evidence', async () => {
  const fake = fixture(name => ['switchTraffic','restoreTraffic'].includes(name));
  await assert.rejects(handoffApi({ candidate, previous, ops: fake.ops }), /operator attention/);
  assert.equal(fake.names().includes('discard'), false);
  assert.equal(fake.names().includes('clearPending'), false);
});
test('failed durable commit rolls the website back; drain timeout never kills old requests', async () => {
  const bad = fixture(name => name === 'commit');
  await assert.rejects(handoffApi({ candidate, previous, ops: bad.ops }), /commit failed/);
  assert.ok(bad.names().indexOf('rollbackWebsite') < bad.names().indexOf('restoreTraffic'));
  const slow = fixture(name => name === 'retire');
  assert.equal((await handoffApi({ candidate, previous, ops: slow.ops })).retirementPending, true);
  assert.equal(slow.names().includes('discard'), false);
});
test('the legacy job owner is never retired or restarted by a successful web handoff', async () => {
  const fake = fixture(); await handoffApi({ candidate, previous: { role: 'jobs', port: 5000 }, ops: fake.ops });
  assert.equal(fake.names().includes('retire'), false);
  assert.deepEqual(fake.calls.filter(call => call.name === 'start').map(call => call.args[0]), [candidate]);
});
test('candidate read failures expose only structured phase, timing and count evidence', () => {
  const failure = { phase: 'customer_directory', code: 'READ_FAILED', databaseCode: '57014', elapsedMs: 15002, budgetMs: 15000,
    message: 'private SQL and credentials', sql: 'private query',
    checks: [{ name: 'inbox_open', elapsedMs: 1250, count: 200, returned: 50, customer: 'private customer' }] };
  assert.deepEqual(customerServiceReadFailure({ stderr: 'private preface\n' + JSON.stringify({ customerServiceReadFailure: failure }) }), {
    phase: 'customer_directory', code: 'READ_FAILED', databaseCode: '57014', elapsedMs: 15002, budgetMs: 15000,
    checks: [{ name: 'inbox_open', elapsedMs: 1250, count: 200, returned: 50 }],
  });
  assert.deepEqual(customerServiceReadFailure({ stderr: JSON.stringify({ customerServiceReadFailure: {
    phase: 'health_boundary', code: 'HEALTH_BOUNDARY_FAILED', healthStatus: 200, serviceStatus: 503,
    healthSuccess: true, databaseConnected: 'private data', databaseCode: 'private data',
    checks: [{ name: 'private customer', elapsedMs: 1, count: 1, returned: 1 }],
  } }) }), { phase: 'health_boundary', code: 'HEALTH_BOUNDARY_FAILED', healthStatus: 200, serviceStatus: 503, healthSuccess: true, checks: [] });
  for (const stderr of ['private unstructured failure', '{invalid', JSON.stringify({ customerServiceReadFailure: { phase: 'private', code: 'READ_FAILED' } })])
    assert.deepEqual(customerServiceReadFailure({ stderr }), { phase: 'verification_process', code: 'FAILED' });
});

test('candidate plan diagnostics retain only bounded numeric and boolean evidence',()=>{
  const diagnostic={querySha256:'a'.repeat(64),available:true,elapsedMs:12,budgetMs:3000,totalCost:120.5,planRows:1,maxPlanRows:4000,
    nodeCount:4,nestedLoopCount:1,seqScanCount:1,indexScanCount:1,cteScanCount:0,hashJoinCount:0,jitPresent:true,jitSettingOff:true};
  const unsafe={...diagnostic,sql:'private query',Plan:{Filter:'private actor'},Settings:{search_path:'private schema'},message:'private error'};
  const parsed=customerServiceReadFailure({stderr:JSON.stringify({customerServiceReadFailure:{phase:'inbox_open',code:'READ_BUDGET_EXCEEDED',diagnostic:unsafe}})});
  assert.deepEqual(parsed,{phase:'inbox_open',code:'READ_BUDGET_EXCEEDED',diagnostic,checks:[]});
  assert(!JSON.stringify(parsed).includes('private'));
  const unavailable={querySha256:'a'.repeat(64),available:false,elapsedMs:3001,budgetMs:3000,databaseCode:'57014'};
  assert.deepEqual(customerServiceReadFailure({stderr:JSON.stringify({customerServiceReadFailure:{phase:'inbox_open',code:'READ_FAILED',diagnostic:{...unavailable,totalCost:-1,jitPresent:'private',nodeCount:1.5}}})}).diagnostic,unavailable);
  assert.equal(customerServiceReadFailure({stderr:JSON.stringify({customerServiceReadFailure:{phase:'inbox_open',code:'READ_FAILED',diagnostic:{querySha256:'private',available:true}}})}).diagnostic,undefined);
});

test('structural plan and population receipts retain the bounded fixed schema in deployment logs',()=>{
  const population=Object.fromEntries(populationFields.map(name=>[name,1]));
  const diagnostic={querySha256:'b'.repeat(64),available:true,plan:[{parent:-1,type:'Nested Loop',join:'Left',innerUnique:false,rows:20,cost:100,cte:'account_contact_evidence',index:'inbox_native_contact',relation:'inbox_record',subplan:'CTE account_contact_evidence',filter:'private'},
    {parent:0,type:'Index Scan',cte:'private',index:'private',relation:'private',subplan:'private',expression:'private'}],planTruncated:false,populationAvailable:true,population:{...population,private:'hidden'}};
  const parsed=customerServiceReadFailure({stderr:JSON.stringify({customerServiceReadFailure:{phase:'inbox_open',code:'READ_FAILED',diagnostic}})});
  assert.deepEqual(parsed.diagnostic.plan,[{parent:-1,type:'Nested Loop',rows:20,cost:100,join:'Left',innerUnique:false,cte:'account_contact_evidence',index:'inbox_native_contact',relation:'inbox_record',subplan:'CTE account_contact_evidence'},
    {parent:0,type:'Index Scan'}]);
  assert.deepEqual(parsed.diagnostic.population,population);assert.equal(parsed.diagnostic.populationAvailable,true);
  assert(!JSON.stringify(parsed).includes('private'));
  const large=compactReadPlan(Array.from({length:200},(_,i)=>({parent:i-1,type:'CTE Scan',cte:'account_identifier_matches',index:'inbox_record_contact',relation:'inbox_record',subplan:'CTE account_identifier_matches',rows:100000,cost:100000})));
  const receipt=customerServiceReadFailure({stderr:JSON.stringify({customerServiceReadFailure:{phase:'inbox_open',code:'READ_FAILED',diagnostic:{...diagnostic,...large,population}}})});
  assert.equal(receipt.diagnostic.planTruncated,true);assert(Buffer.byteLength(JSON.stringify(receipt))<10000);
  const unavailable=customerServiceReadFailure({stderr:JSON.stringify({customerServiceReadFailure:{phase:'inbox_open',code:'READ_FAILED',diagnostic:{querySha256:'b'.repeat(64),available:true,populationAvailable:true,population:{...population,servicecustomers:'private'},populationDatabaseCode:'57014'}}})});
  assert.equal(unavailable.diagnostic.populationAvailable,false);assert.equal(unavailable.diagnostic.population,undefined);
  assert.equal(unavailable.diagnostic.populationDatabaseCode,'57014');
});

test('component timings retain only fixed names, bounded budgets and numeric read results',()=>{
  const components=[
    {name:'canonical_contact_matches',status:'complete',elapsedMs:120,budgetMs:2900,count:0,manifestComplete:false,sql:'private',customerId:'private'},
    {name:'source_groups',status:'timed_out',elapsedMs:2782,budgetMs:2780,databaseCode:'57014',count:999,body:'private'},
  ];
  const expected=[
    {name:'canonical_contact_matches',status:'complete',elapsedMs:120,budgetMs:2900,count:0,manifestComplete:false},
    {name:'source_groups',status:'timed_out',elapsedMs:2782,budgetMs:2780,databaseCode:'57014'},
  ];
  assert.deepEqual(compactReadComponents(components),expected);
  const parsed=customerServiceReadFailure({stderr:JSON.stringify({customerServiceReadFailure:{phase:'inbox_open',code:'READ_BUDGET_EXCEEDED',elapsedMs:15004,budgetMs:15000,
    diagnostic:{querySha256:'c'.repeat(64),available:true,elapsedMs:3003,budgetMs:3000,components},checks:[]}})});
  assert.deepEqual(parsed.diagnostic.components,expected);assert.equal(parsed.budgetMs,15000);
  assert(!JSON.stringify(parsed).includes('private'));
  assert.deepEqual(compactReadComponents([
    {name:'private',status:'complete',elapsedMs:1,budgetMs:3000,count:1},
    {...components[0],budgetMs:3001}, {...components[0],budgetMs:0},
    {...components[0],count:1.5}, {...components[0],elapsedMs:-1},
    {...components[0],status:'private'}, {name:'source_groups',status:'complete',elapsedMs:20,budgetMs:2000,count:1,bodyBytes:500},
  ]),[]);
  const source={name:'source_groups',status:'complete',elapsedMs:20,budgetMs:2000,count:1,bodyBytes:500,threadCount:27};
  assert.deepEqual(compactReadComponents([source,source]),[source]);
  assert.deepEqual(compactReadComponents(null),[]);
});
