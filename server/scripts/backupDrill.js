import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MANIFEST_VERSION = 1;
const internalSchemas = ['pg_catalog', 'information_schema', 'pg_toast', 'extensions', 'graphql', 'graphql_public',
  'realtime', 'net', 'pgsodium', 'pgsodium_masks', 'vault', 'supabase_functions', '_realtime', 'pgbouncer', 'cron', '_analytics'];

const quoteIdent = (name) => `"${String(name).replace(/"/g, '""')}"`;
const timeOf = (value) => (value instanceof Date ? value.toISOString() : value ? new Date(value).toISOString() : null);

export async function mongoManifest(db, { exact = false } = {}) {
  const collections = {};
  const infos = await db.listCollections({}, { nameOnly: false }).toArray();
  for (const info of infos.filter((item) => item.type !== 'view' && !item.name.startsWith('system.')).sort((a, b) => a.name.localeCompare(b.name))) {
    const collection = db.collection(info.name);
    const count = exact ? await collection.countDocuments({}) : await collection.estimatedDocumentCount();
    const indexes = (await collection.indexes()).map((index) => index.name).sort();
    const newest = await collection.find({}, { projection: { _id: 1 } }).sort({ _id: -1 }).limit(1).next();
    const newestId = newest?._id && typeof newest._id.getTimestamp === 'function' ? newest._id.getTimestamp() : null;
    collections[info.name] = { count, indexes, newestIdTime: timeOf(newestId) };
  }
  return { store: 'mongodb', database: db.databaseName, collections };
}

export async function postgresManifest(query, { schemas } = {}) {
  const tableRows = await query(`SELECT table_schema, table_name FROM information_schema.tables
    WHERE table_type = 'BASE TABLE' AND table_schema <> ALL($1::text[]) AND table_schema NOT LIKE 'pg_temp%'
    ORDER BY table_schema, table_name`, [internalSchemas]);
  const indexRows = await query(`SELECT schemaname, tablename, indexname FROM pg_indexes
    WHERE schemaname <> ALL($1::text[]) ORDER BY indexname`, [internalSchemas]);
  const tables = {};
  for (const row of tableRows) {
    if (schemas && !schemas.includes(row.table_schema)) continue;
    const key = `${row.table_schema}.${row.table_name}`;
    const [{ count }] = await query(`SELECT count(*)::bigint AS count FROM ${quoteIdent(row.table_schema)}.${quoteIdent(row.table_name)}`);
    tables[key] = { count: Number(count), indexes: [] };
  }
  for (const row of indexRows) tables[`${row.schemaname}.${row.tablename}`]?.indexes.push(row.indexname);
  for (const table of Object.values(tables)) table.indexes.sort();
  let migrations = [];
  if (tables['supabase_migrations.schema_migrations']) {
    migrations = (await query('SELECT version FROM supabase_migrations.schema_migrations ORDER BY version')).map((row) => String(row.version));
  }
  return { store: 'postgres', tables, migrations };
}

export function compareManifests(source, restored, { tolerance = 0.001, minSlack = 0, maxLagMinutes = 0 } = {}) {
  const failures = [];
  const warnings = [];
  const [sourceItems, restoredItems, unit] = source.store === 'mongodb'
    ? [source.collections, restored.collections, 'collection']
    : [source.tables, restored.tables, 'table'];
  for (const [name, expected] of Object.entries(sourceItems || {})) {
    const actual = restoredItems?.[name];
    if (!actual) {
      failures.push(`${unit} ${name} is missing from the restore`);
      continue;
    }
    const slack = Math.max(minSlack, Math.floor(expected.count * tolerance));
    if (Math.abs(actual.count - expected.count) > slack) {
      failures.push(`${unit} ${name} has ${actual.count} rows, expected ${expected.count} (allowed difference ${slack})`);
    } else if (actual.count !== expected.count) {
      warnings.push(`${unit} ${name} has ${actual.count} rows, source had ${expected.count}`);
    }
    const missingIndexes = expected.indexes.filter((index) => !actual.indexes.includes(index));
    if (missingIndexes.length) failures.push(`${unit} ${name} is missing indexes: ${missingIndexes.join(', ')}`);
    if (expected.newestIdTime) {
      const lagMinutes = actual.newestIdTime ? (Date.parse(expected.newestIdTime) - Date.parse(actual.newestIdTime)) / 60000 : Infinity;
      if (lagMinutes > maxLagMinutes) failures.push(`${unit} ${name} newest record is ${Number.isFinite(lagMinutes) ? Math.round(lagMinutes) + ' minutes' : 'missing'} behind the source`);
    }
  }
  for (const name of Object.keys(restoredItems || {})) {
    if (!sourceItems?.[name]) warnings.push(`${unit} ${name} exists only in the restore`);
  }
  const missingMigrations = (source.migrations || []).filter((version) => !(restored.migrations || []).includes(version));
  if (missingMigrations.length) failures.push(`migrations missing from the restore: ${missingMigrations.join(', ')}`);
  return { ok: failures.length === 0, failures, warnings };
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (!arg.startsWith('--')) throw new Error(`Unexpected argument: ${arg}`);
    const [key, inline] = arg.slice(2).split('=', 2);
    options[key] = inline ?? (rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[(i += 1)] : 'true');
  }
  return { command, options };
}

export function threshold(options, name, max = Infinity) {
  if (options[name] === undefined) return 0;
  const value = Number(options[name]);
  if (options[name] === '' || options[name] === 'true' || !Number.isFinite(value) || value < 0 || value > max) {
    throw new Error(`--${name} must be a number from 0 to ${max}`);
  }
  return value;
}

async function withMongo(uri, database, work) {
  if (!/^mongodb(\+srv)?:\/\//.test(uri || '')) throw new Error('A mongodb:// or mongodb+srv:// URI is required.');
  const { default: mongoose } = await import('mongoose');
  const client = new mongoose.mongo.MongoClient(uri, { readPreference: 'secondaryPreferred', serverSelectionTimeoutMS: 15000 });
  await client.connect();
  try {
    return await work(client.db(database || undefined));
  } finally {
    await client.close();
  }
}

async function withPostgres(url, work) {
  if (!/^postgres(ql)?:\/\//.test(url || '')) throw new Error('A postgres:// URL is required.');
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: url, statement_timeout: 120000 });
  await client.connect();
  try {
    await client.query('SET default_transaction_read_only = on');
    return await work(async (sql, params) => (await client.query(sql, params)).rows);
  } finally {
    await client.end();
  }
}

async function readManifest(store, options, env) {
  if (store === 'mongodb') {
    return withMongo(options.uri ? env[options.uri] : env.MONGODB_URI, options.db, (db) => mongoManifest(db, { exact: options.exact === 'true' }));
  }
  if (store === 'postgres') {
    const schemas = options.schemas ? options.schemas.split(',').map((item) => item.trim()).filter(Boolean) : undefined;
    return withPostgres(options.url ? env[options.url] : env.SUPABASE_DB_URL, (query) => postgresManifest(query, { schemas }));
  }
  throw new Error('--store must be mongodb or postgres');
}

export async function main(argv = process.argv.slice(2), env = process.env, log = console.log) {
  const { command, options } = parseArgs(argv);
  if (command === 'manifest') {
    if (!options.out) throw new Error('--out <file> is required');
    const manifest = { version: MANIFEST_VERSION, takenAt: new Date().toISOString(), ...(await readManifest(options.store, options, env)) };
    await fs.writeFile(options.out, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
    const items = manifest.collections || manifest.tables;
    log(JSON.stringify({ wrote: options.out, store: manifest.store, items: Object.keys(items).length }));
    return 0;
  }
  if (command === 'verify') {
    if (!options.manifest) throw new Error('--manifest <file> is required');
    for (const [name, max] of [['tolerance', 1], ['min-slack'], ['max-lag-minutes']]) threshold(options, name, max);
    const source = JSON.parse(await fs.readFile(options.manifest, 'utf8'));
    if (source.version !== MANIFEST_VERSION) throw new Error(`Unsupported manifest version ${source.version}`);
    const restored = await readManifest(source.store, options, env);
    const result = compareManifests(source, restored, {
      tolerance: threshold(options, 'tolerance', 1),
      minSlack: threshold(options, 'min-slack'),
      maxLagMinutes: threshold(options, 'max-lag-minutes'),
    });
    const items = Object.keys(restored.collections || restored.tables).length;
    log(JSON.stringify({ store: source.store, manifestTakenAt: source.takenAt, restoredItems: items, ...result }, null, 2));
    return result.ok ? 0 : 1;
  }
  throw new Error('Usage: backupDrill.js <manifest|verify> --store mongodb|postgres [--uri ENV_NAME | --url ENV_NAME] [--db name] --out|--manifest file');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }, (error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
