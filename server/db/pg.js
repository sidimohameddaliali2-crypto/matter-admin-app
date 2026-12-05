import pg from 'pg';
import { appDatabaseConfig } from '../config/postgresConnection.js';

const DATE_OID = 1082;
const types = {
  getTypeParser(oid, format) {
    if (oid === DATE_OID && format !== 'binary') return (value) => value;
    return pg.types.getTypeParser(oid, format);
  },
};

let pool = null;

export function getPool(env = process.env) {
  if (!pool) {
    pool = new pg.Pool({ ...appDatabaseConfig(env), types });
    pool.on('error', (error) => {
      console.error('[postgres] idle client error:', error.message);
    });
  }
  return pool;
}

export function query(text, params) {
  return getPool().query(text, params);
}

export async function withTransaction(work, { pool: target = getPool() } = {}) {
  const client = await target.connect();
  let broken = null;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      broken = rollbackError;
    }
    throw error;
  } finally {
    client.release(broken || undefined);
  }
}

export async function closePool() {
  if (!pool) return;
  const closing = pool;
  pool = null;
  await closing.end();
}
