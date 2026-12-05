import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { postgresConnectionConfig } from '../config/postgresConnection.js';

export const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url));
const FILE_PATTERN = /^(\d{14})_[a-z0-9_]+\.sql$/;
const LOCK_KEY = 7310452001;

export async function readMigrations(dir = MIGRATIONS_DIR) {
  const names = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
  const bad = names.filter((name) => !FILE_PATTERN.test(name));
  if (bad.length) throw new Error(`Migration files must be named <14-digit timestamp>_<name>.sql: ${bad.join(', ')}`);
  return Promise.all(names.map(async (name) => {
    const sql = await readFile(path.join(dir, name), 'utf8');
    return { version: name.replace(/\.sql$/, ''), sql, checksum: createHash('sha256').update(sql).digest('hex') };
  }));
}

async function trackingState(client) {
  const { rows: [{ tracked, other }] } = await client.query(`
    SELECT to_regclass('public.schema_migrations') IS NOT NULL AS tracked,
           count(*) FILTER (WHERE tablename <> 'schema_migrations')::int AS other
    FROM pg_tables WHERE schemaname = 'public'`);
  return { tracked, other };
}

async function appliedVersions(client) {
  const { rows } = await client.query('SELECT version, checksum FROM schema_migrations ORDER BY version');
  return new Map(rows.map((row) => [row.version, row.checksum]));
}

export async function migrationStatus(client, { dir = MIGRATIONS_DIR } = {}) {
  const migrations = await readMigrations(dir);
  const { tracked } = await trackingState(client);
  const applied = tracked ? await appliedVersions(client) : new Map();
  const known = new Set(migrations.map((m) => m.version));
  const changed = migrations.filter((m) => applied.has(m.version) && applied.get(m.version) !== m.checksum).map((m) => m.version);
  const missing = [...applied.keys()].filter((version) => !known.has(version));
  const pending = migrations.filter((m) => !applied.has(m.version)).map((m) => m.version);
  return { tracked, applied: [...applied.keys()], pending, changed, missing };
}

export async function migrate(client, { dir = MIGRATIONS_DIR, log = () => {} } = {}) {
  const migrations = await readMigrations(dir);
  await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
  try {
    const { tracked, other } = await trackingState(client);
    if (!tracked && other > 0) {
      throw new Error('Refusing to migrate: this database already has tables but no schema_migrations. Use an empty database.');
    }
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version    text PRIMARY KEY,
      checksum   text NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const applied = await appliedVersions(client);
    const known = new Set(migrations.map((m) => m.version));
    const missing = [...applied.keys()].filter((version) => !known.has(version));
    if (missing.length) throw new Error(`Applied migrations are missing from the repository: ${missing.join(', ')}`);
    const changed = migrations.filter((m) => applied.has(m.version) && applied.get(m.version) !== m.checksum);
    if (changed.length) {
      throw new Error(`Applied migrations were edited: ${changed.map((m) => m.version).join(', ')}. Add a new migration instead.`);
    }
    const done = [];
    for (const migration of migrations) {
      if (applied.has(migration.version)) continue;
      log(`Applying ${migration.version}`);
      try {
        await client.query('BEGIN');
        await client.query(migration.sql);
        await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [migration.version, migration.checksum]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${migration.version} failed and was rolled back: ${error.message}`, { cause: error });
      }
      done.push(migration.version);
    }
    return done;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
  }
}

async function main(argv, env) {
  const statusOnly = argv.includes('--status');
  const config = postgresConnectionConfig({ url: env.MATTER_DATABASE_URL, caFile: env.MATTER_DATABASE_CA_FILE });
  const target = new URL(config.connectionString);
  const client = new pg.Client({ ...config, application_name: 'matter_migrate' });
  await client.connect();
  try {
    console.log(`Database: ${target.hostname || 'local socket'} / ${target.pathname.slice(1)}`);
    if (statusOnly) {
      const status = await migrationStatus(client);
      console.log(JSON.stringify(status, null, 2));
      if (status.changed.length || status.missing.length) process.exitCode = 1;
      return;
    }
    const done = await migrate(client, { log: (line) => console.log(line) });
    console.log(done.length ? `Applied ${done.length} migration(s).` : 'Already up to date.');
  } finally {
    await client.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2), process.env).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
