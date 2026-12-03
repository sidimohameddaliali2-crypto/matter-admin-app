import assert from 'node:assert/strict';
import pg from 'pg';
import mongoose from 'mongoose';
import {readFile} from 'node:fs/promises';
import {encodeCloudRecord} from '../services/customerServiceCloudStore.js';
import {publishDirectory} from '../services/customerServiceDirectoryWriter.js';

const port = 65436;
if (process.env.CUSTOMER_SERVICE_TEST_ISOLATED !== 'true') throw Error('Isolated test fixture required.');
const admin = new pg.Client({host:'127.0.0.1',port,user:'gallabox_test',database:'postgres'});
await admin.connect();
const database = 'customer_directory_publication_test';
await admin.query('CREATE DATABASE '+database);
const client = new pg.Client({host:'127.0.0.1',port,user:'gallabox_test',database});
await client.connect();
try {
  await client.query(await readFile(new URL('../migrations/20261107_gallabox_inbox.sql',import.meta.url),'utf8'));
  await client.query(`CREATE SCHEMA customer_service_private;
    CREATE TABLE customer_service_private.live_source(source text PRIMARY KEY,generation text,observed_at timestamptz,customer_count integer,payload text,persisted_at timestamptz DEFAULT now());
    INSERT INTO gallabox_private.inbox_head(singleton,origin) VALUES(true,'synthetic');`);
  const query = async (sql,params) => {
    const res = await client.query(sql,params);
    return res.rows?.length ? Object.values(res.rows[0])[0] : null;
  };
  const store = {
    query,
    archivePage: (kind,cursor,n) => query("SELECT coalesce(json_agg(x),'[]') FROM (SELECT kind,id,payload,sha256 FROM gallabox_private.inbox_record WHERE kind=$1 AND id>$2 ORDER BY id LIMIT $3) x",[kind,cursor,n]),
    stage: (run,rows) => query('INSERT INTO gallabox_private.inbox_staging(run_id,kind,id,body,payload,sha256) SELECT $1,kind,id,body,payload,sha256 FROM jsonb_to_recordset($2::jsonb) AS x(kind text,id text,body jsonb,payload text,sha256 text)',[run,JSON.stringify(rows)])
  };
  const oldAt = '2026-11-09T08:52:00Z', at = new Date().toISOString();
  const manifest = encodeCloudRecord('servicecustomerdirectorystates',{_id:new mongoose.Types.ObjectId(),key:'matter_customer_directory',
    activeGeneration:'prior',status:'ready',report:{uniqueCustomers:0,totalRemoteRecords:0,nutritionDatabaseObservedAt:oldAt,apiObservedAt:oldAt,automaticRefresh:{intervalMs:1800000}}});
  await query("INSERT INTO gallabox_private.inbox_record(kind,id,body,payload,sha256,revision) VALUES($1,$2,$3,$4,$5,0)",[manifest.kind,manifest.id,manifest.body,manifest.payload,manifest.sha256]);
  const row = {customerId:'matter:4',matterCustomerId:'4',name:"Synthetic O'Brien 🍉 $directory$",eligibleForAutomaticMatching:true,sourceObservedAt:at,subscriptions:[]};
  const mysql={customers:[row],report:{source:'nutrition_mysql_customers',observedAt:at,sourceRecordTotal:1,sourceCustomerTotal:1,uniqueCustomers:1,
    sourcePagesExhausted:true,fullCustomerDirectory:true,atomicSnapshot:true,reconciled:true,countBefore:1,countAfter:1,excludedCount:0,excludedSourceRecords:[],
    subscriptionCustomerLinks:[{subscriptionId:'8',matterCustomerId:'4'},{subscriptionId:'9',matterCustomerId:'4'}]}};
  const api={customers:[{...row,subscriptions:[{id:'8',status:'active'},{id:'9',status:'paused'}]}],report:{source:'matter_api_subscriptions',observedAt:at,
    uniqueCustomers:1,sourceSubscriptionTotal:2,detailsRead:2,detailsFailed:0,sourcePagesExhausted:true}};
  assert.equal((await publishDirectory({store,mysql,api})).applied,false);
  assert.equal(await query('SELECT count(*)::integer FROM gallabox_private.inbox_staging'),0);
  // A conflicting newer source, discovered during the final transaction, must
  // roll back the first mirror as well as the directory and revision.
  await query("INSERT INTO customer_service_private.live_source VALUES('matter_api_subscriptions','newer',now()+interval '1 day',1,'{}',now())");
  await assert.rejects(publishDirectory({store,mysql,api,apply:true}));
  assert.equal(await query('SELECT revision::int FROM gallabox_private.inbox_head'),0);
  assert.equal(await query('SELECT count(*)::int FROM customer_service_private.live_source'),1);
  await query("DELETE FROM customer_service_private.live_source WHERE source='matter_api_subscriptions'");
  const applied = await publishDirectory({store,mysql,api,apply:true});
  assert.equal(applied.applied,true);
  assert.equal(await query("SELECT customer_count FROM customer_service_private.live_source WHERE source='matter_api_subscriptions'"),1);
  assert.equal(await query("SELECT body->>'name' FROM gallabox_private.inbox_record WHERE kind='servicecustomers'"),row.name);
  assert.equal(await query('SELECT count(*)::int FROM gallabox_private.inbox_staging'),0);
  assert.equal((await publishDirectory({store,mysql,api,apply:true})).duplicate,true);
  assert.equal(await query('SELECT revision::int FROM gallabox_private.inbox_head'),1);
} finally {
  await client.end();
  await admin.query('DROP DATABASE '+database);
  await admin.end();
}
