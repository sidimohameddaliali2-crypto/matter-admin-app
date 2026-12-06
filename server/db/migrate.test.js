import assert from 'node:assert/strict';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { MIGRATIONS_DIR, migrate, migrationStatus, readMigrations } from './migrate.js';
import { createDatabase, skipWithoutPostgres } from './testDatabase.js';

let db;
let dir;

beforeEach(async () => {
  if (skipWithoutPostgres) return;
  db = await createDatabase('migrate_test');
  dir = await mkdtemp(path.join(tmpdir(), 'migrations-'));
  await cp(MIGRATIONS_DIR, dir, { recursive: true });
});

afterEach(async () => {
  if (skipWithoutPostgres) return;
  await db.drop();
  await rm(dir, { recursive: true, force: true });
});

test('applies every migration once and records it', { skip: skipWithoutPostgres }, async () => {
  const all = (await readMigrations(dir)).map((m) => m.version);
  assert.deepEqual(await migrate(db.client, { dir }), all);
  assert.deepEqual(await migrate(db.client, { dir }), []);
  const status = await migrationStatus(db.client, { dir });
  assert.deepEqual(status, { tracked: true, applied: all, pending: [], changed: [], missing: [] });
});

test('refuses a migration that was edited after it was applied', { skip: skipWithoutPostgres }, async () => {
  await migrate(db.client, { dir });
  const [first] = await readMigrations(dir);
  await writeFile(path.join(dir, `${first.version}.sql`), `${first.sql}\nSELECT 1;\n`);
  await assert.rejects(migrate(db.client, { dir }), /were edited/);
});

test('rolls back a failing migration and records nothing for it', { skip: skipWithoutPostgres }, async () => {
  await migrate(db.client, { dir });
  await writeFile(path.join(dir, '29991231000000_broken.sql'), 'CREATE TABLE half_done (id int);\nSELECT no_such_column FROM users;\n');
  await assert.rejects(migrate(db.client, { dir }), /29991231000000_broken failed and was rolled back/);
  const { rows } = await db.client.query("SELECT to_regclass('public.half_done') AS t");
  assert.equal(rows[0].t, null);
  assert.deepEqual((await migrationStatus(db.client, { dir })).pending, ['29991231000000_broken']);
});

test('refuses a database that already has tables but no tracking', { skip: skipWithoutPostgres }, async () => {
  await db.client.query('CREATE TABLE users (id text PRIMARY KEY, doc jsonb)');
  await assert.rejects(migrate(db.client, { dir }), /no schema_migrations/);
});

test('rejects badly named migration files', { skip: skipWithoutPostgres }, async () => {
  await writeFile(path.join(dir, 'add_things.sql'), 'SELECT 1;');
  await assert.rejects(readMigrations(dir), /must be named/);
});
