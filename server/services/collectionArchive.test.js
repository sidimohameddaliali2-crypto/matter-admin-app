import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionArchiveFilter, collectionArchiveUpdate, collectionArchiveRevisionFilter } from './collectionArchive.js';
import { collectionListFilter } from './collectionOperations.js';
import Delivery from '../models/Delivery.js';
const actor = { _id: 'admin', role: 'admin', email: 'admin@example.com' };
test('archive cutoff excludes 28 November and later using Dubai day boundaries', () => {
  const filter = collectionArchiveFilter('2026-11-28', new Date('2026-11-30T01:00:00Z'));
  assert.equal(filter.$expr.$and[1].$lt[1].toISOString(), '2026-11-27T20:00:00.000Z');
  assert.equal(filter.$expr.$and[0].$ne[0].$convert.input, '$scheduledTime');
  assert.equal(filter.$expr.$and[0].$ne[0].$convert.onError, null);
  assert.doesNotThrow(() => Delivery.find(filter).cast());
  assert.equal(filter.type, 'Collection');
  assert.throws(() => collectionArchiveFilter('2026-02-30'), /cutoff/);
  assert.throws(() => collectionArchiveFilter('2026-12-01', new Date('2026-11-30T01:00:00Z')), /cutoff/);
});
test('archiving cancels open work, preserves completed results and all financial/photo fields', () => {
  for (const status of ['assigned', 'collected']) {
    const update = collectionArchiveUpdate({ status }, actor, 'Owner cleanup');
    assert.equal(update.$set.status, status === 'assigned' ? 'cancelled' : undefined);
    assert.equal(update.$set.collectionArchive.previousStatus, status);
    assert.equal(update.$set.collectionDetails, undefined);
    assert.equal(update.$set.collectionRefund, undefined);
    assert.equal(update.$push.timeline.status, 'collection_archived');
  }
  assert.throws(() => collectionArchiveUpdate({ status: 'pending' }, { ...actor, role: 'dispatcher' }, 'cleanup'), /Admin/);
  assert.throws(() => collectionArchiveUpdate({ status: 'pending' }, actor, ''), /reason/);
});
test('archive is recoverable and excluded from default, all and history lists', () => {
  for (const view of ['open', 'all', 'history']) assert.equal(collectionListFilter({ view })['collectionArchive.archivedAt'], null);
  assert.deepEqual(collectionListFilter({ view: 'archived' })['collectionArchive.archivedAt'], { $ne: null });
  assert.equal(collectionListFilter({ view: 'archived' }).status, undefined);
});
test('legacy string revisions retain the atomic concurrency check without Date type mismatch', () => {
  const filter = collectionArchiveRevisionFilter(collectionArchiveFilter('2026-11-28'), { _id: '6a069cac98678c26c4b94840', updatedAt: '2026-05-17T21:07:19.293Z' });
  assert.equal(filter.updatedAt, undefined);
  assert.equal(filter.$expr.$and[1].$eq[1].toISOString(), '2026-05-17T21:07:19.293Z');
  assert.doesNotThrow(() => Delivery.find(filter).cast());
});
