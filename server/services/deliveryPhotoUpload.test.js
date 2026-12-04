import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { uploadDriverPhoto, deliveryPhotoHandler } from './deliveryPhotoUpload.js';

net.Socket.prototype.connect = function () { throw new Error('Network disabled in photo-upload fixture tests'); };

const owner = 'a'.repeat(24);
const other = 'b'.repeat(24);
const order = 'c'.repeat(24);
const actor = {_id:owner,role:'driver'};
const file = bytes => ({buffer:Buffer.from(bytes || 'synthetic immutable image bytes'),mimetype:'image/jpeg'});

function fixture() {
  const records = new Map();
  const objects = new Map();
  const calls = [];
  let losePutResponse = false;
  let failReceiptSave = false;
  const clone = value => structuredClone(value);
  const receipts = {
    findOneAndUpdate(query, update) {
      return {lean:async()=>{
        if (!records.has(query._id)) records.set(query._id,clone(update.$setOnInsert));
        return clone(records.get(query._id));
      }};
    },
    findById(id) { return {lean:async()=>clone(records.get(id))}; },
    async updateOne(query, update) {
      if (failReceiptSave) {failReceiptSave=false;throw new Error('receipt save interrupted');}
      const record=records.get(query._id);
      if (!record || record.contentHash!==query.contentHash || query.confirmedAt===null && record.confirmedAt) return {matchedCount:0};
      Object.assign(record,clone(update.$set));
      return {matchedCount:1};
    },
  };
  const s3 = {async send(command) {
    const kind=command.constructor.name;
    calls.push({kind,input:command.input});
    const key=command.input.Key;
    if (kind==='HeadObjectCommand') {
      const saved=objects.get(key);
      if (!saved) throw Object.assign(new Error('missing'),{name:'NotFound',$metadata:{httpStatusCode:404}});
      return {ContentLength:saved.Body.length,ContentType:saved.ContentType,Metadata:saved.Metadata};
    }
    if (kind==='PutObjectCommand') {
      objects.set(key,{...command.input,Body:Buffer.from(command.input.Body)});
      if (losePutResponse) {losePutResponse=false;throw new Error('connection lost after storage');}
      return {ETag:'synthetic-etag'};
    }
    throw new Error('Unexpected storage operation '+kind);
  }};
  const deps={s3,bucket:'synthetic-test-bucket',publicBase:'https://photos.example.invalid',receipts,
    deliveries:{findById:id=>({select:()=>({lean:async()=>id===order?{driver:owner}:null})})}};
  return {deps,records,objects,calls,loseResponse:()=>{losePutResponse=true;},failReceipt:()=>{failReceiptSave=true;}};
}
const input=(changes={})=>({file:file(),body:{clientId:'photo-1',orderId:order},actor,...changes});

test('same photo retry reuses original object URL and first confirmation time',async()=>{
  const f=fixture();
  const first=await uploadDriverPhoto(input(),f.deps);
  const original=structuredClone([...f.records.values()][0]);
  const replay=await uploadDriverPhoto(input(),f.deps);
  assert.equal(first.url,replay.url); assert.equal(replay.duplicate,true);
  assert.equal(f.objects.size,1);
  assert.equal(f.calls.filter(c=>c.kind==='PutObjectCommand').length,1);
  assert.equal(+[...f.records.values()][0].confirmedAt,+original.confirmedAt);
  assert.equal(+[...f.records.values()][0].createdAt,+original.createdAt);
});

test('lost response after storing bytes recovers by HEAD without a second upload',async()=>{
  const f=fixture();f.loseResponse();
  await assert.rejects(uploadDriverPhoto(input(),f.deps),/connection lost/);
  assert.equal(f.objects.size,1);assert.equal([...f.records.values()][0].confirmedAt,undefined);
  const retry=await uploadDriverPhoto(input(),f.deps);
  assert.equal(retry.duplicate,true);
  assert.equal(f.calls.filter(c=>c.kind==='PutObjectCommand').length,1);
  assert.ok([...f.records.values()][0].confirmedAt);
});

test('lost database confirmation after storage recovers without replacing bytes',async()=>{
  const f=fixture();f.failReceipt();
  await assert.rejects(uploadDriverPhoto(input(),f.deps),/receipt save interrupted/);
  const retry=await uploadDriverPhoto(input(),f.deps);
  assert.equal(retry.duplicate,true);
  assert.equal(f.calls.filter(c=>c.kind==='PutObjectCommand').length,1);
});

test('missing confirmed object is repaired from identical retained proof with the same URL',async()=>{
  const f=fixture();
  const first=await uploadDriverPhoto(input(),f.deps);
  f.objects.delete(first.filename);
  const retry=await uploadDriverPhoto(input(),f.deps);
  assert.equal(first.url,retry.url);assert.equal(f.objects.size,1);
  assert.equal(f.calls.filter(c=>c.kind==='PutObjectCommand').length,2);
});

test('parallel identical uploads converge on one receipt, one key and identical bytes',async()=>{
  const f=fixture();
  const result=await Promise.all(Array.from({length:5},()=>uploadDriverPhoto(input(),f.deps)));
  assert.equal(new Set(result.map(r=>r.url)).size,1);
  assert.equal(f.records.size,1);assert.equal(f.objects.size,1);
  assert.deepEqual([...f.objects.values()][0].Body,file().buffer);
});

test('same actor and ID with different bytes or metadata returns409 without changing original evidence',async()=>{
  const f=fixture();await uploadDriverPhoto(input(),f.deps);
  for (const changed of [input({file:file('different')}), input({file:{...file(),mimetype:'image/png'}}),
    input({body:{clientId:'photo-1'}})]) {
    await assert.rejects(uploadDriverPhoto(changed,f.deps),{statusCode:409});
  }
  assert.equal(f.objects.size,1);
  assert.deepEqual([...f.objects.values()][0].Body,file().buffer);
});

test('different drivers with the same client ID get separate receipts and cannot claim another delivery',async()=>{
  const f=fixture();
  const first=await uploadDriverPhoto(input(),f.deps);
  await assert.rejects(uploadDriverPhoto(input({actor:{_id:other,role:'driver'}}),f.deps),{statusCode:403});
  const second=await uploadDriverPhoto(input({actor:{_id:other,role:'driver'},body:{clientId:'photo-1'}}),f.deps);
  assert.notEqual(first.url,second.url);assert.equal(f.objects.size,2);
});

test('a stored object with mismatching hash or size is never overwritten or confirmed',async()=>{
  const f=fixture();f.failReceipt();
  await assert.rejects(uploadDriverPhoto(input(),f.deps));
  const saved=[...f.objects.values()][0];saved.Metadata.sha256='different';
  await assert.rejects(uploadDriverPhoto(input(),f.deps),{statusCode:409});
  assert.equal(f.calls.filter(c=>c.kind==='PutObjectCommand').length,1);
  assert.equal([...f.records.values()][0].confirmedAt,undefined);
});

test('a storage configuration change preserves original receipt and requires review',async()=>{
  const f=fixture();const first=await uploadDriverPhoto(input(),f.deps);
  await assert.rejects(uploadDriverPhoto(input(),{...f.deps,bucket:'different-bucket'}),{statusCode:409});
  assert.equal([...f.records.values()][0].url,first.url);
});

test('legacy managed filenames retain their deterministic upload ID',async()=>{
  const f=fixture();
  const result=await uploadDriverPhoto(input({body:{clientId:'legacy-proof:1796000000-abc.jpg',orderId:order}}),f.deps);
  assert.equal(result.clientId,'legacy-proof:1796000000-abc.jpg');
});

test('missing, oversized or invalid uploads fail before creating receipts or objects',async()=>{
  const f=fixture();
  for (const bad of [input({file:null}),input({file:file(Buffer.alloc(10*1024*1024+1))}),
    input({file:{...file(),mimetype:'text/plain'}}),input({body:{clientId:'../bad'}})]) {
    await assert.rejects(uploadDriverPhoto(bad,f.deps));
  }
  assert.equal(f.records.size,0);assert.equal(f.objects.size,0);
});

test('handler returns a retryable failure without leaking internal errors',async()=>{
  const f=fixture();f.deps.s3.send=async()=>{throw new Error('private provider detail');};
  const response={statusCode:200,status(code){this.statusCode=code;return this;},json(value){this.body=value;return this;}};
  await deliveryPhotoHandler(f.deps)({file:file(),body:input().body,user:actor},response);
  assert.equal(response.statusCode,503);assert.equal(response.body.success,false);
  assert.equal(JSON.stringify(response.body).includes('private provider detail'),false);
});
