import test, {beforeEach,afterEach,mock} from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import router,{normalizeDriverLocationPayload} from './drivers.js';
import User from '../models/User.js';

const driverId='507f1f77bcf86cd799439011';
const actor={_id:driverId,role:'driver'};
const observed='2026-06-01T05:01:00.000Z',newer='2026-06-01T06:01:00.000Z';
const position=time=>({latitude:25.2,longitude:55.3,timestamp:time});
const handler=(path,method)=>router.stack.find(layer=>layer.route?.path===path&&layer.route.methods[method]).route.stack.at(-1).handle;
const chain=rows=>({select(){return this;},lean:async()=>structuredClone(rows)});
async function invoke(body=position(observed),user=actor){
  const res={code:200,status(code){this.code=code;return this;},json(value){this.body=value;return this;}};
  await handler('/:id/location','put')({params:{id:driverId},user,body},res);return res;
}
beforeEach(()=>mock.method(net.Socket.prototype,'connect',()=>{throw new Error('No network is allowed in driver-location fixtures.');}));
afterEach(()=>mock.restoreAll());

function fixture(location){
  const row={_id:driverId,role:'driver',location:structuredClone(location)};
  const update=mock.method(User,'findOneAndUpdate',async(filter,operation)=>{
    assert.deepEqual(filter.$or,[{'location.lastUpdated':{$lt:operation.$set.location.recordedAt}},{'location.lastUpdated':null}]);
    assert.equal(filter._id,driverId);assert.equal(filter.role,'driver');
    if(row.location?.lastUpdated&&+new Date(row.location.lastUpdated)>=+operation.$set.location.recordedAt)return null;
    row.location=structuredClone(operation.$set.location);return structuredClone(row);
  });
  mock.method(User,'findOne',()=>chain(row));
  return {row,update};
}

test('accepted live GPS preserves original observed time separately from receipt time',async()=>{
  const {row}=fixture(null);const before=Date.now();
  const result=await invoke();
  assert.equal(result.code,200);assert.equal(result.body.accepted,true);
  assert.equal(row.location.recordedAt.toISOString(),observed);assert.equal(row.location.lastUpdated.toISOString(),observed);
  assert.ok(+row.location.receivedAt>=before);assert.ok(+row.location.receivedAt<=Date.now());
});

test('a delayed phone cannot overwrite a newer driver position or refresh its receipt clock',async()=>{
  const initial={latitude:26,longitude:56,lastUpdated:new Date(newer),recordedAt:new Date(newer),receivedAt:new Date('2026-06-01T06:01:05Z')};
  const {row}=fixture(initial);const result=await invoke();
  assert.equal(result.code,200);assert.equal(result.body.accepted,false);assert.deepEqual(row.location,initial);
  assert.equal(result.body.location.latitude,26);
});

test('replaying the same observation does not change its first server receipt',async()=>{
  const {row}=fixture(null);await invoke();const first=structuredClone(row.location);
  const result=await invoke();assert.equal(result.body.accepted,false);assert.deepEqual(row.location,first);
});

test('out-of-order concurrent requests retain the maximum observed time',async()=>{
  const {row}=fixture(null);
  await Promise.all([invoke(position(newer)),invoke(position(observed))]);
  assert.equal(row.location.recordedAt.toISOString(),newer);
});

test('a valid observed fix replaces an untimed legacy position without inheriting user edit time',async()=>{
  const {row}=fixture({latitude:1,longitude:2});await invoke();
  assert.equal(row.location.lastUpdated.toISOString(),observed);
});

for(const body of [position(undefined),position(''),position('bad-time'),position('2026-02-30T00:00:00Z'),position('2026-06-01 05:01:00'),position(new Date(Date.now()+10*60_000).toISOString()),{...position(observed),latitude:91},{...position(observed),longitude:181},{...position(observed),latitude:''}]){
  test(`invalid GPS evidence is rejected before a write: ${JSON.stringify(body)}`,async()=>{
    const {update}=fixture(null);assert.equal((await invoke(body)).code,400);assert.equal(update.mock.callCount(),0);
  });
}

test('only the matching driver or existing administrator can update this live location',async()=>{
  const {update}=fixture(null);
  assert.equal((await invoke(position(observed),{...actor,_id:'507f1f77bcf86cd799439012'})).code,403);
  assert.equal((await invoke(position(observed),{...actor,role:'dispatcher'})).code,403);
  assert.equal(update.mock.callCount(),0);
});

test('nested native timestamps and explicit recordedAt normalize to the same instant',()=>{
  const receipt=new Date('2026-06-01T07:00:00Z');
  const first=normalizeDriverLocationPayload({coords:position(undefined),timestamp:Date.parse(observed)},receipt);
  const second=normalizeDriverLocationPayload({...position(undefined),recordedAt:'2026-06-01T09:01:00+04:00'},receipt);
  assert.equal(first.recordedAt.toISOString(),observed);assert.equal(second.recordedAt.toISOString(),observed);
  assert.equal(+first.receivedAt,+receipt);assert.equal(+second.lastUpdated,+first.lastUpdated);
});

test('driver location list never substitutes profile edits for missing GPS observation times',async()=>{
  mock.method(User,'find',()=>chain([{_id:driverId,updatedAt:new Date(),createdAt:new Date(),location:{latitude:25.2,longitude:55.3,address:'Recorded place'}}]));
  let output;
  await handler('/locations','get')({query:{},user:{role:'admin'}},{json(body){output=body;}});
  assert.equal(output[0].location.lastUpdated,null);assert.equal(output[0].location.recordedAt,null);assert.equal(output[0].location.receivedAt,null);
});

test('null legacy coordinates are not converted into a fabricated zero point',async()=>{
  mock.method(User,'findOne',()=>chain({_id:driverId,location:{latitude:null,longitude:null}}));
  let output;
  await handler('/:id/location','get')({params:{id:driverId},user:actor},{json(body){output=body;}});
  assert.equal(output.data.location,null);
});
