import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { postgresConnectionConfig } from '../../config/postgresConnection.js';
import { migrationStatus } from '../migrate.js';
import { LOAD_DEFINITIONS } from './definitions.js';

const BATCH = 1000;
const ident = (name) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`Unexpected table name: ${name}`);
  return `"${name}"`;
};
const readSql = (name) => readFile(new URL(`./${name}`, import.meta.url), 'utf8');

async function scalar(client, sql) {
  const { rows } = await client.query({ text: sql, rowMode: 'array' });
  return String(rows[0][0]);
}

async function assertTargetReady(target, definition) {
  const status = await migrationStatus(target);
  if (!status.tracked) throw new Error('Target has no schema_migrations. Run db/migrate.js on it first.');
  if (status.pending.length || status.changed.length || status.missing.length) {
    throw new Error(`Target migrations are not current: ${JSON.stringify(status)}`);
  }
  for (const table of definition.tables) {
    const count = await scalar(target, `SELECT count(*) FROM ${ident(table)}`);
    if (count !== '0') throw new Error(`Target table ${table} already has ${count} rows. Load into an empty database.`);
  }
}

async function copyRaw(source, target, collection, log) {
  await target.query(`DROP TABLE IF EXISTS mongo_raw.${ident(collection)}`);
  await target.query(`CREATE TABLE mongo_raw.${ident(collection)} (id text PRIMARY KEY, doc jsonb NOT NULL)`);
  let after = '';
  let copied = 0;
  for (;;) {
    const { rows } = await source.query(
      `SELECT id, doc::text AS doc FROM public.${ident(collection)} WHERE id > $1 ORDER BY id LIMIT ${BATCH}`,
      [after],
    );
    if (!rows.length) break;
    await target.query(
      `INSERT INTO mongo_raw.${ident(collection)} (id, doc) SELECT * FROM unnest($1::text[], $2::jsonb[])`,
      [rows.map((row) => row.id), rows.map((row) => row.doc)],
    );
    copied += rows.length;
    after = rows[rows.length - 1].id;
  }
  const sourceCount = await scalar(source, `SELECT count(*) FROM public.${ident(collection)}`);
  if (String(copied) !== sourceCount) {
    throw new Error(`Copied ${copied} of ${sourceCount} rows from ${collection}; the source changed during the copy.`);
  }
  log(`Copied ${collection}: ${copied}`);
  return copied;
}

export async function loadModule({ source, target, module, log = () => {} }) {
  const definition = LOAD_DEFINITIONS[module];
  if (!definition) throw new Error(`Unknown load module: ${module}. Known: ${Object.keys(LOAD_DEFINITIONS).join(', ')}`);
  await assertTargetReady(target, definition);
  await target.query(await readSql('ejson.sql'));
  const copied = {};
  for (const collection of definition.collections) {
    copied[collection] = await copyRaw(source, target, collection, log);
  }
  const transform = await readSql(definition.sqlFile);
  const checks = [];
  const notes = [];
  await target.query('BEGIN');
  try {
    if (definition.prepare) await definition.prepare(target);
    await target.query(transform);
    for (const check of definition.checks) {
      const expected = await scalar(target, check.source);
      const actual = await scalar(target, check.target);
      checks.push({ name: check.name, expected, actual, ok: Number(expected) === Number(actual) });
    }
    for (const note of definition.notes || []) {
      notes.push({ name: note.name, count: await scalar(target, note.sql) });
    }
    const failed = checks.filter((check) => !check.ok);
    if (failed.length) {
      throw new Error(`Checks failed, nothing was loaded: ${failed.map((c) => `${c.name} expected ${c.expected} got ${c.actual}`).join('; ')}`);
    }
    await target.query('COMMIT');
  } catch (error) {
    await target.query('ROLLBACK');
    throw error;
  }
  return { module, copied, checks, notes };
}

function describe(config) {
  const url = new URL(config.connectionString);
  const host = url.searchParams.get('host') || url.hostname || 'local socket';
  return `${host}:${url.port || '5432'} / ${decodeURIComponent(url.pathname.slice(1))}`;
}

async function main(argv, env) {
  const module = argv.find((arg) => !arg.startsWith('--'));
  if (!module) throw new Error(`Usage: node db/load/load.js <module> --yes  (modules: ${Object.keys(LOAD_DEFINITIONS).join(', ')})`);
  const sourceConfig = postgresConnectionConfig({ url: env.LOAD_SOURCE_URL, caFile: env.LOAD_CA_FILE, label: 'LOAD_SOURCE_URL' });
  const targetConfig = postgresConnectionConfig({ url: env.LOAD_TARGET_URL, caFile: env.LOAD_CA_FILE, label: 'LOAD_TARGET_URL' });
  if (describe(sourceConfig) === describe(targetConfig)) throw new Error('Source and target must be different databases.');
  console.log(`Source (raw Mongo copy, read only): ${describe(sourceConfig)}`);
  console.log(`Target (written): ${describe(targetConfig)}`);
  if (!argv.includes('--yes')) {
    console.log('Dry run. Add --yes to load.');
    return;
  }
  const source = new pg.Client({ ...sourceConfig, application_name: 'matter_load_source' });
  const target = new pg.Client({ ...targetConfig, application_name: 'matter_load_target' });
  try {
    await source.connect();
    await target.connect();
    await source.query('SET default_transaction_read_only = on');
    const report = await loadModule({ source, target, module, log: (line) => console.log(line) });
    console.table(report.checks);
    if (report.notes.length) console.table(report.notes);
    console.log(`Loaded ${module}.`);
  } finally {
    await Promise.allSettled([source.end(), target.end()]);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2), process.env).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
