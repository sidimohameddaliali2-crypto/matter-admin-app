import test,{beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Bag from '../models/Bag.js';
import User from '../models/User.js';
import Delivery from '../models/Delivery.js';
import BagReviewCase from '../models/BagReviewCase.js';
import {moveBag} from './bagMovementStore.js';
import {recordDeliveryBagMovements,legacyBagReturn} from './deliveryBagMovements.js';
import legacyBagMovements from '../middleware/legacyBagMovements.js';

const staff={_id:new mongoose.Types.ObjectId('111111111111111111111111'),role:'store_keeper'};
const driver={_id:new mongoose.Types.ObjectId('222222222222222222222222'),role:'driver'};
const deliveryId=new mongoose.Types.ObjectId('333333333333333333333333');
const saved={find:Bag.collection.findOne,insert:Bag.collection.insertOne,commit:Bag.collection.findOneAndUpdate,user:User.findById,delivery:Delivery.findById,update:Delivery.updateOne,reviewFind:BagReviewCase.findOne,reviewSave:BagReviewCase.findOneAndUpdate};
let inventory,receipts,writes,failCommitFor,reviews;
beforeEach(()=>{
  inventory=new Map();receipts=[];writes=[];failCommitFor=null;reviews=new Map();
  BagReviewCase.findOne=({subjectKey})=>({session(){return this;},lean:async()=>[...reviews.values()].find(review=>review.subjectKey===subjectKey)||null});
  BagReviewCase.findOneAndUpdate=(filter,update)=>({lean:async()=>{
    const key=String(filter._id);
    if(!reviews.has(key))reviews.set(key,{_id:filter._id,...update.$setOnInsert});
    return reviews.get(key);
  }});
  Bag.collection.insertOne=async document=>{if(inventory.has(document.bagId))throw Object.assign(new Error('Duplicate tag'),{code:11000});inventory.set(document.bagId,document);writes.push({insert:document});return {insertedId:document._id};};
  Bag.collection.findOne=async({bagId})=>{const b=inventory.get(bagId);return b?{...b,history:[...b.history]}:null;};
  Bag.collection.findOneAndUpdate=async(filter,update)=>{
    const b=[...inventory.values()].find(b=>String(b._id)===String(filter._id));
    if(b?.bagId===failCommitFor)throw new Error('Storage unavailable');
    const versionMatches=typeof filter.custodyVersion==='object'?b.custodyVersion===undefined:b.custodyVersion===filter.custodyVersion;
    if(!b||!versionMatches||b.history.some(h=>h.eventId===filter['history.eventId'].$ne))return {value:null};
    const next={...b,...update.$set,history:[...b.history,update.$push.history]};
    for(const key of Object.keys(update.$unset||{}))delete next[key];inventory.set(next.bagId,next);writes.push(update);return {value:next};
  };
  User.findById=()=>({select:async()=>({role:'driver',isActive:true})});
  Delivery.findById=()=>({select:async()=>({_id:deliveryId,driver:driver._id,customerId:'C1',customerName:'Customer'})});
  Delivery.updateOne=async(filter,update)=>{receipts.push({filter,update});return {modifiedCount:1};};
});
afterEach(()=>{Bag.collection.findOne=saved.find;Bag.collection.insertOne=saved.insert;Bag.collection.findOneAndUpdate=saved.commit;User.findById=saved.user;Delivery.findById=saved.delivery;Delivery.updateOne=saved.update;BagReviewCase.findOne=saved.reviewFind;BagReviewCase.findOneAndUpdate=saved.reviewSave;});
const add=(code,extra={})=>inventory.set(code,{_id:code,bagId:code,lifecycleState:'outbound',location:'driver',status:'assigned',condition:'good',quantity:1,custodyVersion:4,assignedTo:{driver:driver._id},history:[],...extra});

test('delivery schema preserves the original printed label beside registered stock IDs',()=>{
  const document=new Delivery({proof:{bagId:'BAG-00523',bagIds:['BAG-00523'],bagScanCodes:['BAG-000523']}});
  assert.deepEqual(document.toObject().proof.bagScanCodes,['BAG-000523']);
});
test('raw storage persists state, version and event together and retains BSON driver IDs',async()=>{
  add('BAG-0001',{lifecycleState:'ready',location:'warehouse'});
  await moveBag('BAG-0001',{action:'pack',eventId:'pack',driverId:String(driver._id),expectedVersion:4,note:'Physical packed bag'},staff);
  const b=inventory.get('BAG-0001');assert.ok(b.pendingHandover.driver instanceof mongoose.Types.ObjectId);assert.equal(b.custodyVersion,5);assert.equal(b.history.length,1);
  assert.equal(writes[0].$set.lifecycleState,'packed');assert.equal(writes[0].$push.history.eventId,'pack');
});
test('all outgoing bags and incoming bags are processed with distinct stable movement IDs',async()=>{
  add('BAG-0001');add('BAG-0002');add('BAG-0003',{lifecycleState:'with_customer',location:'customer',assignedTo:{customer:{customerId:'C1'}}});
  const delivery={_id:deliveryId,customerId:'C1',driver:driver._id,proof:{}};
  const payload={status:'delivered',bagIds:['BAG-0001','BAG-0002'],proof:{returnedBags:['BAG-0003']}};
  await recordDeliveryBagMovements(delivery,payload,driver);
  assert.equal(inventory.get('BAG-0001').location,'customer');assert.equal(inventory.get('BAG-0002').location,'customer');assert.equal(inventory.get('BAG-0003').location,'driver');
  await recordDeliveryBagMovements(delivery,payload,driver);assert.equal(writes.length,3);
  assert.deepEqual(delivery.proof.bagIds,['BAG-0001','BAG-0002']);
});
test('partial batch failure remains retryable without replaying successful movements',async()=>{
  add('BAG-0001');add('BAG-0002');failCommitFor='BAG-0002';
  const delivery={_id:deliveryId,customerId:'C1',driver:driver._id,proof:{}};
  const payload={status:'delivered',bagIds:['BAG-0001','BAG-0002'],proof:{}};
  await assert.rejects(()=>recordDeliveryBagMovements(delivery,payload,driver),/Storage unavailable/);
  assert.equal(inventory.get('BAG-0001').history.length,1);assert.equal(inventory.get('BAG-0002').history.length,0);
  failCommitFor=null;
  await recordDeliveryBagMovements(delivery,payload,driver);assert.equal(inventory.get('BAG-0001').history.length,1);assert.equal(inventory.get('BAG-0002').history.length,1);
});
test('collection tasks never deliver collected bags back to the customer',async()=>{
  add('BAG-0001',{lifecycleState:'with_customer',location:'customer',assignedTo:{customer:{customerId:'C1'}}});
  const delivery={_id:deliveryId,type:'Task',taskType:'Bag Collection',customerId:'C1',driver:driver._id};
  await recordDeliveryBagMovements(delivery,{status:'completed',bagIds:['BAG-0001'],proof:{type:'bag_collection',scannedBags:['BAG-0001']}},driver);
  assert.equal(inventory.get('BAG-0001').lifecycleState,'collected');assert.deepEqual(delivery.proof.bagIds,[]);
});
test('warehouse receipts update only the original linked delivery, with a stable receipt filter',async()=>{
  add('BAG-0001',{lifecycleState:'collected',currentDelivery:deliveryId,assignedTo:{driver:driver._id,customer:{customerId:'C1'}}});
  const cmd={action:'receive',eventId:'warehouse-receipt',note:'Received physical bag',expectedVersion:4};
  await moveBag('BAG-0001',cmd,staff);await moveBag('BAG-0001',cmd,staff);
  assert.equal(inventory.get('BAG-0001').history.length,1);assert.ok(receipts.every(r=>String(r.filter._id)===String(deliveryId)));
  assert.equal(receipts[0].filter['bagReturnReceipts.eventId'].$ne,'warehouse-receipt');assert.equal(inventory.get('BAG-0001').status,'maintenance');
});
test('unknown scan does not cause an insert or a fabricated receipt',async()=>{
  await assert.rejects(()=>moveBag('BAG-9999',{action:'collect',eventId:'unknown',note:'Scanned'},driver),/not registered/);assert.equal(writes.length,0);assert.equal(receipts.length,0);
});

test('Android underscore proof finds existing stock and records reassignment once',async()=>{
  add('BAG-00001',{lifecycleState:'with_customer',location:'customer',currentDelivery:'old-stop',assignedTo:{customer:{customerId:'OLD'}}});
  const delivery={_id:deliveryId,customerId:'C1',driver:driver._id,proof:{}};
  const payload={status:'delivered',proof:{bagId:'BAG_00001',qrSkipped:false}};
  await recordDeliveryBagMovements(delivery,payload,driver);
  await recordDeliveryBagMovements(delivery,payload,driver);
  const b=inventory.get('BAG-00001');
  assert.equal(b.assignedTo.customer.customerId,'C1');
  assert.equal(b.history.length,1);
  assert.equal(b.history[0].reassignment.fromCustomer.customerId,'OLD');
  assert.deepEqual(delivery.proof.bagIds,['BAG-00001']);
});
test('a skipped QR cannot silently reassign an old bag association',async()=>{
  add('BAG-00001',{lifecycleState:'with_customer',location:'customer',assignedTo:{customer:{customerId:'OLD'}}});
  const delivery={_id:deliveryId,customerId:'C1',driver:driver._id};
  const exceptions=await recordDeliveryBagMovements(delivery,{status:'delivered',proof:{bagId:'BAG_00001',qrSkipped:true}},driver);
  assert.equal(exceptions.length,1);assert.equal(exceptions[0].status,'needs_review');
  assert.deepEqual(delivery.proof.bagIds,[]);assert.equal(reviews.size,1);
  assert.equal(writes.length,0);
});

test('BAG-00523 completes against existing stock and keeps scan and customer history',async()=>{
  add('BAG-00523',{lifecycleState:undefined,location:'warehouse',assignedTo:{customer:{customerId:'PREVIOUS',customerName:'Previous customer'}}});
  const delivery={_id:deliveryId,customerId:'C1',driver:driver._id};
  await recordDeliveryBagMovements(delivery,{status:'delivered',proof:{bagId:'BAG_00523',qrSkipped:false}},driver);
  assert.equal(delivery.bagAssignment.bagId,'BAG-00523');
  assert.equal(delivery.proof.bagId,'BAG-00523');
  assert.deepEqual(delivery.proof.bagIds,['BAG-00523']);
  assert.deepEqual(delivery.proof.bagScanCodes,['BAG-00523']);
  const history=inventory.get('BAG-00523').history;
  assert.equal(history[0].scanCode,'BAG-00523');
  assert.equal(history[0].reassignment.fromCustomer.customerId,'PREVIOUS');
  await recordDeliveryBagMovements(delivery,{status:'delivered',proof:{bagId:'BAG-00523'}},driver);
  assert.equal(inventory.get('BAG-00523').history.length,1);
  assert.equal(inventory.size,1);
});
test('scan separator aliases cannot deliver and collect the same bag in one stop',async()=>{
  add('BAG-00523');
  const exceptions=await recordDeliveryBagMovements({_id:deliveryId,customerId:'C1',driver:driver._id},{status:'delivered',proof:{bagId:'BAG_00523',returnedBags:['BAG-00523']}},driver);
  assert.equal(exceptions.length,2);assert.ok(exceptions.every(row=>/same stop/.test(row.reason)));assert.equal(reviews.size,2);
  assert.equal(writes.length,0);
});
test('reported BAG-00077 completes a delivery by creating exact scanned stock once',async()=>{
  const delivery={_id:deliveryId,customerId:'C1',driver:driver._id};const payload={status:'delivered',proof:{bagId:'BAG_00077',qrSkipped:false}};
  await recordDeliveryBagMovements(delivery,payload,driver);await recordDeliveryBagMovements(delivery,payload,driver);
  const b=inventory.get('BAG-00077');assert.equal(inventory.size,1);assert.equal(b.status,'in_use');assert.equal(b.lifecycleState,'with_customer');assert.equal(b.location,'customer');assert.equal(b.assignedTo.customer.customerId,'C1');assert.ok(b.assignedTo.driver instanceof mongoose.Types.ObjectId);assert.equal(b.custodyVersion,1);assert.equal(b.history.length,1);assert.equal(b.history[0].registeredFromScan,true);assert.equal(b.history[0].before.state,'unregistered');assert.deepEqual(delivery.proof.bagIds,['BAG-00077']);assert.equal(receipts.length,0);
});
test('reported collected bag moves directly into use for the delivery customer',async()=>{
  add('BAG-A0400',{lifecycleState:'collected',location:'driver',assignedTo:{driver:'previous-driver',customer:{customerId:'PREVIOUS'}},pendingHandover:{driver:'previous-driver'}});
  await recordDeliveryBagMovements({_id:deliveryId,customerId:'C1',driver:driver._id},{status:'delivered',proof:{bagId:'BAG-A0400'}},driver);
  const b=inventory.get('BAG-A0400');assert.equal(b.status,'in_use');assert.equal(b.assignedTo.customer.customerId,'C1');assert.equal(b.pendingHandover,undefined);assert.equal(b.history[0].before.state,'collected');assert.equal(b.history[0].reassignment.fromCustomer.customerId,'PREVIOUS');
});
test('unregistered stock requires a delivery scan and a delivery assigned to the acting driver',async()=>{
  const exceptions=await recordDeliveryBagMovements({_id:deliveryId,customerId:'C1',driver:driver._id},{status:'delivered',proof:{bagId:'BAG-00077',qrSkipped:true}},driver);
  assert.equal(exceptions.length,1);assert.match(exceptions[0].reason,/not registered/);assert.equal(writes.length,0);
  Delivery.findById=()=>({select:async()=>({_id:deliveryId,driver:'other-driver',customerId:'C1'})});
  await assert.rejects(()=>recordDeliveryBagMovements({_id:deliveryId,customerId:'C1',driver:driver._id},{status:'delivered',operationId:'another-action',proof:{bagId:'BAG-00077'}},driver),/not assigned/);assert.equal(writes.length,0);
});
test('server-owned customer identity and valid tag format are required before inserting scan stock',async()=>{
  await assert.rejects(()=>moveBag('BAG-00077',{action:'deliver',physicalScan:true,customerId:'SPOOFED',deliveryId:String(deliveryId),eventId:'spoofed',note:'Scan'},driver),/Customer does not match/);
  await assert.rejects(()=>moveBag('https://unrelated.example',{action:'deliver',physicalScan:true,deliveryId:String(deliveryId),eventId:'invalid-scan',note:'Scan'},driver),/valid bag tag/);assert.equal(writes.length,0);
});
test('BAG-00077 and BAG-0077 remain separate physical labels',async()=>{
  add('BAG-0077');await recordDeliveryBagMovements({_id:deliveryId,customerId:'C1',driver:driver._id},{status:'delivered',proof:{bagId:'BAG-00077'}},driver);assert.equal(inventory.size,2);assert.equal(inventory.get('BAG-0077').history.length,0);assert.equal(inventory.get('BAG-00077').history.length,1);
});

test('ambiguous stock labels create a review receipt and cannot change either stock record',async()=>{
  add('BAG-0001');add('BAG_0001');
  const delivery={_id:deliveryId,customerId:'C1',driver:driver._id};
  const payload={status:'delivered',operationId:'duplicate-label-attempt',proof:{bagId:'BAG_0001'}};
  const first=await recordDeliveryBagMovements(delivery,payload,driver);
  const retry=await recordDeliveryBagMovements(delivery,payload,driver);
  assert.equal(first.length,1);assert.match(first[0].reason,/Multiple stock records/);
  assert.deepEqual(retry,first);assert.equal(reviews.size,1);assert.equal(writes.length,0);
  assert.deepEqual(delivery.proof.bagIds,[]);
});

test('a new corrected action can move a bag while the original attempt retains its review receipt',async()=>{
  const delivery={_id:deliveryId,type:'Task',taskType:'Bag Collection',customerId:'C1',driver:driver._id};
  const payload={status:'completed',operationId:'first-collection-attempt',proof:{type:'bag_collection',scannedBags:['BAG-0001']}};
  const first=await recordDeliveryBagMovements(delivery,payload,driver);
  assert.equal(first.length,1);assert.equal(inventory.size,0);
  add('BAG-0001',{lifecycleState:'with_customer',location:'customer',assignedTo:{customer:{customerId:'C1'}}});
  assert.deepEqual(await recordDeliveryBagMovements(delivery,payload,driver),first);
  assert.equal(writes.length,0);
  const corrected={...payload,operationId:'corrected-collection-attempt'};
  assert.deepEqual(await recordDeliveryBagMovements(delivery,corrected,driver),[]);
  assert.equal(inventory.get('BAG-0001').lifecycleState,'collected');
  assert.equal(inventory.get('BAG-0001').history.length,1);assert.equal(reviews.size,1);
  assert.equal([...reviews.values()][0].attempt.operationId,payload.operationId);
  assert.deepEqual(await recordDeliveryBagMovements(delivery,payload,driver),first);
});

test('legacy bag returns preserve ambiguous label evidence without asserting custody',async()=>{
  add('BAG-0001',{lifecycleState:'with_customer'});add('BAG_0001',{lifecycleState:'with_customer'});
  const payload={eventId:'return-duplicate-label',deliveryId:String(deliveryId)};
  const first=await legacyBagReturn('BAG_0001',payload,driver);
  assert.equal(first.bag,null);assert.equal(first.bagExceptions.length,1);
  assert.match(first.bagExceptions[0].reason,/Multiple stock records/);
  assert.deepEqual(await legacyBagReturn('BAG_0001',payload,driver),first);
  assert.equal(reviews.size,1);assert.equal(writes.length,0);
});

test('standalone manual collection keeps its first recorded clock and never invents a QR scan or warehouse receipt',async()=>{
  add('BAG-0001',{lifecycleState:'with_customer',location:'customer'});
  const occurredAt=new Date(Date.now()-120000).toISOString();
  const payload={eventId:'manual-return-clock',acquisition:{method:'manual'},occurredAt,occurredAtSource:'manual_entry'};
  const first=await legacyBagReturn('BAG_0001',payload,driver);
  assert.equal(first.bag.lifecycleState,'collected');assert.equal(first.bag.returnedAt,undefined);
  const original=inventory.get('BAG-0001').history[0];
  assert.equal(original.acquisition,'manual');assert.equal(original.scannedAt,undefined);
  assert.equal(original.occurredAt.toISOString(),occurredAt);assert.equal(original.occurredAtSource,'manual_entry');
  assert.equal(original.physicalScan,false);assert.ok(+original.timestamp>+original.occurredAt);
  await legacyBagReturn('BAG-0001',{...payload,occurredAt:new Date().toISOString(),occurredAtSource:'queue_submission'},driver);
  assert.equal(inventory.get('BAG-0001').history.length,1);
  assert.deepEqual(inventory.get('BAG-0001').history[0],original);assert.equal(receipts.length,0);
});

test('legacy nested QR acquisition retains its actual scan clock; unclocked returns identify server receipt time',async()=>{
  add('BAG-0001',{lifecycleState:'with_customer',location:'customer'});
  const scannedAt=new Date(Date.now()-120000).toISOString();
  await legacyBagReturn('BAG-0001',{eventId:'nested-qr-clock',acquisition:{method:'qr',scannedAt}},driver);
  const event=inventory.get('BAG-0001').history[0];
  assert.equal(event.acquisition,'qr');assert.equal(event.scannedAt.toISOString(),scannedAt);
  assert.equal(event.occurredAt.toISOString(),scannedAt);assert.equal(event.occurredAtSource,'qr_scan');
  add('BAG-0002',{lifecycleState:'with_customer',location:'customer'});
  await legacyBagReturn('BAG-0002',{eventId:'unclocked-legacy-return'},driver);
  const unclocked=inventory.get('BAG-0002').history[0];
  assert.equal(unclocked.occurredAtSource,'server_received');assert.equal(+unclocked.occurredAt,+unclocked.timestamp);
  assert.equal(unclocked.scannedAt,undefined);assert.equal(unclocked.acquisition,undefined);
});

test('unknown standalone bag reviews persist normalized manual provenance and immutable clocks through real schema validation',async()=>{
  const occurredAt=new Date(Date.now()-120000).toISOString();
  const payload={eventId:'unknown-manual-return',acquisition:{method:'manual'},occurredAt,occurredAtSource:'manual_entry'};
  const first=await legacyBagReturn('BAG-9999',payload,driver);
  assert.equal(first.bag,null);assert.equal(first.bagExceptions.length,1);
  const original=[...reviews.values()][0];
  await new BagReviewCase(original).validate();
  assert.equal(original.attempt.acquisition,'manual');assert.equal(original.attempt.occurredAtSource,'manual_entry');
  assert.equal(original.attempt.occurredAt.toISOString(),occurredAt);assert.equal(original.attempt.scannedAt,undefined);
  assert.deepEqual(await legacyBagReturn('BAG-9999',{...payload,occurredAt:new Date().toISOString()},driver),first);
  assert.equal(reviews.size,1);assert.equal(writes.length,0);assert.equal(receipts.length,0);
  assert.deepEqual([...reviews.values()][0],original);
});

test('contradictory standalone clock provenance cannot mutate stock or create a misleading review',async()=>{
  add('BAG-0001',{lifecycleState:'with_customer',location:'customer'});
  const occurredAt=new Date(Date.now()-120000).toISOString();
  for(const evidence of [
    {acquisition:{method:'manual',scannedAt:occurredAt}},
    {acquisition:{method:'manual'},occurredAt,occurredAtSource:'qr_scan'},
    {acquisition:{method:'qr',scannedAt:occurredAt},scannedAt:new Date(Date.now()-60000).toISOString()},
    {acquisition:{method:'qr',scannedAt:'not-a-date'}},
    {acquisition:{method:'manual'},occurredAtSource:'manual_entry'},
    ...['invalid',0,false,{unexpected:'clock'}].map(occurredAt=>({acquisition:{method:'manual'},occurredAt,occurredAtSource:'manual_entry'})),
  ]) await assert.rejects(()=>legacyBagReturn('BAG-0001',{eventId:'invalid-clock',...evidence},driver),error=>error.statusCode===400);
  assert.equal(writes.length,0);assert.equal(reviews.size,0);assert.equal(inventory.get('BAG-0001').location,'customer');
});

test('database failures and unauthorized legacy returns never become successful review receipts',async()=>{
  Bag.collection.findOne=async()=>{throw new Error('Storage unavailable');};
  await assert.rejects(()=>recordDeliveryBagMovements({_id:deliveryId,customerId:'C1',driver:driver._id},
    {status:'delivered',proof:{bagId:'BAG-0001'}},driver),/Storage unavailable/);
  await assert.rejects(()=>legacyBagReturn('BAG-0001',{eventId:'database-failure'},driver),/Storage unavailable/);
  await assert.rejects(()=>legacyBagReturn('BAG-0001',{eventId:'unauthorized-action'},{_id:staff._id,role:'customer'}),/access denied/);
  assert.equal(reviews.size,0);assert.equal(writes.length,0);
});

test('legacy return middleware routes ambiguous printed labels into review',async()=>{
  add('BAG-0001');add('BAG_0001');
  const response={code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  await legacyBagMovements({method:'PATCH',path:'/BAG_0001/return',body:{eventId:'middleware-duplicate'},
    user:driver,app:{get:()=>null}},response,()=>assert.fail('Return must be handled'));
  assert.equal(response.code,200);assert.equal(response.body.bagExceptions.length,1);
  assert.match(response.body.bagExceptions[0].reason,/Multiple stock records/);
  assert.equal(reviews.size,1);assert.equal(writes.length,0);
});

test('legacy return middleware still accepts an existing database record ID',async t=>{
  add('BAG-0001',{lifecycleState:'with_customer',location:'customer'});
  t.mock.method(Bag,'findById',()=>({lean:async()=>inventory.get('BAG-0001')}));
  const response={code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  await legacyBagMovements({method:'PATCH',path:'/444444444444444444444444/return',body:{eventId:'middleware-record-id'},
    user:driver,app:{get:()=>null}},response,()=>assert.fail('Return must be handled'));
  assert.equal(response.code,200);assert.equal(response.body.data.lifecycleState,'collected');
  assert.equal(reviews.size,0);assert.equal(writes.length,1);
});
