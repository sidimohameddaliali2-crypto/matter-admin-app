import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { compareManifests, main, mongoManifest, postgresManifest, threshold } from './backupDrill.js';

const mongo = (collections) => ({ store: 'mongodb', collections });

test('a complete restore passes', () => {
  const source = mongo({ bags: { count: 100, indexes: ['_id_', 'bagNumber_1'], newestIdTime: '2026-12-05T10:00:00.000Z' } });
  assert.deepEqual(compareManifests(source, structuredClone(source)), { ok: true, failures: [], warnings: [] });
});

test('missing collections, indexes and rows fail the drill', () => {
  const source = mongo({
    bags: { count: 100, indexes: ['_id_', 'bagNumber_1'], newestIdTime: null },
    deliveries: { count: 10, indexes: ['_id_'], newestIdTime: null },
  });
  const restored = mongo({ bags: { count: 90, indexes: ['_id_'], newestIdTime: null } });
  const result = compareManifests(source, restored);
  assert.equal(result.ok, false);
  assert.deepEqual(result.failures, [
    'collection bags has 90 rows, expected 100 (allowed difference 0)',
    'collection bags is missing indexes: bagNumber_1',
    'collection deliveries is missing from the restore',
  ]);
});

test('tolerance allows writes that landed while the backup ran', () => {
  const source = mongo({ events: { count: 10000, indexes: ['_id_'], newestIdTime: '2026-12-05T10:00:00.000Z' } });
  const restored = mongo({ events: { count: 9995, indexes: ['_id_'], newestIdTime: '2026-12-05T09:58:00.000Z' } });
  const strict = compareManifests(source, restored);
  assert.equal(strict.ok, false);
  const relaxed = compareManifests(source, restored, { tolerance: 0.001, maxLagMinutes: 5 });
  assert.equal(relaxed.ok, true);
  assert.deepEqual(relaxed.warnings, ['collection events has 9995 rows, source had 10000']);
});

test('a stale restore is caught by the newest-record check', () => {
  const source = mongo({ deliveries: { count: 5, indexes: ['_id_'], newestIdTime: '2026-12-05T10:00:00.000Z' } });
  const restored = mongo({ deliveries: { count: 5, indexes: ['_id_'], newestIdTime: '2026-12-04T10:00:00.000Z' } });
  const result = compareManifests(source, restored, { maxLagMinutes: 60 });
  assert.deepEqual(result.failures, ['collection deliveries newest record is 1440 minutes behind the source']);
});

test('postgres restores must carry every migration', () => {
  const source = { store: 'postgres', tables: { 'public.a': { count: 1, indexes: [] } }, migrations: ['1', '2'] };
  const restored = { store: 'postgres', tables: { 'public.a': { count: 1, indexes: [] }, 'public.extra': { count: 0, indexes: [] } }, migrations: ['1'] };
  const result = compareManifests(source, restored);
  assert.deepEqual(result.failures, ['migrations missing from the restore: 2']);
  assert.deepEqual(result.warnings, ['table public.extra exists only in the restore']);
});

test('mongo manifest reads counts, indexes and the newest ObjectId time without writing', async () => {
  const time = new Date('2026-12-05T08:00:00.000Z');
  const calls = [];
  const collection = (name, count) => ({
    estimatedDocumentCount: async () => count,
    countDocuments: async () => count + 1,
    indexes: async () => [{ name: 'z_1' }, { name: '_id_' }],
    find: () => ({ sort: () => ({ limit: () => ({ next: async () => (count ? { _id: { getTimestamp: () => time } } : null) }) }) }),
    insertOne: () => calls.push(`write ${name}`),
  });
  const db = {
    databaseName: 'matter',
    listCollections: () => ({ toArray: async () => [{ name: 'bags', type: 'collection' }, { name: 'empty', type: 'collection' }, { name: 'view1', type: 'view' }, { name: 'system.views', type: 'collection' }] }),
    collection: (name) => collection(name, name === 'bags' ? 3 : 0),
  };
  const manifest = await mongoManifest(db);
  assert.deepEqual(manifest, {
    store: 'mongodb',
    database: 'matter',
    collections: {
      bags: { count: 3, indexes: ['_id_', 'z_1'], newestIdTime: '2026-12-05T08:00:00.000Z' },
      empty: { count: 0, indexes: ['_id_', 'z_1'], newestIdTime: null },
    },
  });
  assert.equal((await mongoManifest(db, { exact: true })).collections.bags.count, 4);
  assert.deepEqual(calls, []);
});

test('postgres manifest counts application tables, indexes and Supabase migrations', async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec(`
    CREATE SCHEMA gallabox_private;
    CREATE TABLE gallabox_private.inbox_record (id text PRIMARY KEY, kind text);
    CREATE INDEX inbox_kind_idx ON gallabox_private.inbox_record (kind);
    INSERT INTO gallabox_private.inbox_record VALUES ('a', 'x'), ('b', 'y');
    CREATE TABLE public."Odd ""Name""" (id int);
    CREATE SCHEMA supabase_migrations;
    CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY);
    INSERT INTO supabase_migrations.schema_migrations VALUES ('20261107204719'), ('20261109120000');
  `);
  const query = async (sql, params) => (await pg.query(sql, params)).rows;
  const manifest = await postgresManifest(query);
  assert.deepEqual(manifest.tables['gallabox_private.inbox_record'], { count: 2, indexes: ['inbox_kind_idx', 'inbox_record_pkey'] });
  assert.deepEqual(manifest.tables['public.Odd "Name"'], { count: 0, indexes: [] });
  assert.deepEqual(manifest.migrations, ['20261107204719', '20261109120000']);
  const scoped = await postgresManifest(query, { schemas: ['gallabox_private'] });
  assert.deepEqual(Object.keys(scoped.tables), ['gallabox_private.inbox_record']);
  assert.deepEqual(scoped.migrations, []);
});

test('the command line rejects unknown commands and manifests from another version', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'backup-drill-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await assert.rejects(main(['explode'], {}, () => {}), /Usage/);
  const file = path.join(dir, 'm.json');
  await fs.writeFile(file, JSON.stringify({ version: 99, store: 'mongodb' }));
  await assert.rejects(main(['verify', '--manifest', file], {}, () => {}), /Unsupported manifest version 99/);
  await assert.rejects(main(['manifest', '--store', 'mongodb', '--out', file], {}, () => {}), /mongodb:\/\/ or mongodb\+srv/);
});

test('malformed thresholds are rejected instead of silently disabling the check', async (t) => {
  assert.equal(threshold({}, 'tolerance', 1), 0);
  assert.equal(threshold({ tolerance: '0.001' }, 'tolerance', 1), 0.001);
  for (const bad of ['true', '', 'abc', '-1', '2', 'NaN', 'Infinity']) {
    assert.throws(() => threshold({ tolerance: bad }, 'tolerance', 1), /--tolerance must be a number/);
  }
  assert.throws(() => threshold({ 'min-slack': 'x' }, 'min-slack'), /--min-slack must be a number/);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'backup-drill-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'm.json');
  await fs.writeFile(file, JSON.stringify({ version: 1, store: 'mongodb', collections: {} }));
  await assert.rejects(main(['verify', '--manifest', file, '--tolerance'], {}, () => {}), /--tolerance must be a number/);
  await assert.rejects(main(['verify', '--manifest', file, '--max-lag-minutes', 'soon'], {}, () => {}), /--max-lag-minutes must be a number/);
});
