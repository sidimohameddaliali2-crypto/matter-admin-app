import test,{beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import router from './dispatcherHandovers.js';
import Bag from '../models/Bag.js';
import User from '../models/User.js';
const driver='222222222222222222222222',staff='111111111111111111111111';
const root=n=>`handover:${String(n).padStart(8,'0')}-1111-4111-8111-111111111111:${staff}:${driver}`;
const events=(n,count)=>Array.from({length:count},(_,i)=>{const eventId=`${root(n)}:b${i}`;return [{bagId:`BAG-${n}-${i}`,event:{eventType:'pack',eventId,timestamp:new Date('2026-11-23T03:00:00Z'),assignedBy:{user:staff,name:'Fixture dispatcher'},assignedTo:{driver}}},{bagId:`BAG-${n}-${i}`,event:{eventType:'accept',eventId:`accept-${n}-${i}`,timestamp:new Date('2026-11-23T04:00:00Z'),assignedBy:{user:driver},before:{pendingHandover:{eventId}}}}];}).flat();
let aggregate,find,groups,pipeline;
beforeEach(()=>{aggregate=Bag.aggregate;find=User.find;groups=[];Bag.aggregate=p=>{pipeline=p;return {allowDiskUse:async enabled=>{assert.equal(enabled,true);return groups;}};};User.find=()=>({select(){return this;},lean:async()=>[{_id:driver,name:'Fixture driver'}]});});
afterEach(()=>{Bag.aggregate=aggregate;User.find=find;});
const read=async()=>{const res={code:200,status(n){this.code=n;return this;},json(body){this.body=body;return this;}};await router.stack.find(l=>l.route?.path==='/'&&l.route.methods.get).route.stack.at(-1).handle({},res);return res;};
test('history cutoff includes complete 500-bag receipts beyond 5,000 movement events',async()=>{
 groups=Array.from({length:6},(_,n)=>({_id:root(n),events:events(n,500)}));
 const r=await read();assert.equal(r.code,200);assert.equal(r.body.data.receipts.length,6);
 for(const receipt of r.body.data.receipts){assert.equal(receipt.preparedCount,500);assert.equal(receipt.acceptedCount,500);assert.equal(receipt.pendingCount,0);assert.equal(receipt.status,'accepted');}
 const grouped=pipeline.findIndex(s=>s.$group),limited=pipeline.findIndex(s=>s.$limit);assert.ok(grouped>=0&&limited>grouped,'Only limit after grouping all receipt evidence');assert.equal(r.body.data.truncated,false);
});
test('history bounds receipt count without splitting the final included receipt',async()=>{
 groups=Array.from({length:101},(_,n)=>({_id:root(n),events:events(n,n===99?500:1)}));
 const r=await read();assert.equal(r.code,200);assert.equal(r.body.data.receipts.length,100);assert.equal(r.body.data.truncated,true);assert.equal(r.body.data.receipts.find(x=>x.id===root(99)).preparedCount,500);assert.equal(r.body.data.receipts.some(x=>x.id===root(100)),false);
});
test('empty handover history remains empty',async()=>{const r=await read();assert.equal(r.code,200);assert.deepEqual(r.body.data.receipts,[]);assert.equal(r.body.data.truncated,false);});

test('dispatcher stock includes unready tags without exposing their condition',async()=>{
 const originalFind=Bag.find,originalCount=Bag.countDocuments;
 const stock=[{_id:'b1',bagId:'BAG-00001',location:'warehouse',lifecycleState:'cleaning',status:'maintenance',condition:'poor',isFlagged:true,custodyVersion:4},
   {_id:'b2',bagId:'BAG-00002',location:'warehouse',lifecycleState:'packed',status:'assigned'}];
 Bag.countDocuments=async query=>{assert.deepEqual(query,{location:'warehouse'});return 502;};
 Bag.find=query=>{assert.deepEqual(query,{location:'warehouse'});return {select(){return this;},sort(){return this;},
   skip(n){assert.equal(n,500);return this;},limit(n){assert.equal(n,500);return this;},lean:async()=>stock};};
 try{
   const res={code:200,status(n){this.code=n;return this;},json(body){this.body=body;return this;}};
   await router.stack.find(l=>l.route?.path==='/stock').route.stack.at(-1).handle({query:{page:'2'}},res);
   assert.equal(res.code,200);
   assert.deepEqual(res.body.data,[{_id:'b1',bagId:'BAG-00001',custodyVersion:4,eligible:true},{_id:'b2',bagId:'BAG-00002',custodyVersion:0,eligible:false}]);
   assert.deepEqual(res.body.pagination,{page:2,totalPages:2});
 }finally{Bag.find=originalFind;Bag.countDocuments=originalCount;}
});

test('dispatcher handover prepares damaged warehouse stock and returns the normal receipt',async()=>{
 const originalLookup=Bag.collection.findOne,originalWrite=Bag.collection.findOneAndUpdate,originalDriver=User.findById;
 const bag={_id:'b1',bagId:'BAG-00001',lifecycleState:'quarantined',status:'maintenance',location:'warehouse',condition:'poor',isFlagged:true,custodyVersion:4,history:[]};
 Bag.collection.findOne=async ({bagId})=>bagId===bag.bagId?bag:null;
 Bag.collection.findOneAndUpdate=async (filter,update)=>{
   assert.equal(filter.custodyVersion,4);
   assert.equal(update.$set.lifecycleState,'packed');
   assert.equal(update.$set.isFlagged,undefined);
   assert.equal(update.$push.history.before.condition,'poor');
   return {value:{...bag,...update.$set}};
 };
 User.findById=()=>({select:async()=>({role:'driver',isActive:true})});
 try{
   const req={user:{_id:staff,role:'dispatcher'},app:{get:()=>null},body:{driverId:driver,requestId:'11111111-1111-4111-8111-111111111111',
     bags:[{bagId:bag.bagId,expectedVersion:4}],confirmed:true,note:''}};
   const res={code:200,status(n){this.code=n;return this;},json(body){this.body=body;return this;}};
   await router.stack.find(l=>l.route?.path==='/'&&l.route.methods.post).route.stack.at(-1).handle(req,res);
   assert.equal(res.code,200);
   assert.deepEqual(res.body.data.failures,[]);
   assert.deepEqual(Object.keys(res.body.data.successes[0]),['bagId','eventId','duplicate']);
 }finally{Bag.collection.findOne=originalLookup;Bag.collection.findOneAndUpdate=originalWrite;User.findById=originalDriver;}
});

test('an exact scan can override external custody without exposing the previous holder',async()=>{
 const originalLookup=Bag.collection.findOne,originalWrite=Bag.collection.findOneAndUpdate,originalDriver=User.findById;
 const tag='BAG-A0251';
 const bag={_id:'b1',bagId:tag,lifecycleState:'with_customer',status:'in_use',location:'customer',custodyVersion:7,
   assignedTo:{customer:{customerId:'previous'},driver:'333333333333333333333333'},currentDelivery:'previous-order',history:[]};
 let saved;
 Bag.collection.findOne=async ({bagId})=>bagId===tag?bag:null;
 Bag.collection.findOneAndUpdate=async (filter,update)=>{
   assert.equal(filter.custodyVersion,7);
   saved=update;
   return {value:{...bag,...update.$set}};
 };
 User.findById=()=>({select:async()=>({role:'driver',isActive:true})});
 const call=async (method,path,request)=>{
   const res={code:200,status(n){this.code=n;return this;},json(body){this.body=body;return this;}};
   await router.stack.find(l=>l.route?.path===path&&l.route.methods[method]).route.stack.at(-1).handle(request,res);
   return res;
 };
 try{
   const scanned=await call('get','/scan',{query:{bagId:'bag_a0251'}});
   assert.equal(scanned.code,200);
   assert.deepEqual(scanned.body.data,{_id:'b1',bagId:tag,custodyVersion:7});
   const item={bagId:tag,expectedVersion:7};
   const req={user:{_id:staff,role:'dispatcher'},app:{get:()=>null},body:{driverId:driver,requestId:'11111111-1111-4111-8111-111111111111',
     bags:[item],confirmed:true,note:''}};
   const blocked=await call('post','/',req);
   assert.equal(blocked.body.data.failures.length,1);
   assert.equal(saved,undefined);
   item.physicalScan=true;
   const prepared=await call('post','/',req);
   assert.deepEqual(prepared.body.data.failures,[]);
   assert.equal(saved.$set.location,'warehouse');
   assert.equal(String(saved.$set.pendingHandover.driver),driver);
   assert.deepEqual(saved.$unset,{assignedTo:'',currentDelivery:''});
   assert.equal(saved.$push.history.reassignment.fromDelivery,'previous-order');
 }finally{Bag.collection.findOne=originalLookup;Bag.collection.findOneAndUpdate=originalWrite;User.findById=originalDriver;}
});
