import '../testing/loopback-only.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { S3Client } from '@aws-sdk/client-s3';
import { uploadDriverPhoto } from './deliveryPhotoUpload.js';

const actor = { _id: 'a'.repeat(24), role: 'driver' };
const orderId = 'b'.repeat(24);
const input = () => ({ actor, body: { clientId: 'photo:transport-fixture', orderId },
  file: { buffer: Buffer.from('synthetic original photo bytes\n'), mimetype: 'image/jpeg' } });

async function fixture(t, options = {}) {
  const records = new Map();
  const objects = new Map();
  const calls = [];
  let dropPut = Boolean(options.dropPut);
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      assert(url.pathname.startsWith('/fixture-bucket/photos/delivery-'));
      assert.match(req.headers.authorization || '', /^AWS4-HMAC-SHA256 Credential=synthetic-key\//);
      const key = url.pathname;
      const buffers = [];
      for await (const part of req) buffers.push(part);
      const body = Buffer.concat(buffers);
      calls.push({ method: req.method, key, body, contentType: req.headers['content-type'],
        contentLength: req.headers['content-length'], hash: req.headers['x-amz-meta-sha256'], acl: req.headers['x-amz-acl'] });
      if (req.method === 'HEAD') {
        if (options.forbidHead) { res.writeHead(403); res.end(); return; }
        const object = objects.get(key);
        if (!object) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Length': object.body.length, 'Content-Type': object.contentType,
          'x-amz-meta-sha256': object.hash });
        res.end();
        return;
      }
      assert.equal(req.method, 'PUT');
      if (options.rejectAcl && req.headers['x-amz-acl']) {
        res.writeHead(400, { 'Content-Type': 'application/xml' });
        res.end('<Error><Code>AccessControlListNotSupported</Code><Message>ACL is not supported</Message></Error>');
        return;
      }
      objects.set(key, { body, contentType: req.headers['content-type'], hash: req.headers['x-amz-meta-sha256'] });
      if (dropPut) { dropPut = false; req.socket.destroy(); return; }
      res.writeHead(200, { ETag: '"synthetic-etag"' });
      res.end();
    } catch (error) {
      calls.push({ fixtureError: error });
      res.destroy(error);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const s3 = new S3Client({ region: 'us-east-1', endpoint: `http://127.0.0.1:${server.address().port}`,
    forcePathStyle: true, maxAttempts: 1,
    credentials: { accessKeyId: 'synthetic-key', secretAccessKey: 'synthetic-secret' } });
  t.after(async () => {
    s3.destroy();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const failure = calls.find(call => call.fixtureError);
    if (failure) throw failure.fixtureError;
  });
  const receipts = {
    findOneAndUpdate(query, update) { return { lean: async () => {
      if (!records.has(query._id)) records.set(query._id, structuredClone(update.$setOnInsert));
      return structuredClone(records.get(query._id));
    } }; },
    findById(id) { return { lean: async () => structuredClone(records.get(id)) }; },
    async updateOne(query, update) {
      const record = records.get(query._id);
      assert.equal(record.contentHash, query.contentHash);
      Object.assign(record, structuredClone(update.$set));
      return { matchedCount: 1 };
    },
  };
  const deps = { s3, receipts, bucket: 'fixture-bucket', publicBase: 'https://photos.example.invalid',
    deliveries: { findById: id => ({ select: () => ({ lean: async () => id === orderId ? { driver: actor._id } : null }) }) } };
  return { deps, objects, records, calls };
}

test('real SDK HEAD/PUT preserves original bytes, hash, one receipt and repair identity', async t => {
  const f = await fixture(t);
  const request = input();
  const first = await uploadDriverPhoto(request, f.deps);
  const receipt = structuredClone([...f.records.values()][0]);
  const again = await uploadDriverPhoto(request, f.deps);
  assert.equal(again.url, first.url);
  assert.equal(again.duplicate, true);
  assert.equal(f.records.size, 1);
  assert.equal(f.calls.filter(call => call.method === 'PUT').length, 1);
  assert.equal(+[...f.records.values()][0].confirmedAt, +receipt.confirmedAt);
  const put = f.calls.find(call => call.method === 'PUT');
  assert.deepEqual(put.body, request.file.buffer);
  assert.equal(Number(put.contentLength), request.file.buffer.length);
  assert.equal(put.contentType, request.file.mimetype);
  assert.equal(put.hash, createHash('sha256').update(request.file.buffer).digest('hex'));
  f.objects.clear();
  const repaired = await uploadDriverPhoto(request, f.deps);
  assert.equal(repaired.url, first.url);
  assert.equal(f.calls.filter(call => call.method === 'PUT').length, 2);
  assert.deepEqual([...f.objects.values()][0].body, request.file.buffer);
});

test('lost real HTTP PUT response recovers by HEAD without resending the photo', async t => {
  const f = await fixture(t, { dropPut: true });
  await assert.rejects(uploadDriverPhoto(input(), f.deps));
  assert.equal(f.objects.size, 1);
  assert.equal([...f.records.values()][0].confirmedAt, undefined);
  const recovered = await uploadDriverPhoto(input(), f.deps);
  assert.equal(recovered.duplicate, true);
  assert.equal(f.calls.filter(call => call.method === 'PUT').length, 1);
  assert.ok([...f.records.values()][0].confirmedAt);
});

test('actual SDK XML ACL rejection retries the same bytes without that ACL', async t => {
  const f = await fixture(t, { rejectAcl: true });
  const saved = await uploadDriverPhoto(input(), f.deps);
  assert.equal(f.objects.size, 1);
  const puts = f.calls.filter(call => call.method === 'PUT');
  assert.equal(puts.length, 2);
  assert.equal(puts[0].acl, 'public-read');
  assert.equal(puts[1].acl, undefined);
  assert.equal(puts[0].key, puts[1].key);
  assert.deepEqual(puts[0].body, puts[1].body);
  assert.equal(puts[0].hash, puts[1].hash);
  assert.match(saved.url, /^https:\/\/photos\.example\.invalid\/photos\/delivery-/);
});

test('a real HTTP HEAD permission failure never becomes a replacement upload', async t => {
  const f = await fixture(t, { forbidHead: true });
  await assert.rejects(uploadDriverPhoto(input(), f.deps), error => error.$metadata?.httpStatusCode === 403);
  assert.equal(f.calls.filter(call => call.method === 'PUT').length, 0);
  assert.equal(f.objects.size, 0);
  assert.equal([...f.records.values()][0].confirmedAt, undefined);
});
