import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import redis from 'redis';
import {
  cacheClearAll, cacheDelete, cacheDeletePattern, cacheGet, cacheSet, initRedis, isRedisConnected
} from './cache.js';

test('cache helpers preserve miss and no-op results when Redis disconnects', async t => {
  const client = new EventEmitter();
  client.connect = async () => client.emit('connect');
  for (const command of ['get', 'setEx', 'del', 'keys', 'flushDb']) {
    client[command] = t.mock.fn();
  }
  t.mock.method(redis, 'createClient', () => client);

  async function verifyCacheUnavailable() {
    assert.equal(isRedisConnected(), false);
    assert.deepEqual(await Promise.all([
      cacheGet('fixture'), cacheSet('fixture', { test: true }),
      cacheDelete('fixture'), cacheDeletePattern('fixture:*'), cacheClearAll()
    ]), [null, false, false, 0, false]);
    for (const command of ['get', 'setEx', 'del', 'keys', 'flushDb']) {
      assert.equal(client[command].mock.callCount(), 0);
    }
  }

  await verifyCacheUnavailable();
  await initRedis();
  assert.equal(isRedisConnected(), true);
  client.emit('error', new Error('Fixture connection lost'));
  await verifyCacheUnavailable();
});
