import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import pg from 'pg';
import {assertDatabase,verifySchema} from '../database.js';
import {StagingStore,userView,hash} from '../store.js';
import {completeDelivery} from '../business.js';
import {ingestDriverCapturePhoto} from '../domain/driverCapturePhotos.js';
const ports=[process.env.PGTESTPORT,process.env.PGRESTOREPORT].map(Number);
if(ports.some(p=>!Number.isSafeInteger(p)||p<1||p>65535)||ports[0]===ports[1]) throw new Error('Provide two distinct disposable local fixture ports.');
const pools=ports.map(port=>new pg.Pool({host:'127.0.0.1',port,user:'matter_staging_app',password:'fixture_app_only_7c36',database:'matter_staging',max:2,connectionTimeoutMillis:5000}));
try {
  for(const pool of pools){await assertDatabase(pool,'matter_staging_app');await verifySchema(pool);}
  const tables={users:'id,email,password_hash,role,profile,active,session_version,created_at',deliveries:'id,driver_id,status,scheduled_at,document,updated_at',bags:'code,id,version,document',uploads:'id,actor_id,capture_key,sha256,bytes,mime,delivery_id,created_at',reviews:'subject_key,actor_id,delivery_id,bag_code,document,created_at',actions:'actor_id,event_id,payload_hash,response',events:'actor_id,event_id,payload_hash,original_event,received_at',photos:'actor_id,photo_id,event_id,delivery_id,ledger_hash,md5,sha256,bytes,recorded_at'};
  const counts={};
  for(const [table,columns] of Object.entries(tables)) {
    const query=`SELECT ${columns} FROM driver_staging_${table} ORDER BY 1,2`;
    const before=(await pools[0].query(query)).rows,after=(await pools[1].query(query)).rows;
    assert.deepEqual(after,before,'Restore mismatch: '+table);counts[table]=after.length;
  }
  const restored=pools[1],store=new StagingStore(restored);
  const row=(await restored.query('SELECT * FROM driver_staging_photos ORDER BY actor_id,photo_id LIMIT 1')).rows[0];
  assert.ok(row,'Original photo must exist');
  const receipt=await ingestDriverCapturePhoto({actor:{id:row.actor_id,role:'driver'},photoId:row.photo_id,eventId:row.event_id,contentMd5:row.md5,bytes:row.bytes,repository:store.captureRepository()});
  assert.equal(receipt.data.duplicate,true);
  const food=(await restored.query("SELECT * FROM driver_staging_deliveries WHERE id='aaaaaaaaaaaaaaaaaaaaaaaa'")).rows[0];
  const actor=userView(await store.user(food.driver_id)),p=food.document.proof;
  const proof=Object.fromEntries(['photoUrl','images','photoCapturedAt','photoSource','cameraBinding','timestamp','location','handsetFix','qrSkipped','type'].map(k=>[k,p[k]]));
  const body={photoUrl:p.photoUrl,proof,location:p.location};
  const before=(await restored.query('SELECT count(*)::int AS n FROM driver_staging_actions')).rows[0].n;
  const result=await completeDelivery(store,actor,food.id,body,p.photoUrl.split('/uploads/')[0]);
  assert.equal(result.status,200);
  assert.equal((await restored.query('SELECT count(*)::int AS n FROM driver_staging_actions')).rows[0].n,before,'A replay must reuse its original receipt');
  console.log(JSON.stringify({recovery:'passed',counts,photoSha256:createHash('sha256').update(row.bytes).digest('hex'),originalBusinessProofSha256:hash(food.document.proof),duplicatePhotoReceipt:true,duplicateCompletionReceipt:true},null,2));
}finally{await Promise.all(pools.map(p=>p.end()));}
