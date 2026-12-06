import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { closePool, getPool, query, withTransaction } from './pg.js';
import { createDatabase, skipWithoutPostgres } from './testDatabase.js';

let db;

before(async () => {
  if (skipWithoutPostgres) return;
  db = await createDatabase('pg_layer_test');
  await db.client.query('CREATE TABLE notes (id int PRIMARY KEY, body text NOT NULL, due date)');
  getPool({ MATTER_DATABASE_URL: db.url });
});

after(async () => {
  if (skipWithoutPostgres) return;
  await closePool();
  await db.drop();
});

test('a transaction commits all of its writes', { skip: skipWithoutPostgres }, async () => {
  await withTransaction(async (client) => {
    await client.query("INSERT INTO notes VALUES (1, 'a', '2026-12-06')");
    await client.query("INSERT INTO notes VALUES (2, 'b', NULL)");
  });
  assert.equal((await query('SELECT count(*)::int AS n FROM notes')).rows[0].n, 2);
});

test('a failed transaction keeps none of its writes and returns the connection', { skip: skipWithoutPostgres }, async () => {
  await assert.rejects(withTransaction(async (client) => {
    await client.query("INSERT INTO notes VALUES (3, 'c', NULL)");
    await client.query("INSERT INTO notes VALUES (1, 'duplicate', NULL)");
  }), /duplicate key/);
  assert.equal((await query('SELECT count(*)::int AS n FROM notes WHERE id = 3')).rows[0].n, 0);
  assert.equal(getPool().idleCount, getPool().totalCount);
});

test('business dates come back as plain strings, not shifted by the server time zone', { skip: skipWithoutPostgres }, async () => {
  assert.equal((await query('SELECT due FROM notes WHERE id = 1')).rows[0].due, '2026-12-06');
});
