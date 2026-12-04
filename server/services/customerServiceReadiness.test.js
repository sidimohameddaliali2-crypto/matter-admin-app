import assert from 'node:assert/strict';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {verifyCanonicalCustomerServiceReads} from './customerServiceReadiness.js';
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
  const store = {query: async (sql, options) => {
    assert.equal(options.write,false);
    assert.equal(options.timeoutMs,15000);
    queries.push(sql);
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
    assert.equal(options.timeoutMs,15000);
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
    assert.deepEqual(error.customerServiceReadFailure,{
      phase:'inbox_unlinked',code:'READ_FAILED',elapsedMs:0,budgetMs:15000,
      checks:[{name:'inbox_open',elapsedMs:0,count:0,returned:0}],
    });
    assert(!JSON.stringify(error).includes('secret'));
    return true;
  });
  assert.equal(cloudInbox(),null);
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
