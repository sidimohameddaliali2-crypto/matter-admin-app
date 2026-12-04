import pg from 'pg';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export function createPool(config) {
  const pool = new pg.Pool(config.pg);
  pool.on('error', error => console.error('Staging database connection failed:', error.code || 'unavailable'));
  return pool;
}
export async function assertDatabase(pool, expectedUser) {
  const { rows: [row] } = await pool.query(`SELECT current_database() AS db,current_user AS usr,
    rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls,
    EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname<>current_user AND pg_has_role(current_user,r.oid,'MEMBER')) AS inherited
    FROM pg_roles WHERE rolname=current_user`);
  if (row?.db !== 'matter_staging' || row.usr !== expectedUser) throw new Error('Wrong staging database or role.');
  if (expectedUser !== 'doadmin' && Object.entries(row).some(([k,v]) => !['db','usr'].includes(k) && v)) throw new Error('Staging runtime role has excessive privileges.');
  const { rows: [settings] } = await pool.query('SHOW synchronous_commit');
  if (settings.synchronous_commit === 'off') throw new Error('Durable commits are required.');
  if((await pool.query('SHOW fsync')).rows[0].fsync!=='on') throw new Error('Durable database storage is required.');
}
export async function migrate(pool) {
  await assertDatabase(pool,'doadmin');
  const sql = await readFile(new URL('./schema.sql',import.meta.url),'utf8');
  const hash = createHash('sha256').update(sql.replace(/\r\n/g,'\n')).digest('hex');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL synchronous_commit='on'");
    await client.query('SET LOCAL search_path=public,pg_catalog');
    await client.query('SELECT pg_advisory_xact_lock(71842,1)');
    const existing = await client.query("SELECT to_regclass('public.driver_staging_schema') AS name");
    if (existing.rows[0].name) {
      const { rows } = await client.query('SELECT version,checksum FROM public.driver_staging_schema ORDER BY version');
      if (rows.length !== 1 || rows[0].version !== 1 || rows[0].checksum !== hash) throw new Error('Unexpected staging schema version or checksum.');
    } else {
      const { rows } = await client.query("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S')");
      if (rows[0].n) throw new Error('Expected an empty staging public schema.');
      await client.query(sql);
      await client.query('INSERT INTO public.driver_staging_schema(version,checksum) VALUES(1,$1)',[hash]);
    }
    await client.query('COMMIT');
    return hash;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
export async function verifySchema(pool) {
  const sql=await readFile(new URL('./schema.sql',import.meta.url),'utf8');
  const { rows }=await pool.query('SELECT version,checksum FROM public.driver_staging_schema ORDER BY version');
  if(rows.length!==1 || rows[0].version!==1 || rows[0].checksum!==createHash('sha256').update(sql.replace(/\r\n/g,'\n')).digest('hex')) throw new Error('Apply the verified staging schema before starting.');
}
export async function transaction(pool, run, key = 'business') {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL synchronous_commit='on'");
    await client.query("SET LOCAL search_path=pg_catalog,public");
    // A single staging business writer bounds contention and gives bag/delivery/review changes one atomic order.
    await client.query('SELECT pg_advisory_xact_lock(71842,hashtext($1))',[key]);
    const value=await run(client);
    await client.query('COMMIT');
    return value;
  } catch(error) { await client.query('ROLLBACK').catch(()=>{}); throw error; }
  finally { client.release(); }
}
