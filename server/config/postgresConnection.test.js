import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appDatabaseConfig, postgresConnectionConfig } from './postgresConnection.js';
import { postgresModules, usesPostgres } from '../db/modules.js';

const remote = 'postgresql://app:secret@db-postgresql-fra1-00000-do-user-0.example.com:25060/matter';
const readFile = (file) => `CA from ${file}`;

test('remote databases require a CA file and verify the certificate', () => {
  assert.throws(() => postgresConnectionConfig({ url: remote }), /CA certificate file is required/);
  const config = postgresConnectionConfig({ url: remote, caFile: '/etc/ca.crt', readFile });
  assert.deepEqual(config.ssl, { ca: 'CA from /etc/ca.crt', rejectUnauthorized: true });
});

test('TLS settings in the URL are refused because they would replace the verified settings', () => {
  for (const param of ['sslmode=require', 'sslmode=no-verify', 'ssl=false', 'sslrootcert=/x', 'uselibpqcompat=true']) {
    assert.throws(() => postgresConnectionConfig({ url: `${remote}?${param}`, caFile: '/ca', readFile }), /must not carry TLS/);
  }
});

test('local databases may run without TLS', () => {
  assert.equal(postgresConnectionConfig({ url: 'postgresql://postgres@localhost:5432/scratch' }).ssl, false);
  assert.equal(postgresConnectionConfig({ url: 'postgresql://postgres@localhost/scratch?host=/tmp/pg' }).ssl, false);
});

test('non-Postgres or missing URLs are refused', () => {
  assert.throws(() => postgresConnectionConfig({ url: undefined }), /MATTER_DATABASE_URL must be a postgres/);
  assert.throws(() => postgresConnectionConfig({ url: 'mongodb://x/y', label: 'LOAD_SOURCE_URL' }), /LOAD_SOURCE_URL/);
});

test('app pool size is bounded', () => {
  const env = { MATTER_DATABASE_URL: 'postgresql://postgres@localhost/matter', MATTER_DATABASE_POOL_MAX: '500' };
  assert.throws(() => appDatabaseConfig(env), /POOL_MAX/);
  assert.equal(appDatabaseConfig({ ...env, MATTER_DATABASE_POOL_MAX: '5' }).max, 5);
});

test('PG_MODULES switches modules on by name and rejects typos', () => {
  assert.equal(usesPostgres('people-fleet', {}), false);
  assert.equal(usesPostgres('people-fleet', { PG_MODULES: ' people-fleet ' }), true);
  assert.deepEqual([...postgresModules({ PG_MODULES: '' })], []);
  assert.throws(() => postgresModules({ PG_MODULES: 'people-flet' }), /unknown modules: people-flet/);
  assert.throws(() => usesPostgres('deliveries', {}), /Unknown Postgres module/);
});
