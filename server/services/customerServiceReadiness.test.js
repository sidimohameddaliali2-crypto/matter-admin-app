import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {verifyCanonicalCustomerServiceReads,explainReadFailure} from './customerServiceReadiness.js';
import {cloudInbox, configureCloudInbox} from './customerServiceCloudStore.js';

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
    ['servicecustomers',{_id:'000000000000000000000005',customerId:'matter:0007',matterCustomerId:'0007',active:true,generation:'current',name:'Fictional account',phone:'971501112299',sourceStates:{nutritionDatabase:{state:'available'}}}],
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
    const diagnostic=sql.startsWith('SET LOCAL statement_timeout=3000;');
    assert.equal(options.timeoutMs,diagnostic?3000:15000);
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
    assert([15000,3000].includes(options.timeoutMs));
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
  assert.deepEqual(safe,{available:true,budgetMs:3000,totalCost:120.5,planRows:1,maxPlanRows:4000,nodeCount:4,nestedLoopCount:1,seqScanCount:1,indexScanCount:1,cteScanCount:0,hashJoinCount:0,jitPresent:true,jitSettingOff:true,elapsedMs:0});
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
