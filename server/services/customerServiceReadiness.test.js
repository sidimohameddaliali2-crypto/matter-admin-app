import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {verifyCanonicalCustomerServiceReads,explainReadFailure} from './customerServiceReadiness.js';
import {cloudInbox, configureCloudInbox} from './customerServiceCloudStore.js';
import {compactReadPlan,populationFields} from './customerServiceReadPlan.js';

test('deployment readiness executes real read paths using an existing linked membership without writes', async t => {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(`CREATE SCHEMA gallabox_private;
    CREATE TABLE gallabox_private.inbox_record(kind text,id text,body jsonb,payload text DEFAULT '{}',sha256 text DEFAULT repeat('0',64),revision bigint DEFAULT 1,PRIMARY KEY(kind,id));
    CREATE TABLE gallabox_private.staff_directory(id text PRIMARY KEY,active boolean);
    CREATE TABLE gallabox_private.staff_login(staff_id text,provider text,subject text,active boolean);
    INSERT INTO gallabox_private.staff_directory VALUES('000000000000000000000001',true);
    INSERT INTO gallabox_private.staff_login VALUES('000000000000000000000001','matter','000000000000000000000002',true);`);
  const at = '2026-12-04T07:00:00.000Z';
  const records = [
    ['servicestaffprofiles',{_id:'000000000000000000000003',userId:'000000000000000000000001',enabled:true,mode:'supervisor'}],
    ['servicecustomerdirectorystates',{_id:'000000000000000000000004',key:'matter_customer_directory',activeGeneration:'current',status:'ready',lastSuccessfulAt:at,
      report:{uniqueCustomers:1,nutritionDatabaseRead:{sourceCustomerTotal:1,fullCustomerDirectory:true,reconciled:true,sourcePagesExhausted:true}}}],
    ['servicecustomers',{_id:'000000000000000000000005',customerId:'matter:0007',matterCustomerId:'0007',active:true,generation:'current',name:'Fictional account',phone:'971501112299',profileObservations:[{},{}],deliveryProfiles:[{}],sourceStates:{nutritionDatabase:{state:'available'}}}],
    ['servicesourcecontacts',{_id:'000000000000000000000006',scope:'fixture:channel',externalContactId:'native-fixture',origin:'gallabox_api',observedAt:at,phone:'971501112299',matchState:'unmatched'}],
    ['serviceconversations',{_id:'000000000000000000000007',source:'gallabox',scope:'fixture:channel',externalConversationId:'fixture-thread',lastMessageAt:at,sourceMetadata:{externalContactId:'native-fixture',providerInbox:{status:'open'}}}],
  ];
  for (const [kind, body] of records)
    await db.query('INSERT INTO gallabox_private.inbox_record(kind,id,body) VALUES($1,$2,$3)',[kind,body._id,body]);
  const before = (await db.query('SELECT kind,id,body FROM gallabox_private.inbox_record ORDER BY kind,id')).rows;
  const queries = [];
  let failInbox = false;
  let failDirectory = false,failedSql;
  const store = {query: async (sql, options) => {
    assert.equal(options.write,false);
    const diagnostic=/^SET LOCAL statement_timeout=\d+;/.test(sql);
    if(diagnostic)assert(options.timeoutMs>0&&options.timeoutMs<=3000);else assert.equal(options.timeoutMs,15000);
    queries.push(sql);
    if(!diagnostic&&((failInbox&&sql.includes('source_groups'))||(failDirectory&&sql.includes('directoryCustomers')))){
      failedSql=sql;throw Object.assign(new Error('private query failure'),{databaseCode:'57014'});
    }
    try {
      const results = await db.exec(`BEGIN READ ONLY; SET LOCAL statement_timeout=15000; ${sql}; COMMIT;`);
      const row = results.findLast(result => result.rows?.length)?.rows[0];
      return row ? Object.values(row)[0] : null;
    } catch (error) { await db.exec('ROLLBACK'); throw error; }
  }};
  const previous = {fixture:'prior binding'};
  configureCloudInbox(previous);
  try {
    const result = await verifyCanonicalCustomerServiceReads({store});
    assert.equal(result.canonicalReadChecksReady,true);
    assert.deepEqual(result.checks.map(({name,count,returned}) => ({name,count,returned})),[
      {name:'inbox_open',count:1,returned:1},
      {name:'inbox_unlinked',count:0,returned:0},
      {name:'customer_directory',count:1,returned:1},
    ]);
    assert.equal(cloudInbox(),previous);
    const output = JSON.stringify(result);
    assert(!output.includes('0007') && !output.includes('Fictional') && !output.includes('971501112299'));
    assert(queries.some(sql => sql.includes('source_groups')));
    assert(queries.some(sql => sql.includes('directoryCustomers')));
    assert.deepEqual((await db.query('SELECT kind,id,body FROM gallabox_private.inbox_record ORDER BY kind,id')).rows,before);

    failInbox=true;
    await assert.rejects(verifyCanonicalCustomerServiceReads({store}),error=>{
      const {diagnostic}=error.customerServiceReadFailure;
      assert.equal(error.customerServiceReadFailure.phase,'inbox_open');
      assert.equal(error.customerServiceReadFailure.databaseCode,'57014');
      assert.equal(error.customerServiceReadFailure.budgetMs,15000);
      assert.equal(diagnostic.available,true);assert.equal(diagnostic.budgetMs,3000);
      assert.match(diagnostic.querySha256,/^[a-f0-9]{64}$/);
      assert(diagnostic.nodeCount>0);assert(diagnostic.totalCost>=0);
      assert.equal(diagnostic.populationAvailable,true);
      assert.equal(diagnostic.population.servicecustomers,1);assert.equal(diagnostic.population.servicesourcecontacts,1);
      assert.equal(diagnostic.population.profileObservationElements,2);assert.equal(diagnostic.population.deliveryProfileElements,1);
      assert(diagnostic.plan.length>0&&diagnostic.plan.length<=128);
      assert(!JSON.stringify(diagnostic).includes('0007'));
      return true;
    });
    assert(queries.some(sql=>sql.includes('EXPLAIN (FORMAT JSON, SETTINGS TRUE)')));
    assert.deepEqual((await db.query('SELECT kind,id,body FROM gallabox_private.inbox_record ORDER BY kind,id')).rows,before);
    failInbox=false;
    failDirectory=true;
    await assert.rejects(verifyCanonicalCustomerServiceReads({store}),error=>{
      const failure=error.customerServiceReadFailure;
      assert.equal(failure.phase,'customer_directory');
      assert.deepEqual(failure.checks.map(check=>check.name),['inbox_open','inbox_unlinked']);
      assert.equal(failure.diagnostic.querySha256,createHash('sha256').update(failedSql).digest('hex'));
      assert.equal(failure.diagnostic.available,true);
      assert(failedSql.includes('directoryCustomers'));
      return true;
    });
    failDirectory=false;
    assert.deepEqual((await db.query('SELECT kind,id,body FROM gallabox_private.inbox_record ORDER BY kind,id')).rows,before);

    await db.exec('UPDATE gallabox_private.staff_login SET active=false');
    await assert.rejects(verifyCanonicalCustomerServiceReads({store}),error => {
      assert.match(error.message,/existing active linked staff membership/);
      assert.equal(error.customerServiceReadFailure.phase,'staff_context');
      assert.equal(error.customerServiceReadFailure.code,'STAFF_CONTEXT_UNAVAILABLE');
      assert.deepEqual(error.customerServiceReadFailure.checks,[]);
      return true;
    });
    assert.equal(cloudInbox(),previous);
  } finally { configureCloudInbox(null); }
});

test('a real read error fails readiness without exposing source details or retaining the probe binding', async () => {
  let calls = 0;
  const actor = {_id:'000000000000000000000001',isActive:true,role:'viewer'};
  const store = {query: async (_sql, options) => {
    assert.equal(options.write,false);
    assert(options.timeoutMs===15000||(options.timeoutMs>0&&options.timeoutMs<=3000));
    if (++calls === 1) return {actor,profile:{userId:actor._id,enabled:true,mode:'reviewer'}};
    throw Object.assign(new Error('private query and customer details'),{databaseCode:'57014'});
  }};
  await assert.rejects(verifyCanonicalCustomerServiceReads({store}),error => {
    assert.equal(error.databaseCode,'57014');
    assert.equal(error.message,'Customer-service canonical read verification failed: inbox_open (57014).');
    assert.equal(error.customerServiceReadFailure.phase,'inbox_open');
    assert.equal(error.customerServiceReadFailure.code,'READ_FAILED');
    assert.equal(error.customerServiceReadFailure.databaseCode,'57014');
    assert.equal(error.customerServiceReadFailure.budgetMs,15000);
    assert.deepEqual(error.customerServiceReadFailure.checks,[]);
    assert(!JSON.stringify(error.customerServiceReadFailure).includes('private'));
    return true;
  });
  assert.equal(cloudInbox(),null);
});

test('failed later reads retain only completed counts and sanitized SQLSTATE', async () => {
  let calls = 0;
  const actor = {_id:'000000000000000000000001',isActive:true,role:'viewer'};
  const store = {query:async () => {
    if (++calls === 1) return {actor,profile:{userId:actor._id,enabled:true,mode:'supervisor'}};
    if (calls === 2) return {matchedCount:0,groups:[],issues:[],last:[],blind:[]};
    throw Object.assign(new Error('secret SQL and customer details'),{databaseCode:'private-value'});
  }};
  await assert.rejects(verifyCanonicalCustomerServiceReads({store,now:()=>100}),error => {
    const {diagnostic,...failure}=error.customerServiceReadFailure;
    assert.deepEqual(failure,{
      phase:'inbox_unlinked',code:'READ_FAILED',elapsedMs:0,budgetMs:15000,
      checks:[{name:'inbox_open',elapsedMs:0,count:0,returned:0}],
    });
    assert.equal(diagnostic.available,false);assert.equal(diagnostic.budgetMs,3000);
    assert(!Object.hasOwn(diagnostic,'databaseCode'));
    assert(!JSON.stringify(error).includes('secret'));
    return true;
  });
  assert.equal(cloudInbox(),null);
});

test('nonexecuting plan diagnostics preserve local settings and expose only fixed numeric and boolean fields',async()=>{
  const raw=[{Plan:{'Node Type':'Aggregate','Total Cost':120.5,'Plan Rows':1,Output:['private customer'],Plans:[
    {'Node Type':'Nested Loop','Plan Rows':4000,'Join Filter':'private actor',Plans:[
      {'Node Type':'Seq Scan','Plan Rows':2000,'Relation Name':'private_table',Filter:'private identifier'},
      {'Node Type':'Index Scan','Plan Rows':20,'Index Cond':'private identifier'},
    ]},
  ]},JIT:{Functions:5},Settings:{jit:'off',search_path:'private_schema'}}];
  const result=await explainReadFailure({sql:'SET LOCAL jit=off; SELECT 1;',now:()=>100,store:{query:async(sql,options)=>{
    assert.equal(sql,'SET LOCAL statement_timeout=3000; SET LOCAL jit=off; EXPLAIN (FORMAT JSON, SETTINGS TRUE) SELECT 1;');
    assert.equal(options.write,false);assert.equal(options.timeoutMs,3000);assert.equal(options.maxBytes,262144);
    assert(!sql.includes('ANALYZE'));return raw;
  }}});
  assert.match(result.querySha256,/^[a-f0-9]{64}$/);
  const {querySha256,...safe}=result;
  assert.deepEqual(safe,{available:true,budgetMs:3000,totalCost:120.5,planRows:1,maxPlanRows:4000,nodeCount:4,nestedLoopCount:1,seqScanCount:1,indexScanCount:1,cteScanCount:0,hashJoinCount:0,
    plan:[{parent:-1,type:'Aggregate',rows:1,cost:120.5},{parent:0,type:'Nested Loop',rows:4000},{parent:1,type:'Seq Scan',rows:2000},{parent:1,type:'Index Scan',rows:20}],planTruncated:false,jitPresent:true,jitSettingOff:true,populationAvailable:false,elapsedMs:0});
  assert(!JSON.stringify(result).includes('private'));
});

test('plan diagnostics reject compound or non-read statements and retain failure on unavailable plans',async()=>{
  for(const sql of ['SELECT 1; SELECT 2;','SET LOCAL jit=on; SELECT 1;','DELETE FROM private_table;','WITH private_cte AS (SELECT 1); SELECT 2;']){
    const result=await explainReadFailure({sql,now:()=>100,store:{query:async()=>assert.fail('Unsafe statement must not execute')}});
    assert.equal(result.available,false);
  }
  const result=await explainReadFailure({sql:'SELECT 1;',now:()=>100,store:{query:async()=>{throw Object.assign(new Error('private connection and SQL'),{databaseCode:'57014'});}}});
  assert.equal(result.available,false);assert.equal(result.databaseCode,'57014');
  assert(!JSON.stringify(result).includes('private'));
});

test('structural plans retain only known names, valid prior parents and a bounded prefix',()=>{
  const nodes=[{parent:-1,type:'Aggregate',rows:1,cost:10,subplan:'CTE account_identifier_lookup',output:'private'},
    {parent:0,type:'Nested Loop',join:'Left',innerUnique:true,cte:'account_link_lookup',index:'inbox_record_contact',relation:'inbox_record',filter:'private'},
    {parent:1,type:'private',cte:'private',index:'private',relation:'private',subplan:'private',join:'private'}];
  const result=compactReadPlan(nodes);
  assert.deepEqual(result,{plan:[{parent:-1,type:'Aggregate',rows:1,cost:10,subplan:'CTE account_identifier_lookup'},
    {parent:0,type:'Nested Loop',join:'Left',innerUnique:true,cte:'account_link_lookup',index:'inbox_record_contact',relation:'inbox_record'},
    {parent:1,type:'Other'}],planTruncated:false});
  assert(!JSON.stringify(result).includes('private'));
  assert.equal(compactReadPlan([{parent:-1,type:'Result'},{parent:4,type:'Result'}]).plan.length,1);
  const many=Array.from({length:200},(_,i)=>({parent:i-1,type:'CTE Scan',rows:20000,cost:10000,join:'Inner',innerUnique:false,cte:'account_identifier_matches',index:'inbox_record_contact',relation:'inbox_record',subplan:'CTE account_identifier_matches'}));
  const bounded=compactReadPlan(many);
  assert(bounded.plan.length<=128);assert.equal(bounded.planTruncated,true);
  assert(Buffer.byteLength(JSON.stringify(bounded.plan))<=8000);
  assert(bounded.plan.every((node,i)=>node.parent===i-1));
  assert.equal(compactReadPlan(Array.from({length:200},(_,i)=>({parent:i-1,type:'Result'}))).plan.length,128);
});

test('optional population counts use only the remaining budget and cannot discard a successful plan',async()=>{
  let clock=100,calls=0;
  const result=await explainReadFailure({sql:'SELECT 1;',now:()=>clock,store:{query:async(sql,options)=>{
    assert.equal(options.write,false);
    if(++calls===1){clock=350;return [{Plan:{'Node Type':'Result','Total Cost':1,'Plan Rows':1}}];}
    assert.equal(options.timeoutMs,2750);assert(sql.startsWith('SET LOCAL statement_timeout=2750;'));
    assert(sql.includes('jsonb_array_length'));assert(!sql.includes('jsonb_array_elements'));
    clock=3100;throw Object.assign(new Error('private population data'),{databaseCode:'57014'});
  }}});
  assert.equal(calls,2);assert.equal(result.available,true);assert.equal(result.totalCost,1);
  assert.equal(result.populationAvailable,false);assert.equal(result.populationDatabaseCode,'57014');
  assert.equal(result.elapsedMs,3000);assert.equal(result.budgetMs,3000);assert(!JSON.stringify(result).includes('private'));
  const counts=Object.fromEntries(populationFields.map(field=>[field,0]));
  let completeCalls=0;
  const complete=await explainReadFailure({sql:'SELECT 1;',now:()=>100,store:{query:async()=>++completeCalls===1?[{Plan:{'Node Type':'Result'}}]:{...counts,private:'hidden'}}});
  assert.equal(complete.populationAvailable,true);assert.deepEqual(complete.population,counts);
});

test('the existing read budget fails closed with a separate prerequisite phase receipt', async () => {
  let clock = 0;
  const actor = {_id:'000000000000000000000001',isActive:true,role:'viewer'};
  const store = {query:async () => {
    clock = 15000;
    return {actor,profile:{userId:actor._id,enabled:true,mode:'supervisor'}};
  }};
  await assert.rejects(verifyCanonicalCustomerServiceReads({store,now:()=>clock}),error => {
    assert.deepEqual(error.customerServiceReadFailure,{
      phase:'staff_context',code:'READ_BUDGET_EXCEEDED',elapsedMs:15000,budgetMs:15000,checks:[],
    });
    return true;
  });
  assert.equal(cloudInbox(),null);
});
