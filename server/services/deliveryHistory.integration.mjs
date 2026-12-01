import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import axios from 'axios';
import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import Delivery from '../models/Delivery.js';
import DeliveryChange from '../models/DeliveryChange.js';
import User from '../models/User.js';
import deliveries from '../routes/deliveries.js';

const id = () => new mongoose.Types.ObjectId();
const instant = new Date('2026-10-18T20:05:00.000Z');

test('authenticated read-only delivery history on isolated Mongo', {timeout:45000}, async t => {
  const uri = process.env.REPORTING_TEST_MONGO_URI;
  assert.equal(uri, 'mongodb://127.0.0.1:27017/driver_reports_ci?directConnection=true',
    'Run the fixture on the dedicated loopback replica set.');
  const name = 'delivery_history_reader_' + randomUUID().replaceAll('-', '');
  await mongoose.connect(uri, {dbName:name,autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:5000});
  const db = mongoose.connection.db;
  let ownsFixture = false;
  t.after(async () => {
    try {
      if (ownsFixture) {
        assert.equal(db.databaseName, name);
        await db.dropDatabase();
      }
    } finally { await mongoose.disconnect(); }
  });
  const hello = await db.admin().command({hello:1});
  assert.ok(hello.setName && hello.isWritablePrimary, 'A writable disposable replica is required for fixture setup');
  assert.deepEqual(await db.listCollections().toArray(), []);
  ownsFixture = true;
  const secret = randomUUID();
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });
  const user = (role, permissions) => ({_id:id(),role,isActive:true,profile:{firstName:'Fixture'},
    ...(permissions && {permissionsConfigured:true,permissions})});
  const admin = user('admin');
  const driver = user('driver', {deliveries:true,delivery_changes:true});
  const otherDriver = user('driver');
  const denied = user('admin', {deliveries:false,delivery_changes:true});
  const noAudit = user('admin', {deliveries:true,delivery_changes:false});
  const viewer = user('viewer');
  const grantedViewer = user('viewer', {deliveries:true,delivery_changes:true});
  const dispatcher = user('dispatcher');
  await User.collection.insertMany([admin,driver,otherDriver,denied,noAudit,viewer,grantedViewer,dispatcher]);

  const repeated = id();
  const current = {
    _id:id(), customerId:'fixture-customer', customerName:'Anonymous', scheduledTime:instant, driver:driver._id,
    status:'delivered', deliveredTime:instant, updatedAt:instant, notes:'Retain order notes',
    proof:{images:['https://example.invalid/original.jpg'], photoCapturedAt:new Date(+instant-120000),
      receivedAt:new Date(+instant+600000), photoSource:'camera', location:{lat:25.1,lng:55.2}},
    trackerVisit:{status:'awaiting_events',arrivedAt:new Date(+instant-180000)},
    fleetProofReceipt:{actorId:driver._id.toString()}, trackerVisitGpsBaseline:{evidence:{fixture:true}},
    timeline:[{_id:repeated,status:'assigned',timestamp:instant,notes:'Repeated entry'},
      {_id:repeated,status:'assigned',timestamp:instant,notes:'Repeated entry'},
      {status:'delivered',timestamp:instant}],
  };
  const other = {_id:id(),customerId:current.customerId,driver:driver._id,timeline:[]};
  const missing = {_id:id(),customerId:'fixture-missing'};
  await Delivery.collection.insertMany([current,other,missing]);
  const change = fields => ({_id:id(),customerId:current.customerId,status:'applied',appliedAt:instant,...fields});
  const firstReceipt = change({appliedToDelivery:current._id,uploadedBy:admin._id,
    changes:{notes:{oldValue:'A',newValue:'B'}, driver:{oldValue:driver._id,newValue:{_id:driver._id,profile:driver.profile}},
      proof:{oldValue:'restricted',newValue:'protected'}}, reason:'Private edit receipt'});
  const secondReceipt = change({appliedOrderIds:[current._id],changes:{scheduledTime:'08:15'},reason:'Applied receipt'});
  await DeliveryChange.collection.insertMany([firstReceipt,secondReceipt,
    change({appliedToDelivery:other._id, reason:'Other delivery receipt'}),
    change({reason:'Unlinked receipt'}),
    change({status:'pending',appliedToDelivery:current._id,reason:'Pending receipt'}),
  ]);

  const app = express();
  app.use('/api/deliveries', deliveries);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const localFetch = globalThis.fetch;
  const provider = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected provider fetch'));
  const geocode = t.mock.method(axios, 'get', () => assert.fail('Unexpected reverse geocoding'));
  const request = async (row, subject, query = '') => {
    const token = subject && jwt.sign({id:String(subject._id)}, secret);
    const response = await localFetch(`http://127.0.0.1:${server.address().port}/api/deliveries/${row._id}/history${query}`,
      {headers:token ? {authorization:`Bearer ${token}`} : {}});
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('vary'), '*');
    return {status:response.status,body:await response.json()};
  };
  const read = async (row, subject, query) => {
    const response = await request(row,subject,query);
    assert.equal(response.status,200,JSON.stringify(response.body));
    return response.body.data;
  };
  const snapshot = async () => {
    const collections = (await db.listCollections().toArray()).map(row=>row.name).sort();
    return Promise.all(collections.map(async key=>[key,await db.collection(key).find().sort({_id:1}).toArray()]));
  };

  await t.test('requires staff authorization, delivery access, driver ownership and source permission', async () => {
    const before = await snapshot();
    assert.equal((await request(current,null)).status,401);
    for (const actor of [otherDriver,denied,viewer]) assert.equal((await request(current,actor)).status,403);
    for (const actor of [driver,noAudit,dispatcher,grantedViewer]) {
      const data = await read(current,actor);
      assert.deepEqual(data.coverage,{timeline:'complete'});
      assert.ok(data.events.every(event=>event.source.type==='timeline'));
      assert.ok(!JSON.stringify(data).includes('Private edit receipt'));
    }
    assert.equal((await read(current,admin)).coverage.deliveryChanges,'complete');
    assert.deepEqual(await snapshot(),before);
  });

  await t.test('pages only explicitly linked events and keeps recorded clocks and current evidence separate', async () => {
    const before = await snapshot();
    const first = await read(current,admin,'?limit=1');
    assert.equal(first.pageInfo.total,5);
    assert.equal(first.currentEvidence.proof.receivedAt,current.proof.receivedAt.toISOString());
    assert.equal(first.currentEvidence.proof.photoCapturedAt,current.proof.photoCapturedAt.toISOString());
    assert.equal(first.currentEvidence.delivery.deliveredTime,instant.toISOString());
    assert.equal(first.currentEvidence.trackerVisit.arrivedAt,current.trackerVisit.arrivedAt.toISOString());
    assert.deepEqual(first.currentEvidence.proof.images,current.proof.images);
    assert.ok(!JSON.stringify(first).includes('fleetProofReceipt') && !JSON.stringify(first).includes('trackerVisitGpsBaseline'));
    const events = [...first.events];
    let cursor = first.pageInfo.nextCursor;
    while (cursor) {
      const next = await read(current,admin,'?limit=2&cursor='+cursor);
      assert.equal(next.revision,first.revision);
      events.push(...next.events);
      cursor=next.pageInfo.nextCursor;
    }
    assert.equal(events.length,5);
    assert.equal(new Set(events.map(row=>row.id)).size,5);
    assert.equal(events.filter(row=>row.notes==='Repeated entry').length,2);
    assert.ok(events.every(row=>row.occurredAt===null && !Object.hasOwn(row,'proof') && !Object.hasOwn(row,'trackerVisit')));
    const edit = events.find(row=>row.source.id===String(firstReceipt._id));
    assert.equal(edit.kind,'delivery_edited');
    assert.deepEqual(edit.oldValues,{notes:'A'});
    assert.deepEqual(edit.newValues,{notes:'B'});
    assert.equal(edit.actor.id,String(admin._id));
    const receipt = events.find(row=>row.source.id===String(secondReceipt._id));
    assert.equal(receipt.kind,'delivery_change_applied');
    assert.equal(receipt.actor,null);
    assert.equal((await request(other,admin,'?cursor='+first.pageInfo.nextCursor)).status,400);
    assert.equal((await request(current,admin,'?cursor=invalid')).status,400);
    assert.equal((await request(current,admin,'?limit=0')).status,400);
    assert.deepEqual(await snapshot(),before);
    assert.equal(provider.mock.callCount(),0);
    assert.equal(geocode.mock.callCount(),0);
  });

  await t.test('invalidates changed pages and never returns an empty success for a failed source', async t => {
    const empty = await read(other,driver);
    assert.equal(empty.pageInfo.total,0);
    assert.deepEqual(empty.events,[]);
    const absent = await read(missing,admin);
    assert.equal(absent.pageInfo.total,null);
    assert.equal(absent.coverage.timeline,'unavailable');
    assert.equal(absent.currentEvidence.proof,null);
    const first = await read(current,admin,'?limit=1');
    await Delivery.collection.updateOne({_id:current._id},{$push:{timeline:{status:'delivered',timestamp:instant}}});
    const before = await snapshot();
    assert.equal((await request(current,admin,'?cursor='+first.pageInfo.nextCursor)).status,409);
    const failed = t.mock.method(DeliveryChange,'find',()=>{throw Error('fixture receipt unavailable');});
    const partial = await read(current,admin,'?limit=1');
    assert.equal(partial.coverage.deliveryChanges,'error');
    assert.equal(partial.pageInfo.total,null);
    assert.equal(partial.events.length,1);
    assert.ok(partial.pageInfo.nextCursor);
    failed.mock.restore();
    t.mock.method(Delivery,'findById',()=>{throw Error('fixture delivery unavailable');});
    assert.equal((await request(current,admin)).status,500);
    assert.deepEqual(await snapshot(),before);
  });
});
