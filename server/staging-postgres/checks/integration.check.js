import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import pg from 'pg';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import {createHash,randomBytes} from 'node:crypto';
import {stagingConfig} from '../config.js';
import {migrate,assertDatabase,verifySchema,createPool} from '../database.js';
import {seedFixtures,fixtureIds as ids} from '../fixtures.js';
import {createPostgresStagingApp} from '../app.js';
import {prepareDailyFixtures,inspectDailyFixtures} from '../dailyFixtures.js';

test('PostgreSQL 18 driver staging: persistent evidence and complete workflows',{skip:!process.env.PGTESTPORT},async t=>{
  const port=Number(process.env.PGTESTPORT);
  assert.ok(Number.isSafeInteger(port)&&port>0&&port<65536);
  // Never inherit PGHOST, credentials, URLs, dotenv files or a cloud database.
  const admin=new pg.Pool({host:'127.0.0.1',port,user:'doadmin',password:'local_fixture_only_7c36',database:'matter_staging',max:2,connectionTimeoutMillis:5000});
  let pool,server;
  try {
    const identity=(await admin.query('SELECT current_database() AS db,current_user AS usr')).rows[0];
    assert.deepEqual(identity,{db:'matter_staging',usr:'doadmin'});
    await admin.query("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='matter_staging_app') THEN CREATE ROLE matter_staging_app LOGIN PASSWORD 'fixture_app_only_7c36'; END IF; END $$;");
    await admin.query('DROP SCHEMA public CASCADE;CREATE SCHEMA public AUTHORIZATION doadmin;');
    await migrate(admin); await migrate(admin);
    const config=stagingConfig({APP_ENV:'staging',STAGING_LOCAL_FIXTURE:'1',PGHOST:'127.0.0.1',PGPORT:String(port),PGDATABASE:'matter_staging',PGUSER:'matter_staging_app',PGPASSWORD:'fixture_app_only_7c36',CLIENT_URL:'http://127.0.0.1',JWT_SECRET:'fixture_secret_'.repeat(4),ENABLE_DRIVER_CAPTURE_INGESTION:'1'});
    pool=createPool(config);await assertDatabase(pool,'matter_staging_app');await verifySchema(pool);
    const credentials={driverPassword:'Synthetic_driver_7c36',adminPassword:'Synthetic_admin_7c36',otherPassword:'Synthetic_other_7c36'};
    await seedFixtures(pool,credentials);
    const runtime=createPostgresStagingApp({pool,config});
    server=http.createServer(runtime.app);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    config.origin='http://127.0.0.1:'+server.address().port;
    const request=async(path,{actor=ids.driver,token,body,headers={},method='GET',binary}={})=>{
      const auth=token??jwt.sign({id:actor,sv:0},config.jwtSecret,{algorithm:'HS256',audience:'matter-driver-staging',issuer:'matter-staging'});
      const response=await fetch(config.origin+path,{method,headers:{Authorization:'Bearer '+auth,...(body?{'Content-Type':'application/json'}:{}),...headers},body:binary??(body?JSON.stringify(body):undefined)});
      const value=await response.json();return {status:response.status,value};
    };
    const jpeg=await sharp({create:{width:16,height:16,channels:3,background:'#fff'}}).jpeg().toBuffer();
    const upload=async(actor=ids.driver,bytes=jpeg,photoKey)=>{
      const form=new FormData();form.append('image',new Blob([bytes],{type:'image/jpeg'}),'blank.jpg');
      const result=await request('/api/upload/delivery-photo',{actor,method:'POST',binary:form,headers:photoKey?{'X-Photo-Id':photoKey}:{}});
      assert.equal(result.status,200,JSON.stringify(result.value));return result.value.url;
    };
    let imageWidth=25;
    const freshPhoto=async()=>upload(ids.driver,await sharp({create:{width:imageWidth++,height:16,channels:3,background:'#fff'}}).jpeg().toBuffer());
    const addDelivery=async(type='Delivery')=>{
      const id=randomBytes(12).toString('hex'),scheduledTime=new Date().toISOString();
      await pool.query('INSERT INTO driver_staging_deliveries(id,driver_id,status,scheduled_at,document) VALUES($1,$2,$3,$4,$5)',[id,ids.driver,'assigned',scheduledTime,{_id:id,type,status:'assigned',scheduledTime,customerId:'C-STAGING',customerName:'Synthetic customer',proof:{},timeline:[]}]);return id;
    };
    let photo;
    await t.test('health identifies PostgreSQL staging and disabled jobs',async()=>{
      const r=await request('/api/health');assert.equal(r.status,200);assert.equal(r.value.databaseEngine,'postgresql');assert.equal(r.value.backgroundJobsEnabled,false);
    });
    await t.test('real password login and invalid password',async()=>{
      const login=await request('/api/auth/login',{method:'POST',body:{email:'driver.staging@matter.com',password:credentials.driverPassword}});
      assert.equal(login.status,200);const claims=jwt.decode(login.value.token);assert.equal(claims.exp-claims.iat,7*86400);
      assert.equal((await request('/api/auth/login',{method:'POST',body:{email:'driver.staging@matter.com',password:'wrong'}})).status,401);
    });
    await t.test('delivery and driver authorization are account-scoped',async()=>{
      assert.equal((await request('/api/deliveries/'+ids.food,{actor:ids.other})).status,403);
      assert.equal((await request('/api/drivers/'+ids.driver+'/availability',{actor:ids.other,method:'PUT',body:{isAvailable:true}})).status,403);
      assert.equal((await request('/api/deliveries',{actor:ids.other})).value.data.length,0);
    });
    await t.test('multipart photo upload is durable, deduplicated and byte-identical',async()=>{
      photo=await upload(ids.driver,jpeg,'fixture-photo-1');assert.equal(await upload(ids.driver,jpeg,'fixture-photo-1'),photo);
      const row=(await pool.query('SELECT bytes FROM driver_staging_uploads')).rows[0];assert.deepEqual(row.bytes,jpeg);
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM driver_staging_uploads')).rows[0].n,1);
    });
    await t.test('identical image bytes in distinct captures keep separate delivery associations',async()=>{
      const first=await upload(ids.driver,jpeg,'same-bytes-capture-a'),second=await upload(ids.driver,jpeg,'same-bytes-capture-b');
      assert.notEqual(first,second);
      for(const url of [first,second]) {
        const id=await addDelivery();
        assert.equal((await request('/api/deliveries/'+id+'/complete',{method:'POST',body:{photoUrl:url,proof:{qrSkipped:true}}})).status,200);
      }
      const form=new FormData();form.append('image',new Blob([await sharp(jpeg).resize(20).jpeg().toBuffer()],{type:'image/jpeg'}),'blank.jpg');
      assert.equal((await request('/api/upload/delivery-photo',{method:'POST',binary:form,headers:{'X-Photo-Id':'same-bytes-capture-a'}})).status,409);
    });
    await t.test('managed camera filenames provide stable legacy upload retry identity',async()=>{
      const attempt=async()=>{const form=new FormData();form.append('image',new Blob([jpeg],{type:'image/jpeg'}),'1796200000000-ab123.jpg');return request('/api/upload/delivery-photo',{method:'POST',binary:form});};
      const a=await attempt(),b=await attempt();assert.equal(a.status,200);assert.equal(a.value.url,b.value.url);
    });
    const shutter=new Date(Date.now()-10000).toISOString(), submitted=new Date(Date.now()-1000).toISOString();
    await t.test('missing or explicitly unknown camera clock remains unavailable across review retries',async()=>{
      const id=await addDelivery('Collection'),url=await freshPhoto();
      const input={photoUrl:url,proof:{timestamp:submitted,type:'bag_collection',bagId:'BAG-T99999991',scannedBags:['BAG-T99999991']}};
      const first=await request('/api/deliveries/'+id+'/complete',{method:'POST',body:input});
      assert.equal(first.status,409);const original=first.value.data.delivery.proof;
      assert.equal(original.photoCapturedAt,null);assert.equal(original.photoCaptureTimeStatus,'unavailable');
      assert.equal(original.timestamp,submitted);assert.ok(original.receivedAt);
      const retry=await request('/api/deliveries/'+id+'/complete',{method:'POST',body:{...input,proof:{...input.proof,photoCapturedAt:null,timestamp:new Date().toISOString()}}});
      assert.equal(retry.status,409);assert.equal(retry.value.data.delivery.proof.photoCapturedAt,null);
      assert.equal(retry.value.data.delivery.proof.receivedAt,original.receivedAt);
      assert.equal(retry.value.data.delivery.proof.photoCaptureTimeStatus,'unavailable');
      const replacement=await freshPhoto();
      const known=await request('/api/deliveries/'+id+'/complete',{method:'POST',body:{...input,photoUrl:replacement,proof:{...input.proof,photoCapturedAt:shutter}}});
      assert.equal(known.status,409);assert.equal(known.value.data.delivery.proof.photoCapturedAt,shutter);
      const unknown=await request('/api/deliveries/'+id+'/complete',{method:'POST',body:{...input,photoUrl:await freshPhoto()}});
      assert.equal(unknown.status,409);assert.equal(unknown.value.data.delivery.proof.photoCapturedAt,null);
      assert.equal(unknown.value.data.delivery.proof.photoCaptureTimeStatus,'unavailable');
    });
    const proof={photoUrl:null,images:[],photoCapturedAt:shutter,photoSource:'camera',cameraBinding:{actorId:ids.driver,orderId:ids.food,capturedAt:shutter},timestamp:submitted,location:{lat:25,lng:55},handsetFix:{version:1,observedAt:shutter,accuracyMetres:8},qrSkipped:true,type:'photo_only'};
    let originalProof;
    await t.test('photo-only completion keeps shutter time and fresh handset receipt',async()=>{
      proof.photoUrl=photo;proof.images=[photo];
      const r=await request('/api/deliveries/'+ids.food+'/complete',{method:'POST',body:{photoUrl:photo,proof,location:proof.location}});
      assert.equal(r.status,200,JSON.stringify(r.value));
      const d=r.value.data.delivery;assert.equal(d.status,'delivered');assert.equal(d.proof.photoCapturedAt,shutter);
      assert.ok(d.fleetProofReceipt.handsetFix.sha256);originalProof=d.proof;
    });
    await t.test('replay does not change original proof or add a second completion',async()=>{
      const r=await request('/api/deliveries/'+ids.food+'/complete',{method:'POST',body:{photoUrl:photo,proof,location:proof.location}});
      assert.equal(r.status,200);assert.deepEqual(r.value.data.delivery.proof,originalProof);
      const d=(await pool.query('SELECT document FROM driver_staging_deliveries WHERE id=$1',[ids.food])).rows[0].document;
      assert.equal(d.timeline.filter(e=>e.status==='delivered').length,1);
    });
    await t.test('new account cannot submit another driver photo or native evidence',async()=>{
      assert.equal((await request('/api/deliveries/'+ids.food+'/complete',{actor:ids.other,method:'POST',body:{photoUrl:photo,proof}})).status,403);
    });
    await t.test('camera binding and capture metadata cannot be rebound',async()=>{
      const r=await request('/api/deliveries/'+ids.gps+'/complete',{method:'POST',body:{photoUrl:photo,proof:{...proof,cameraBinding:{...proof.cameraBinding,orderId:ids.gps}}}});
      assert.equal(r.status,403);
    });
    await t.test('collection without any label stays open and retains its photo review',async()=>{
      const id=await addDelivery('Collection'),url=await freshPhoto();
      const before=(await pool.query('SELECT code,document FROM driver_staging_bags ORDER BY code')).rows;
      const body={photoUrl:url,proof:{type:'bag_collection',scannedBags:[],qrSkipped:true,verified:true,timestamp:new Date().toISOString()}};
      const result=await request('/api/deliveries/'+id+'/complete',{method:'POST',body});
      assert.equal(result.status,409,JSON.stringify(result.value));
      assert.equal(result.value.collectionOpen,true);
      assert.equal(result.value.data.delivery.status,'assigned');
      assert.equal(result.value.data.delivery.proof.photoUrl,url);
      assert.equal(result.value.data.delivery.proof.verified,false);
      assert.equal((await request('/api/deliveries/'+id+'/complete',{method:'POST',body})).status,409);
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM driver_staging_reviews WHERE delivery_id=$1',[id])).rows[0].n,1);
      assert.deepEqual((await pool.query('SELECT code,document FROM driver_staging_bags ORDER BY code')).rows,before);
      assert.equal(result.value.data.delivery.timeline.length,0);
    });
    let collectionPhoto, collectionProof;
    await t.test('unknown bag leaves collection open and saves review and photo atomically',async()=>{
      // A distinct JPEG gives the collection its own owner-bound asset.
      const image=await sharp({create:{width:17,height:16,channels:3,background:'#fff'}}).jpeg().toBuffer();
      const form=new FormData();form.append('image',new Blob([image],{type:'image/jpeg'}),'blank2.jpg');
      collectionPhoto=(await request('/api/upload/delivery-photo',{method:'POST',binary:form})).value.url;
      const clock=new Date().toISOString();
      collectionProof={photoUrl:collectionPhoto,images:[collectionPhoto],photoCapturedAt:shutter,timestamp:clock,type:'bag_collection',bagId:'BAG-T99999999',scannedBags:['BAG-T99999999'],bagAcquisitions:[{orderId:ids.collection,bagId:'BAG-T99999999',method:'qr',scannedAt:clock}]};
      const input={proof:collectionProof,photoUrl:collectionPhoto,bagId:'BAG-T99999999'};
      const r=await request('/api/deliveries/'+ids.collection+'/complete',{method:'POST',body:input});
      assert.equal(r.status,409,JSON.stringify(r.value));assert.equal(r.value.collectionOpen,true);assert.equal(r.value.bagExceptions.length,1);
      assert.equal(r.value.data.delivery.status,'assigned');assert.equal(r.value.data.delivery.proof.photoUrl,collectionPhoto);
      assert.equal((await request('/api/deliveries/'+ids.collection+'/complete',{method:'POST',body:input})).status,409);
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM driver_staging_reviews WHERE delivery_id=$1',[ids.collection])).rows[0].n,1);
    });
    await t.test('corrected camera scan completes collection using the original photo',async()=>{
      const bagId='BAG-T61202002';const scannedAt=new Date().toISOString();
      const next={...collectionProof,bagId,scannedBags:[bagId],bagAcquisitions:[{orderId:ids.collection,bagId,method:'qr',scannedAt}]};
      const r=await request('/api/deliveries/'+ids.collection+'/complete',{method:'POST',body:{proof:next,photoUrl:collectionPhoto,bagId}});
      assert.equal(r.status,200,JSON.stringify(r.value));assert.equal(r.value.data.delivery.status,'collected');
      assert.equal(r.value.data.delivery.proof.photoCapturedAt,shutter);
      const bag=(await pool.query("SELECT document FROM driver_staging_bags WHERE code='BAG-T61202002'")).rows[0].document;
      assert.equal(bag.lifecycleState,'collected');assert.equal(bag.history.filter(e=>e.eventType==='collect').length,1);
    });
    await t.test('physical acceptance is required and duplicate acceptance adds no movement',async()=>{
      const input={bagId:'BAG-T61202001',action:'accept',eventId:'accept:fixture:1',expectedVersion:1};
      assert.equal((await request('/api/bag-operations/movements',{method:'POST',body:input})).status,200);
      assert.equal((await request('/api/bag-operations/movements',{method:'POST',body:input})).status,200);
      const bag=(await pool.query("SELECT document FROM driver_staging_bags WHERE code='BAG-T61202001'")).rows[0].document;
      assert.equal(bag.lifecycleState,'outbound');assert.equal(bag.history.filter(e=>e.eventType==='accept').length,1);
    });
    await t.test('bag collection retry preserves the original movement and does not mark warehouse availability',async()=>{
      const input={eventId:'return:duplicate:1',acquisition:{method:'qr',scannedAt:new Date().toISOString()}};
      const r=await request('/api/bags/BAG_T61202003/return',{method:'PATCH',body:input});
      assert.equal(r.status,200,JSON.stringify(r.value));
      assert.equal((await request('/api/bags/BAG_T61202003/return',{method:'PATCH',body:input})).status,200);
      assert.equal(r.value.data.bag.lifecycleState,'collected');assert.notEqual(r.value.data.bag.status,'available');
    });
    const md5=createHash('md5').update(jpeg).digest('hex');
    const event={schemaVersion:1,eventId:'photo:test:1',eventType:'photo.captured',accountId:ids.driver,installationId:'fixture-install',bootSessionId:'fixture-boot',shiftId:'fixture-shift',sequence:'1',localQueuedAt:new Date().toISOString(),data:{photoId:'photo-1',deliveryId:ids.gps,capturedAt:shutter,captureCompletedAt:shutter,byteSize:jpeg.length,contentMd5:md5,captureLocation:{status:'unavailable',reason:'no_fix'}}};
    await t.test('capture ledger handles retries and rejects changed identities',async()=>{
      const first=await request('/api/driver-events/batch',{method:'POST',body:{events:[event]}});
      assert.equal(first.value.data.accepted.length,1,JSON.stringify(first));
      assert.equal(first.value.data.deliveryStateApplied,false);
      const retry=await request('/api/driver-events/batch',{method:'POST',body:{events:[event]}});assert.equal(retry.value.data.accepted[0].duplicate,true);
      const changed=await request('/api/driver-events/batch',{method:'POST',body:{events:[{...event,sequence:'2'}]}});
      assert.equal(changed.value.data.rejected[0].reason,'event_identity_conflict');
    });
    await t.test('a storage failure returns retryable evidence without a false commit acknowledgement',async()=>{
      const retryEvent={...event,eventId:'photo:storage-failure',data:{...event.data,photoId:'photo-storage-failure'}};
      await admin.query("CREATE FUNCTION driver_staging_fixture_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic storage failure'; END $$;");
      await admin.query("CREATE TRIGGER driver_staging_fixture_fail BEFORE INSERT ON driver_staging_events FOR EACH ROW WHEN (NEW.event_id='photo:storage-failure') EXECUTE FUNCTION driver_staging_fixture_fail()");
      try {
        const r=await request('/api/driver-events/batch',{method:'POST',body:{events:[retryEvent]}});
        assert.equal(r.value.data.accepted.length,0);assert.equal(r.value.data.retryable.length,1);assert.equal(r.value.data.serverCommittedAt,null);
        assert.equal((await pool.query('SELECT count(*)::int AS n FROM driver_staging_events WHERE event_id=$1',[retryEvent.eventId])).rows[0].n,0);
      }finally{await admin.query('DROP TRIGGER driver_staging_fixture_fail ON driver_staging_events;DROP FUNCTION driver_staging_fixture_fail()');}
      assert.equal((await request('/api/driver-events/batch',{method:'POST',body:{events:[retryEvent]}})).value.data.accepted.length,1);
    });
    await t.test('original photo bytes are acknowledged, immutable, account-bound and checksum-verified',async()=>{
      const options={method:'PUT',binary:jpeg,headers:{'Content-Type':'image/jpeg','X-Capture-Event-Id':event.eventId,'X-Content-MD5':md5}};
      const first=await request('/api/driver-events/photos/photo-1',options);assert.equal(first.status,200,JSON.stringify(first));assert.equal(first.value.data.durablyStored,true);
      assert.equal((await request('/api/driver-events/photos/photo-1',options)).value.data.duplicate,true);
      const stored=(await pool.query('SELECT bytes FROM driver_staging_photos')).rows[0].bytes;assert.deepEqual(stored,jpeg);
      assert.equal((await request('/api/driver-events/photos/photo-1',{...options,actor:ids.other})).status,409);
      await assert.rejects(()=>pool.query("UPDATE driver_staging_photos SET sha256=repeat('0',64)"));
      await assert.rejects(()=>admin.query("UPDATE driver_staging_photos SET sha256=repeat('0',64)"),/immutable/);
    });
    await t.test('restarting pool and API preserves pending business state and original evidence',async()=>{
      const listenPort=server.address().port;
      await new Promise(resolve=>server.close(resolve));await pool.end();pool=createPool(config);await verifySchema(pool);
      const next=createPostgresStagingApp({pool,config});server=http.createServer(next.app);await new Promise(resolve=>server.listen(listenPort,'127.0.0.1',resolve));
      const row=(await pool.query('SELECT original_event FROM driver_staging_events WHERE event_id=$1',[event.eventId])).rows[0];assert.deepEqual(row.original_event,event);
      assert.deepEqual((await pool.query('SELECT bytes FROM driver_staging_photos')).rows[0].bytes,jpeg);
      assert.equal((await request('/api/deliveries/'+ids.food)).value.data.delivery.status,'delivered');
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM driver_staging_reviews WHERE delivery_id=$1',[ids.collection])).rows[0].n,1);
      assert.deepEqual(Buffer.from(await (await fetch(photo)).arrayBuffer()),jpeg);
      assert.equal((await request('/api/deliveries/'+ids.food+'/complete',{method:'POST',body:{photoUrl:photo,proof,location:proof.location}})).status,200);
      const retry=await request('/api/driver-events/photos/photo-1',{method:'PUT',binary:jpeg,headers:{'Content-Type':'image/jpeg','X-Capture-Event-Id':event.eventId,'X-Content-MD5':md5}});
      assert.equal(retry.value.data.duplicate,true);
    });
    await t.test('a changed action payload conflicts without a second mutation',async()=>{
      const headers={'Idempotency-Key':'status:stable:1'};
      assert.equal((await request('/api/deliveries/'+ids.gps+'/status',{method:'PUT',headers,body:{status:'on_route'}})).status,200);
      assert.equal((await request('/api/deliveries/'+ids.gps+'/status',{method:'PUT',headers,body:{status:'failed'}})).status,409);
    });
    await t.test('stale offline location cannot replace a newer driver location',async()=>{
      const path='/api/drivers/'+ids.driver+'/location';
      const fresh={latitude:25,longitude:55,timestamp:new Date().toISOString()};
      await request(path,{method:'PUT',body:fresh});await request(path,{method:'PUT',body:{...fresh,latitude:10,timestamp:'2020-01-01T00:00:00Z'}});
      const row=(await pool.query('SELECT profile FROM driver_staging_users WHERE id=$1',[ids.driver])).rows[0];assert.deepEqual(row.profile.location,fresh);
    });
    await t.test('concurrent duplicate completions commit one action and one timeline entry',async()=>{
      const id=await addDelivery(),url=await freshPhoto(),body={photoUrl:url,proof:{photoUrl:url,qrSkipped:true,type:'photo_only',timestamp:new Date().toISOString()}};
      const results=await Promise.all(Array.from({length:12},()=>request('/api/deliveries/'+id+'/complete',{method:'POST',body,headers:{'Idempotency-Key':'concurrent:'+id}})));
      for(const r of results) assert.equal(r.status,200,JSON.stringify(r));
      const row=(await pool.query('SELECT document FROM driver_staging_deliveries WHERE id=$1',[id])).rows[0];
      assert.equal(row.document.timeline.length,1);
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM driver_staging_actions WHERE event_id=$1',['concurrent:'+id])).rows[0].n,1);
    });
    await t.test('capture-time GPS absence preserves photo clock without a protected GPS receipt',async()=>{
      const id=await addDelivery(),url=await freshPhoto();
      const r=await request('/api/deliveries/'+id+'/complete',{method:'POST',body:{photoUrl:url,location:{lat:25,lng:55},proof:{photoUrl:url,photoCapturedAt:shutter,timestamp:submitted,notes:'GPS unavailable at capture; point recorded at completion',qrSkipped:true}}});
      assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.value.data.delivery.proof.photoCapturedAt,shutter);
      assert.equal(r.value.data.delivery.fleetProofReceipt,undefined);
    });
    await t.test('a completed photo cannot be retimestamped or replaced',async()=>{
      const changed=new Date(Date.parse(shutter)+1000).toISOString();
      const r=await request('/api/deliveries/'+ids.food+'/complete',{method:'POST',body:{photoUrl:photo,proof:{...proof,photoCapturedAt:changed,cameraBinding:{...proof.cameraBinding,capturedAt:changed}}}});
      assert.equal(r.status,409);
      assert.equal((await request('/api/deliveries/'+ids.food+'/complete',{method:'POST',body:{photoUrl:await freshPhoto(),proof:{qrSkipped:true}}})).status,409);
      assert.deepEqual((await request('/api/deliveries/'+ids.food)).value.data.delivery.proof,originalProof);
    });
    await t.test('food delivery with a manually reported bag finishes without claiming custody',async()=>{
      const id=await addDelivery(),url=await freshPhoto();
      const before=(await pool.query("SELECT document FROM driver_staging_bags WHERE code='BAG-T61202001'")).rows[0].document;
      const r=await request('/api/deliveries/'+id+'/complete',{method:'POST',body:{photoUrl:url,bagId:'BAG-T61202001',proof:{photoUrl:url,bagId:'BAG-T61202001',verified:true,bagAcquisitions:[{orderId:id,bagId:'BAG-T61202001',method:'manual'}]}}});
      assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.value.bagExceptions.length,1);
      assert.equal(r.value.data.delivery.status,'delivered');assert.equal(r.value.data.delivery.proof.verified,false);
      assert.deepEqual((await pool.query("SELECT document FROM driver_staging_bags WHERE code='BAG-T61202001'")).rows[0].document,before);
    });
    await t.test('a failed delivery save rolls back custody, photo binding and the action receipt together',async()=>{
      const id=await addDelivery(),url=await freshPhoto(),bagId='BAG-T61202001';
      const before=(await pool.query('SELECT document FROM driver_staging_bags WHERE code=$1',[bagId])).rows[0].document;
      const count=(await pool.query('SELECT count(*)::int AS n FROM driver_staging_actions')).rows[0].n;
      await admin.query("CREATE FUNCTION driver_staging_fixture_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic storage failure'; END $$;");
      await admin.query(`CREATE TRIGGER driver_staging_fixture_fail BEFORE UPDATE ON driver_staging_deliveries FOR EACH ROW WHEN (NEW.id='${id}') EXECUTE FUNCTION driver_staging_fixture_fail()`);
      try {
        const r=await request('/api/deliveries/'+id+'/complete',{method:'POST',headers:{'Idempotency-Key':'rollback:'+id},body:{photoUrl:url,bagId,proof:{bagId,bagAcquisitions:[{orderId:id,bagId,method:'qr',scannedAt:new Date().toISOString()}]}}});
        assert.equal(r.status,503);assert.equal(r.value.success,false);
        assert.deepEqual((await pool.query('SELECT document FROM driver_staging_bags WHERE code=$1',[bagId])).rows[0].document,before);
        assert.equal((await pool.query('SELECT delivery_id FROM driver_staging_uploads WHERE id=$1',[url.split('/').at(-1)])).rows[0].delivery_id,null);
        assert.equal((await pool.query('SELECT count(*)::int AS n FROM driver_staging_actions')).rows[0].n,count);
        assert.equal((await request('/api/deliveries/'+id)).value.data.delivery.status,'assigned');
      }finally{await admin.query('DROP TRIGGER driver_staging_fixture_fail ON driver_staging_deliveries;DROP FUNCTION driver_staging_fixture_fail()');}
    });
    await t.test('full physical custody cycle preserves completion and requires warehouse release',async()=>{
      const id=await addDelivery(),url=await freshPhoto(),bagId='BAG-T61202001',scannedAt=new Date().toISOString();
      const r=await request('/api/deliveries/'+id+'/complete',{method:'POST',body:{photoUrl:url,bagId,proof:{photoUrl:url,bagId,verified:true,bagAcquisitions:[{orderId:id,bagId,method:'qr',scannedAt}]}}});
      assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.value.data.delivery.proof.verified,true);
      const back=await request('/api/bags/'+bagId+'/return',{method:'PATCH',body:{eventId:'full:collect:'+id,acquisition:{method:'qr',scannedAt:new Date().toISOString()}}});assert.equal(back.status,200,JSON.stringify(back));
      const receive={bagId,action:'receive',eventId:'full:receive:'+id,note:'Synthetic physical warehouse receipt'};
      assert.equal((await request('/api/bag-operations/movements',{actor:ids.admin,method:'POST',body:receive})).status,200);
      assert.equal((await request('/api/bag-operations/movements',{actor:ids.admin,method:'POST',body:receive})).status,200);
      const doc=(await request('/api/deliveries/'+id)).value.data.delivery;
      assert.equal(doc.status,'delivered');assert.equal(doc.bagAssignment.status,'returned');assert.equal(doc.bagReturnReceipts.length,1);
      const release=await request('/api/bag-operations/movements',{actor:ids.admin,method:'POST',body:{bagId,action:'release',eventId:'full:release:'+id,inspected:true}});
      assert.equal(release.status,200,JSON.stringify(release));assert.equal(release.value.data.bag.lifecycleState,'ready');
    });
    await t.test('failed stops can be retried without losing the assignment',async()=>{
      const id=await addDelivery();
      assert.equal((await request('/api/deliveries/'+id+'/status',{method:'PUT',body:{status:'cancelled',proof:{failReason:'customer_unavailable'}}})).value.data.delivery.status,'failed');
      assert.equal((await request('/api/deliveries/'+id+'/status',{method:'PUT',body:{status:'pending'}})).value.data.delivery.status,'pending');
      assert.equal((await request('/api/deliveries/'+id+'/start',{method:'POST',body:{}})).value.data.delivery.status,'on_route');
      assert.equal((await request('/api/deliveries/'+id+'/status',{method:'PUT',body:{status:'failed'}})).value.data.delivery.status,'failed');
      assert.equal((await request('/api/deliveries/'+id+'/status',{method:'PUT',body:{status:'pending'}})).value.data.delivery.status,'pending');
      assert.equal((await request('/api/deliveries/'+id+'/start',{method:'POST',body:{}})).value.data.delivery.status,'on_route');
      assert.equal((await pool.query('SELECT status FROM driver_staging_deliveries WHERE id=$1',[id])).rows[0].status,'on_route');
    });
    await t.test('synthetic dispatch creation and reassignment are isolated, atomic and idempotent',async()=>{
      const body={synthetic:true,type:'Delivery',driverId:ids.driver,testName:'Dispatch fixture'};
      const headers={'Idempotency-Key':'dispatch:create:1'};
      assert.equal((await request('/api/deliveries',{method:'POST',body,headers})).status,403);
      const a=await request('/api/deliveries',{actor:ids.admin,method:'POST',body,headers});assert.equal(a.status,201,JSON.stringify(a));
      const b=await request('/api/deliveries',{actor:ids.admin,method:'POST',body,headers});assert.equal(a.value.data.delivery._id,b.value.data.delivery._id);
      const id=a.value.data.delivery._id;
      const reassign=await request('/api/deliveries/assign-driver',{actor:ids.admin,method:'PATCH',headers:{'Idempotency-Key':'dispatch:assign:1'},body:{driverId:ids.other,deliveryIds:[id]}});
      assert.equal(reassign.status,200,JSON.stringify(reassign));assert.equal((await request('/api/deliveries/'+id)).status,403);
      assert.equal((await request('/api/deliveries/'+id,{actor:ids.other})).status,200);
      const fail=await request('/api/deliveries/unassign-driver',{actor:ids.admin,method:'PATCH',headers:{'Idempotency-Key':'dispatch:atomic:1'},body:{deliveryIds:[id,ids.food]}});
      assert.equal(fail.status,409);assert.equal((await request('/api/deliveries/'+id,{actor:ids.other})).status,200);
      const unassign=await request('/api/deliveries/unassign-driver',{actor:ids.admin,method:'PATCH',headers:{'Idempotency-Key':'dispatch:unassign:1'},body:{deliveryIds:[id]}});
      assert.equal(unassign.status,200);assert.equal((await request('/api/deliveries/'+id,{actor:ids.other})).status,403);
    });
    await t.test('unavailable GPS with live coordinates is rejected honestly',async()=>{
      const bad={...event,eventId:'photo:bad-gps',data:{...event.data,photoId:'bad-gps',captureLocation:{status:'unavailable',latitude:25,longitude:55}}};
      const r=await request('/api/driver-events/batch',{method:'POST',body:{events:[bad]}});
      assert.equal(r.value.data.accepted.length,0);assert.equal(r.value.data.rejected[0].reason,'unavailable_gps_has_live_coordinates');
      const id=await addDelivery();
      const r2=await request('/api/deliveries/'+id+'/complete',{method:'POST',body:{photoUrl:await freshPhoto(),proof:{photoEvidence:{schemaVersion:1,photoId:'bad',deliveryId:id,byteSize:jpeg.length,contentMd5:md5,captureStartedAt:shutter,location:{status:'unavailable',latitude:25,longitude:55}}}}});
      assert.equal(r2.status,400);
    });
    await t.test('event actor mismatches, malformed image input and oversized evidence are rejected',async()=>{
      const r=await request('/api/driver-events/batch',{actor:ids.other,method:'POST',body:{events:[event]}});assert.equal(r.value.data.rejected[0].reason,'account_mismatch');
      const bad=new FormData();bad.append('image',new Blob([Buffer.from('invalid')],{type:'image/jpeg'}),'bad.jpg');assert.equal((await request('/api/upload/delivery-photo',{method:'POST',binary:bad})).status,422);
      const options={method:'PUT',binary:Buffer.alloc(750001),headers:{'Content-Type':'image/jpeg','X-Capture-Event-Id':event.eventId,'X-Content-MD5':md5}};
      assert.equal((await request('/api/driver-events/photos/photo-1',options)).status,413);
    });
    await t.test('profile editing cannot escalate roles or discard GPS',async()=>{
      const before=(await pool.query('SELECT profile FROM driver_staging_users WHERE id=$1',[ids.driver])).rows[0].profile.location;
      const r=await request('/api/auth/profile',{method:'PUT',body:{firstName:'Renamed fixture',role:'admin',permissions:{all:true}}});
      assert.equal(r.status,200);assert.equal(r.value.data.user.role,'driver');assert.deepEqual(r.value.data.user.profile.location,before);
    });
    await t.test('runtime refuses administrative migrations',async()=>assert.rejects(()=>migrate(pool),/role/));
    await t.test('password change invalidates old sessions and survives sign-in',async()=>{
      assert.equal((await request('/api/auth/change-password',{method:'PUT',body:{currentPassword:credentials.otherPassword,newPassword:'Replacement_fixture_7c36'},actor:ids.other})).status,200);
      assert.equal((await request('/api/auth/me',{actor:ids.other})).status,401);
      assert.equal((await request('/api/auth/login',{method:'POST',body:{email:'other.staging@matter.com',password:'Replacement_fixture_7c36'}})).status,200);
    });
    await t.test('fixture reseeding preserves passwords, completed work and original bytes',async()=>{
      await seedFixtures(pool,credentials);
      assert.equal((await request('/api/auth/login',{method:'POST',body:{email:'other.staging@matter.com',password:'Replacement_fixture_7c36'}})).status,200);
      assert.equal((await request('/api/deliveries/'+ids.food)).value.data.delivery.status,'delivered');
      assert.deepEqual((await pool.query('SELECT bytes FROM driver_staging_photos')).rows[0].bytes,jpeg);
    });
    await t.test('daily synthetic stops are repeatable and preserve completed photo evidence',async()=>{
      const now=new Date('2026-12-03T06:00:00.000Z');
      const first=await prepareDailyFixtures(pool,now),again=await prepareDailyFixtures(pool,new Date('2026-12-03T07:00:00.000Z'));
      assert.equal(first.day,'2026-12-03');assert.equal(first.deliveries.length,3);
      assert.ok(first.deliveries.every(d=>d.created));assert.ok(again.deliveries.every(d=>!d.created));
      assert.deepEqual(again.deliveries.map(d=>d.id),first.deliveries.map(d=>d.id));
      const id=first.deliveries[0].id,url=await freshPhoto();
      const completed=await request('/api/deliveries/'+id+'/complete',{method:'POST',body:{photoUrl:url,proof:{qrSkipped:true,photoCapturedAt:shutter,timestamp:new Date().toISOString()}}});
      assert.equal(completed.status,200,JSON.stringify(completed));
      const before=(await inspectDailyFixtures(pool,now)).deliveries.find(d=>d.id===id);
      assert.equal(before.status,'delivered');assert.ok(before.photo.byteSize>0);assert.equal(before.photo.sha256,before.photo.storedSha256);
      assert.equal(before.photo.deliveryId,id);assert.equal(before.actionReceipts,1);assert.equal(before.terminalTimelineEntries,1);
      await prepareDailyFixtures(pool,now);
      assert.deepEqual((await inspectDailyFixtures(pool,now)).deliveries.find(d=>d.id===id),before);
      const next=await prepareDailyFixtures(pool,new Date('2026-12-04T06:00:00.000Z'));
      assert.ok(next.deliveries.every(d=>!first.deliveries.some(old=>old.id===d.id)));
      assert.deepEqual((await request('/api/deliveries/'+ids.food)).value.data.delivery.proof,originalProof);
      await pool.query('UPDATE driver_staging_users SET active=false WHERE id=$1',[ids.driver]);
      try {await assert.rejects(()=>prepareDailyFixtures(pool,now),/synthetic driver/);}
      finally{await pool.query('UPDATE driver_staging_users SET active=true WHERE id=$1',[ids.driver]);}
    });
    await t.test('a new synthetic campaign creates fresh stops without resetting previous evidence',async()=>{
      const before=(await pool.query('SELECT document FROM driver_staging_deliveries WHERE id=$1',[ids.food])).rows[0].document;
      const now=new Date(),campaign='reliability-r1';
      const first=await prepareDailyFixtures(pool,now,campaign),again=await prepareDailyFixtures(pool,now,campaign);
      assert.equal(first.deliveries.length,3);assert.ok(first.deliveries.every(d=>d.created));
      assert.ok(again.deliveries.every(d=>!d.created));
      assert.equal((await inspectDailyFixtures(pool,now,campaign)).deliveries.length,3);
      assert.ok(first.deliveries.every(d=>d.name.includes(campaign)));
      assert.deepEqual((await pool.query('SELECT document FROM driver_staging_deliveries WHERE id=$1',[ids.food])).rows[0].document,before);
    });
    await t.test('runtime cannot create schema objects and migration checksums fail closed',async()=>{
      await assert.rejects(()=>pool.query('CREATE TABLE public.forbidden_fixture(id int)'));
      const checksum=(await admin.query('SELECT checksum FROM driver_staging_schema')).rows[0].checksum;
      try {
        await admin.query("UPDATE driver_staging_schema SET checksum='changed'");
        await assert.rejects(()=>verifySchema(pool),/schema/);await assert.rejects(()=>migrate(admin),/checksum/);
      }finally{await admin.query('UPDATE driver_staging_schema SET checksum=$1',[checksum]);}
    });
  } finally {
    if(server) await new Promise(resolve=>server.close(resolve));await pool?.end();await admin.end();
  }
});
