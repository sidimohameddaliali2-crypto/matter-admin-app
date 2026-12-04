import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import router from './bagOperations.js';
import Bag from '../models/Bag.js';
import BagReviewCase from '../models/BagReviewCase.js';
import User from '../models/User.js';
import { buildBagWorkspace } from '../services/bagOperationsService.js';

const staffId='507f1f77bcf86cd799439011',bagId='507f1f77bcf86cd799439012',deliveryId='507f1f77bcf86cd799439013';
const subjectKey=`movement:${'a'.repeat(64)}`;
const actor={_id:staffId,role:'admin',permissionsConfigured:true,permissions:{bags:true}};
const attempt={action:'collect',eventId:'original-event',delivery:deliveryId,actor:staffId,customerId:'private-customer',
  scanCode:'BAG_99999',acquisition:'camera',scannedAt:'2026-12-01T05:01:00Z',occurredAt:'2026-12-01T05:02:00Z',
  receivedAt:'2026-12-02T05:00:00Z',reason:'Scanned label has no inventory record.',photoUrl:'https://example.test/original.jpg'};
const movementReview=()=>({subjectKey,bagId:'BAG-99999',kind:'movement_exception',status:'open',version:1,attempt:structuredClone(attempt),history:[]});
const body={subjectKey,status:'awaiting_evidence',assignedTo:null,note:'Confirm the original physical label and custody.',version:1};
beforeEach(()=>mock.method(net.Socket.prototype,'connect',()=>{throw new Error('No network is allowed in bag-review fixtures.');}));
afterEach(()=>mock.restoreAll());

async function invoke(input=body,user=actor){
  const route=router.stack.find(layer=>layer.route?.path==='/reviews'&&layer.route.methods.put).route;
  const res={code:200,status(code){this.code=code;return this;},json(value){this.body=value;return this;}};
  for(const layer of route.stack){
    let next=false;
    await layer.handle({body:input,user},res,()=>{next=true;});
    if(!next)break;
  }
  return res;
}

function fixture(review=movementReview()){
  const row=review?structuredClone(review):null;
  mock.method(Bag,'exists',async()=>assert.fail('Movement reviews must not require a Bag record.'));
  mock.method(Bag,'findOneAndUpdate',async()=>assert.fail('A review must not update custody.'));
  mock.method(BagReviewCase,'create',async()=>assert.fail('A client must not create arbitrary movement reviews.'));
  mock.method(BagReviewCase,'exists',async filter=>row&&filter.subjectKey===row.subjectKey&&filter.kind===row.kind?{_id:'case'}:null);
  const update=mock.method(BagReviewCase,'findOneAndUpdate',async(filter,operation,options)=>{
    assert.equal(options.upsert,undefined);
    if(!row||row.subjectKey!==filter.subjectKey||row.kind!==filter.kind||row.version!==filter.version)return null;
    Object.assign(row,operation.$set);row.version+=operation.$inc.version;row.history.push(operation.$push.history);
    return structuredClone(row);
  });
  return {row,update};
}

test('workspace exposes unknown-label movement exceptions without inventing inventory or customer associations',()=>{
  const source=movementReview();
  const data=buildBagWorkspace({bags:[],customers:[],users:[{_id:staffId,profile:{firstName:'Recorded',lastName:'Driver'},email:'private@example.test'}],deliveries:[],scans:[]},[source],new Date('2026-12-04T06:00:00Z'));
  assert.deepEqual(data.bags,[]);assert.deepEqual(data.customers,[]);assert.equal(data.movementReviews.length,1);
  const item=data.movementReviews[0];
  assert.equal(item.subjectKey,subjectKey);assert.equal(item.attempt.deliveryId,deliveryId);
  assert.equal(item.reportedBy,'Recorded Driver');assert.equal(JSON.stringify(item).includes('private@example.test'),false);
  assert.equal(item.attempt.occurredAt,attempt.occurredAt);assert.equal(item.attempt.receivedAt,attempt.receivedAt);
  assert.equal(item.attempt.photoUrl,attempt.photoUrl);assert.equal(item.attempt.scanCode,'BAG_99999');
  assert.equal(item.attempt.actor,undefined);assert.equal(item.attempt.customerId,undefined);
  assert.deepEqual(source,movementReview());
});

test('unknown-label review saves a fenced note and retains every original evidence field',async()=>{
  const {row,update}=fixture();
  const result=await invoke();
  assert.equal(result.code,200);assert.equal(row.version,2);assert.equal(row.status,'awaiting_evidence');
  assert.deepEqual(row.attempt,attempt);assert.equal(row.history.length,1);assert.equal(row.history[0].actor,staffId);
  assert.deepEqual(update.mock.calls[0].arguments[0],{subjectKey,version:1,kind:'movement_exception'});
  assert.deepEqual(Object.keys(update.mock.calls[0].arguments[1].$set).sort(),['assignedTo','note','status']);
  assert.equal(result.body.data.attempt.customerId,undefined);
  assert.match(result.body.message,/no stock or custody was changed/);
});

test('a second reviewer cannot overwrite a newer review version',async()=>{
  const {row}=fixture();
  assert.equal((await invoke()).code,200);
  assert.equal((await invoke({...body,note:'Overwrite from a stale page'})).code,409);
  assert.equal(row.note,body.note);assert.equal(row.version,2);assert.equal(row.history.length,1);
});

test('unknown subject keys cannot create review cases',async()=>{
  const {update}=fixture(null);
  assert.equal((await invoke()).code,404);assert.equal(update.mock.callCount(),0);
});

test('movement keys must match the persisted movement case kind',async()=>{
  const {update}=fixture({...movementReview(),kind:undefined});
  assert.equal((await invoke()).code,404);assert.equal(update.mock.callCount(),0);
});

for(const invalid of [{subjectKey:'movement:untrusted'},{subjectKey:{'$ne':null}},{recordId:bagId},{version:0},{status:'resolved'},{note:''}]){
  test(`movement review rejects invalid input ${JSON.stringify(invalid)}`,async()=>{
    const {update}=fixture();assert.equal((await invoke({...body,...invalid})).code,400);assert.equal(update.mock.callCount(),0);
  });
}

for(const user of [{...actor,role:'driver'},{...actor,role:'dispatcher'},{...actor,permissions:{bags:false}}]){
  test(`review write requires a permitted warehouse or management role: ${user.role}/${user.permissions.bags}`,async()=>{
    const {update}=fixture();assert.equal((await invoke(body,user)).code,403);assert.equal(update.mock.callCount(),0);
  });
}

test('assignment validates an active reviewer with bag permission before saving',async()=>{
  const {update}=fixture();
  mock.method(User,'findById',async()=>({...actor,isActive:false}));
  assert.equal((await invoke({...body,assignedTo:staffId})).code,400);assert.equal(update.mock.callCount(),0);
});

test('existing inventory review creation keeps its record check and never fabricates a movement case',async()=>{
  mock.method(Bag,'exists',async filter=>{assert.deepEqual(filter,{_id:bagId});return {_id:bagId};});
  const create=mock.method(BagReviewCase,'create',async row=>row);
  const result=await invoke({recordId:bagId,status:'in_review',note:'Review recorded custody.',assignedTo:null,version:0});
  assert.equal(result.code,200);assert.equal(create.mock.calls[0].arguments[0].subjectKey,`bag:${bagId}`);
  assert.equal(result.body.data.kind,undefined);assert.equal(result.body.data.version,1);
});
