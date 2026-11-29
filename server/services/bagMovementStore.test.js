import test,{beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Bag from '../models/Bag.js';
import BagReviewCase from '../models/BagReviewCase.js';
import User from '../models/User.js';
import Delivery from '../models/Delivery.js';
import {moveBag} from './bagMovementStore.js';
import {recordDeliveryBagMovements} from './deliveryBagMovements.js';

const staff={_id:new mongoose.Types.ObjectId('111111111111111111111111'),role:'store_keeper'};
const driver={_id:new mongoose.Types.ObjectId('222222222222222222222222'),role:'driver'};
const deliveryId=new mongoose.Types.ObjectId('333333333333333333333333');
const saved={caseFind:BagReviewCase.findOne,caseUpsert:BagReviewCase.findOneAndUpdate,find:Bag.collection.findOne,insert:Bag.collection.insertOne,commit:Bag.collection.findOneAndUpdate,user:User.findById,delivery:Delivery.findById,update:Delivery.updateOne};
let inventory,receipts,writes,failCommitFor,cases;
beforeEach(()=>{
  cases=new Map();
  BagReviewCase.findOne=({subjectKey})=>({lean:async()=>cases.get(subjectKey)});
  BagReviewCase.findOneAndUpdate=({subjectKey},update)=>({lean:async()=>{
    if(!cases.has(subjectKey))cases.set(subjectKey,update.$setOnInsert);
    return cases.get(subjectKey);
  }});
  inventory=new Map();receipts=[];writes=[];failCommitFor=null;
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
afterEach(()=>{BagReviewCase.findOne=saved.caseFind;BagReviewCase.findOneAndUpdate=saved.caseUpsert;Bag.collection.findOne=saved.find;Bag.collection.insertOne=saved.insert;Bag.collection.findOneAndUpdate=saved.commit;User.findById=saved.user;Delivery.findById=saved.delivery;Delivery.updateOne=saved.update;});
const add=(code,extra={})=>inventory.set(code,{_id:code,bagId:code,lifecycleState:'outbound',location:'driver',status:'assigned',condition:'good',quantity:1,custodyVersion:4,assignedTo:{driver:driver._id},history:[],...extra});

const qr = (...codes)=>codes.map(bagId=>({orderId:String(deliveryId),bagId,method:'qr',scannedAt:new Date().toISOString()}));
const stop = () => ({_id:deliveryId,type:'Delivery',customerId:'C1',driver:driver._id});
test('delivery schema preserves the original printed label beside registered stock IDs',()=>{
  const document=new Delivery({proof:{bagId:'BAG-00523',bagIds:['BAG-00523'],bagScanCodes:['BAG-000523']}});
  assert.deepEqual(document.toObject().proof.bagScanCodes,['BAG-000523']);
});
test('raw storage persists state, version and event together and retains BSON driver IDs',async()=>{
  add('BAG-0001',{lifecycleState:'ready',location:'warehouse',assignedTo:{}});
  await moveBag('BAG-0001',{action:'pack',eventId:'pack',driverId:String(driver._id),expectedVersion:4,note:'Physical packed bag'},staff);
  const b=inventory.get('BAG-0001');assert.ok(b.pendingHandover.driver instanceof mongoose.Types.ObjectId);assert.equal(b.custodyVersion,5);assert.equal(b.history.length,1);
  assert.equal(writes[0].$set.lifecycleState,'packed');assert.equal(writes[0].$push.history.eventId,'pack');
});
test('all outgoing bags and incoming bags are processed with distinct stable movement IDs',async()=>{
  add('BAG-0001');add('BAG-0002');add('BAG-0003',{lifecycleState:'with_customer',location:'customer',assignedTo:{customer:{customerId:'C1'}}});
  const delivery={_id:deliveryId,customerId:'C1',driver:driver._id,proof:{}};
  const payload={status:'delivered',bagIds:['BAG-0001','BAG-0002'],proof:{returnedBags:['BAG-0003'],bagAcquisitions:qr('BAG-0001','BAG-0002','BAG-0003')}};
  await recordDeliveryBagMovements(delivery,payload,driver);
  assert.equal(inventory.get('BAG-0001').location,'customer');assert.equal(inventory.get('BAG-0002').location,'customer');assert.equal(inventory.get('BAG-0003').location,'driver');
  await recordDeliveryBagMovements(delivery,payload,driver);assert.equal(writes.length,3);
  assert.deepEqual(delivery.proof.bagIds,['BAG-0001','BAG-0002']);
});
test('partial batch failure remains retryable without replaying successful movements',async()=>{
  add('BAG-0001');add('BAG-0002');failCommitFor='BAG-0002';
  const delivery={_id:deliveryId,customerId:'C1',driver:driver._id,proof:{}};
  const payload={status:'delivered',bagIds:['BAG-0001','BAG-0002'],proof:{bagAcquisitions:qr('BAG-0001','BAG-0002')}};
  await assert.rejects(()=>recordDeliveryBagMovements(delivery,payload,driver),/Storage unavailable/);
  assert.equal(inventory.get('BAG-0001').history.length,1);assert.equal(inventory.get('BAG-0002').history.length,0);
  failCommitFor=null;
  await recordDeliveryBagMovements(delivery,payload,driver);assert.equal(inventory.get('BAG-0001').history.length,1);assert.equal(inventory.get('BAG-0002').history.length,1);
});
test('collection tasks never deliver collected bags back to the customer',async()=>{
  add('BAG-0001',{lifecycleState:'with_customer',location:'customer',assignedTo:{customer:{customerId:'C1'}}});
  const delivery={_id:deliveryId,type:'Task',taskType:'Bag Collection',customerId:'C1',driver:driver._id};
  await recordDeliveryBagMovements(delivery,{status:'completed',bagIds:['BAG-0001'],proof:{type:'bag_collection',scannedBags:['BAG-0001'],bagAcquisitions:qr('BAG-0001')}},driver);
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

test('customer conflict creates one immutable review across retries and preserves the original holder',async()=>{
  add('BAG-00001',{lifecycleState:'with_customer',location:'customer',currentDelivery:'old-stop',assignedTo:{customer:{customerId:'OLD'}}});
  const delivery=stop();
  const payload={status:'delivered',proof:{bagId:'BAG_00001',bagAcquisitions:qr('BAG_00001')}};
  const first=await recordDeliveryBagMovements(delivery,payload,driver);
  assert.equal(first.length,1);
  assert.equal(first[0].bagId,'BAG-00001');
  const record=cases.get(first[0].subjectKey);
  assert.equal(record.attempt.priorCustody.customerId,'OLD');
  assert.equal(record.attempt.acquisition,'qr');
  assert.equal(String(record.attempt.actor),String(driver._id));
  assert.equal(String(record.attempt.deliveryId),String(deliveryId));
  assert.equal(JSON.stringify(first).includes('OLD'),false);
  assert.equal(inventory.get('BAG-00001').assignedTo.customer.customerId,'OLD');
  assert.equal(inventory.get('BAG-00001').history.length,0);
  assert.equal(delivery.bagAssignment?.bagId,undefined);
  assert.deepEqual(delivery.proof.bagIds,[]);
  record.status='in_review';
  assert.deepEqual(await recordDeliveryBagMovements(delivery,payload,driver),first);
  assert.equal(cases.size,1);assert.equal(record.history.length,1);assert.equal(record.status,'in_review');
});

test('unknown tag cannot consume a shorter label; a valid bag at that stop still moves',async()=>{
  add('BAG-0077');
  const delivery=stop();
  const payload={status:'delivered',proof:{bagIds:['BAG_00077','BAG_0077'],bagAcquisitions:qr('BAG_00077','BAG_0077')}};
  const rejects=await recordDeliveryBagMovements(delivery,payload,driver);
  assert.equal(rejects.length,1);assert.equal(rejects[0].bagId,'BAG-00077');
  assert.equal(inventory.size,1);assert.deepEqual(delivery.proof.bagIds,['BAG-0077']);
  assert.equal(inventory.get('BAG-0077').history[0].acquisition,'qr');
  assert.equal(inventory.get('BAG-0077').history[0].physicalScan,true);
  add('BAG-00077');
  await recordDeliveryBagMovements(delivery,payload,driver);
  assert.equal(inventory.get('BAG-00077').history.length,0);
  assert.equal(inventory.get('BAG-0077').history.length,1);
});

test('placeholder, manual and legacy label-only submissions enter review without stock changes',async()=>{
  for (const bagId of ['BAG-0','BAG-0000','BAG-A0000','BAG-1234','BAG-1235']) add(bagId);
  const delivery=stop();
  const bagIds=[...inventory.keys()];
  const rejects=await recordDeliveryBagMovements(delivery,{status:'delivered',proof:{bagIds,
    bagAcquisitions:[...qr('BAG-0','BAG-0000','BAG-A0000'),{orderId:String(deliveryId),bagId:'BAG-1234',method:'manual'}]}},driver);
  assert.equal(rejects.length,bagIds.length);assert.equal(writes.length,0);
  assert.equal(cases.get(rejects.find(r=>r.bagId==='BAG-1234').subjectKey).attempt.acquisition,'manual');
  assert.equal(cases.get(rejects.find(r=>r.bagId==='BAG-1235').subjectKey).attempt.acquisition,'unknown');
});

test('the same label reported for delivery and collection cannot change either custody',async()=>{
  add('BAG-00523');
  const rejects=await recordDeliveryBagMovements(stop(),{status:'delivered',proof:{bagId:'BAG_00523',returnedBags:['BAG-00523']}},driver);
  assert.ok(rejects.length);assert.ok(cases.size);assert.equal(writes.length,0);
});

test('another driver or spoofed customer cannot create stock or review cases',async()=>{
  await assert.rejects(()=>moveBag('BAG-00077',{action:'deliver',customerId:'SPOOFED',deliveryId:String(deliveryId),eventId:'spoofed'},driver),/Customer does not match/);
  Delivery.findById=()=>({select:async()=>({_id:deliveryId,driver:'other-driver',customerId:'C1'})});
  await assert.rejects(()=>recordDeliveryBagMovements(stop(),{status:'delivered',proof:{bagId:'BAG-00077'}},driver),/not assigned/);
  assert.equal(cases.size,0);assert.equal(writes.length,0);
});

test('a failure writing the exception is retryable and never reported as a successful review',async()=>{
  BagReviewCase.findOneAndUpdate=()=>({lean:async()=>{throw new Error('Review storage unavailable');}});
  await assert.rejects(()=>recordDeliveryBagMovements(stop(),{status:'delivered',proof:{bagId:'BAG-0099'}},driver),/Review storage unavailable/);
  assert.equal(writes.length,0);assert.equal(cases.size,0);
});

test('driver handover conflict is recorded once; role-denied attempts create no case',async()=>{
  const other=new mongoose.Types.ObjectId();
  add('BAG-0300',{lifecycleState:'packed',location:'warehouse',assignedTo:{},pendingHandover:{driver:other,preparedBy:staff._id}});
  const cmd={action:'accept',eventId:'accept-camera-attempt'};
  await assert.rejects(()=>moveBag('BAG-0300',cmd,staff),{statusCode:403});
  assert.equal(cases.size,0);
  for(let retry=0;retry<2;retry++)await assert.rejects(()=>moveBag('BAG-0300',cmd,driver),error=>{
    assert.equal(error.statusCode,409);
    assert.ok(error.bagException.subjectKey);
    assert.equal(JSON.stringify(error.bagException).includes(String(other)),false);
    return true;
  });
  assert.equal(cases.size,1);assert.equal(writes.length,0);
  assert.equal(String([...cases.values()][0].attempt.priorCustody.pendingDriverId),String(other));
  assert.equal(String(inventory.get('BAG-0300').pendingHandover.driver),String(other));
});

test('missing customer on an authorized stop records review without changing custody',async()=>{
  add('BAG-0390');
  const noCustomer={...stop(),customerId:undefined};
  Delivery.findById=()=>({select:async()=>noCustomer});
  const rejected=await recordDeliveryBagMovements(noCustomer,{status:'completed',proof:{bagId:'BAG-0390',bagAcquisitions:qr('BAG-0390')}},driver);
  assert.equal(rejected.length,1);assert.match(rejected[0].reason,/recorded customer/);
  assert.equal(writes.length,0);
});

test('a fresh camera receipt can settle a collection after review while exact failed attempts stay reviewable',async()=>{
  const bagId='BAG-0271';
  const order={...stop(),type:'Collection'};
  const submitted = (method,scannedAt)=>({status:'collected',proof:{scannedBags:[bagId],
    bagAcquisitions:[{orderId:String(deliveryId),bagId,method,scannedAt}]}});
  const manual=submitted('manual');
  const oldScan=submitted('qr','2025-01-01T01:00:00Z');
  const [oldCase]=await recordDeliveryBagMovements(order,oldScan,driver);
  assert.match(oldCase.reason,/not registered/);
  add(bagId,{lifecycleState:'with_customer',location:'customer',assignedTo:{customer:{customerId:'C1'}}});
  const [manualCase]=await recordDeliveryBagMovements(order,manual,driver);
  assert.match(manualCase.reason,/camera/i);
  assert.notEqual(manualCase.subjectKey,oldCase.subjectKey);
  // A differently formatted timestamp for the same instant is the same submission.
  assert.deepEqual(await recordDeliveryBagMovements(order,submitted('qr','2025-01-01T05:00:00+04:00'),driver),[oldCase]);
  assert.equal(writes.length,0);
  const newScan=submitted('qr',new Date().toISOString());
  assert.deepEqual(await recordDeliveryBagMovements(order,newScan,driver),[]);
  assert.deepEqual(await recordDeliveryBagMovements(order,newScan,driver),[]);
  assert.deepEqual(await recordDeliveryBagMovements(order,manual,driver),[manualCase]);
  assert.equal(inventory.get(bagId).lifecycleState,'collected');
  assert.equal(inventory.get(bagId).history.length,1);assert.equal(cases.size,2);
});

test('standalone explicit attempt ID remains stable even if a replay changes capture metadata',async()=>{
  const bagId='BAG-0272';
  add(bagId,{lifecycleState:'with_customer',location:'customer',assignedTo:{customer:{customerId:'C1'}}});
  const cmd={action:'collect',eventId:'standalone-collection-id',deliveryId,acquisition:'manual'};
  await assert.rejects(()=>moveBag(bagId,cmd,driver),/camera/i);
  await assert.rejects(()=>moveBag(bagId,{...cmd,acquisition:'qr',scannedAt:new Date()},driver),/camera/i);
  assert.equal(writes.length,0);assert.equal(cases.size,1);
});

test('a camera handover supersedes a manual delivery receipt but leaves the original review intact',async()=>{
  const bagId='BAG-0990',order=stop();
  const previousPhotoTime = new Date(Date.now() - 3600000).toISOString();
  add(bagId,{verifiedAt:new Date(Date.now() - 1000)});
  const submit=(method,scannedAt)=>({status:'delivered',proof:{timestamp:previousPhotoTime,verified:method==='qr',
    type:method==='qr'?'qr_and_photo':'bag_reported',deliveryMethod:method==='qr'?'qr_verified':'bag_reported',bagIds:[bagId],bagAcquisitions:[{bagId,orderId:String(order._id),method,scannedAt}]}});
  const [manualCase]=await recordDeliveryBagMovements(order,submit('manual'),driver);
  const manualProof=order.proof;
  assert.equal(manualProof.bagAcquisitions[0].method,'manual');
  const scannedAt=new Date().toISOString();
  const captured=submit('qr',scannedAt);
  assert.deepEqual(await recordDeliveryBagMovements(order,captured,driver,manualProof),[]);
  const receipt=order.proof.bagAcquisitions[0];
  assert.equal(receipt.method,'qr');
  assert.equal(new Date(receipt.scannedAt).toISOString(),scannedAt);
  // A later resubmission must use the immutable event's original camera time.
  assert.deepEqual(await recordDeliveryBagMovements(order,submit('qr','2020-01-01T00:00:00Z'),driver,order.proof),[]);
  assert.equal(new Date(order.proof.bagAcquisitions[0].scannedAt).toISOString(),scannedAt);
  assert.deepEqual(await recordDeliveryBagMovements(order,submit('manual'),driver,order.proof),[manualCase]);
  assert.equal(order.proof.verified,true);
  assert.equal(order.proof.deliveryMethod,'qr_verified');
  assert.equal(order.proof.type,'qr_and_photo');
  assert.deepEqual(order.proof.bagAcquisitions,[receipt]);
  assert.equal(cases.get(manualCase.subjectKey).attempt.acquisition,'manual');
  assert.equal(inventory.get(bagId).history.length,1);
});
