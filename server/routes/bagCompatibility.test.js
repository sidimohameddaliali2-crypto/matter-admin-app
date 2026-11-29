import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanBagProof,previousCompletedBagProof,prepareStaffBagEdit,recordDeliveryBagMovements} from '../services/deliveryBagMovements.js';
import legacyBagMovements from '../middleware/legacyBagMovements.js';
import BagReviewCase from '../models/BagReviewCase.js';
import Bag from '../models/Bag.js';
import Delivery from '../models/Delivery.js';
import router from './bagOperations.js';

const actor = {_id:'111111111111111111111111',role:'driver'};
const order = {_id:'222222222222222222222222',driver:actor._id,customerId:'fixture',type:'Delivery'};
const staff = {_id:'333333333333333333333333',role:'admin'};
const scannedAt = '2026-01-01T04:00:00.000Z';

function mockCaseStore(t) {
  const cases = new Map();
  t.mock.method(BagReviewCase,'findOne',({subjectKey})=>({lean:async()=>cases.get(subjectKey)}));
  t.mock.method(BagReviewCase,'findOneAndUpdate',(filter,update)=>({lean:async()=>{
    const saved = cases.get(filter.subjectKey) || update.$setOnInsert;
    cases.set(filter.subjectKey,saved);
    return saved;
  }}));
  return cases;
}
function response() {
  return {code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
}

test('a skipped outgoing scan preserves a separate collection receipt, rejects ambiguous receipts and typed scan times',()=>{
  const proof = {qrSkipped:true,returnedBags:['BAG_0002','BAG-0003','BAG-0004'],
    bagAcquisitions:[
      {orderId:order._id,bagId:'BAG-0001',method:'qr',scannedAt},
      {orderId:order._id,bagId:'BAG-0002',method:'qr',scannedAt},
      {orderId:order._id,bagId:'BAG-0003',method:'qr',scannedAt},
      {orderId:order._id,bagId:'BAG-0003',method:'manual'},
      {orderId:order._id,bagId:'BAG-0004',method:'manual',scannedAt},
      {orderId:'another-order',bagId:'BAG-0005',method:'qr',scannedAt}
    ]};
  assert.deepEqual(cleanBagProof(proof,order._id).bagAcquisitions,[
    {orderId:order._id,bagId:'BAG-0002',method:'qr',scannedAt},
    {orderId:order._id,bagId:'BAG-0004',method:'manual'}
  ]);
});

test('a status-only retry retains earlier saved bag receipts without claiming new movements',async()=>{
  const prior={bagId:'BAG-0001',bagIds:['BAG-0001'],bagScanCodes:['BAG-0001'],returnedBags:['BAG-0002'],
    bagAcquisitions:[{orderId:order._id,bagId:'BAG-0001',method:'qr',scannedAt}],verified:true,deliveryMethod:'qr_verified'};
  const job={...order,status:'delivered',proof:{...prior},bagAssignment:{bagId:'BAG-0001',status:'delivered',assignedAt:scannedAt}};
  const previous = previousCompletedBagProof(job);
  job.proof={notes:'Additional proof received'};
  assert.deepEqual(await recordDeliveryBagMovements(job,{status:'delivered',proof:job.proof},actor,previous),[]);
  for (const field of Object.keys(prior)) assert.deepEqual(job.proof[field],prior[field]);
  assert.equal(job.bagAssignment.assignedAt,scannedAt);
});

test('an authorized food report containing the same label in both directions is reviewable and records no custody',async t=>{
  const cases = mockCaseStore(t);
  const job={...order};
  const proof={verified:true,type:'qr_and_photo',bagId:'BAG_0001',returnedBags:['BAG-0001'],deliveryMethod:'qr_verified'};
  const issues = await recordDeliveryBagMovements(job,{status:'delivered',proof},actor);
  assert.equal(issues.length,1);
  assert.equal(cases.size,1);
  assert.equal(job.bagAssignment,undefined);
  assert.deepEqual(job.proof.bagIds,[]);
  assert.deepEqual(job.proof.returnedBags,[]);
  assert.equal(job.proof.verified,false);
  assert.equal(job.proof.deliveryMethod,'bag_reported');
});

test('staff can complete food with reported labels while ledger fields remain server-owned',async t=>{
  const cases = mockCaseStore(t);
  const input={status:'delivered',bagAssignment:{bagId:'BAG-0001'},proof:{bagId:'BAG-0001',verified:true,images:['test.jpg']},notes:'delivered'};
  const {update,exceptions} = await prepareStaffBagEdit(input,order,staff);
  assert.deepEqual(update,{status:'delivered','proof.images':['test.jpg'],notes:'delivered'});
  assert.equal(exceptions.length,1);
  assert.equal(cases.size,1);
  await assert.rejects(prepareStaffBagEdit({$unset:{'proof.bagId':''}},order,staff),{statusCode:400});
});

test('the old reassign endpoint returns the durable exception for a typed unknown label',async t=>{
  const cases = mockCaseStore(t);
  t.mock.method(Delivery,'findById',()=>({select:async()=>order}));
  t.mock.method(Bag.collection,'findOne',async()=>null);
  const req={method:'PATCH',path:'/reassign',user:actor,body:{deliveryId:order._id,bagId:'BAG-0088',customerId:order.customerId}};
  const res=response();
  await legacyBagMovements(req,res,()=>assert.fail('unexpected fallback'));
  assert.equal(res.code,409);
  assert.equal(res.body.bagExceptions.length,1);
  assert.equal([...cases.values()][0].attempt.acquisition,'unknown');
});

test('existing movement exceptions can be worked without an inventory record and preserve reviewer CAS',async t=>{
  const subjectKey='movement:'+ 'a'.repeat(64);
  t.mock.method(Bag,'exists',()=>assert.fail('Review must not require a bag record'));
  let attempted;
  t.mock.method(BagReviewCase,'findOneAndUpdate',async(filter,update)=>{attempted={filter,update};return null;});
  const req={user:staff,body:{subjectKey,status:'in_review',note:'Checking the physical tag',version:2}};
  const res=response();
  await router.stack.find(layer=>layer.route?.path==='/reviews').route.stack.at(-1).handle(req,res);
  assert.equal(res.code,409);
  assert.deepEqual(attempted.filter,{subjectKey,version:2});
  assert.equal(attempted.update.$set.status,'in_review');
});
