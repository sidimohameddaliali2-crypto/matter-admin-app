import { readFileSync } from 'node:fs';

const TLS_URL_PARAMS = ['ssl', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat'];
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function isLocal(url) {
  const socketHost = url.searchParams.get('host');
  if (socketHost) return socketHost.startsWith('/');
  return LOCAL_HOSTS.has(url.hostname);
}

export function postgresConnectionConfig({ url, caFile, label = 'MATTER_DATABASE_URL', readFile = readFileSync } = {}) {
  if (typeof url !== 'string' || !/^postgres(?:ql)?:\/\//.test(url)) {
    throw new Error(`${label} must be a postgres:// connection string.`);
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${label} is not a valid connection string.`);
  }
  for (const key of parsed.searchParams.keys()) {
    if (TLS_URL_PARAMS.includes(key.toLowerCase())) {
      throw new Error(`${label} must not carry TLS settings; give the CA certificate file separately.`);
    }
  }
  let ssl;
  if (caFile) {
    ssl = { ca: readFile(caFile, 'utf8'), rejectUnauthorized: true };
  } else if (isLocal(parsed)) {
    ssl = false;
  } else {
    throw new Error(`A CA certificate file is required for the remote database in ${label}.`);
  }
  return { connectionString: url, ssl };
}

export function appDatabaseConfig(env = process.env, options = {}) {
  const max = Number(env.MATTER_DATABASE_POOL_MAX || 10);
  if (!Number.isInteger(max) || max < 1 || max > 50) {
    throw new Error('MATTER_DATABASE_POOL_MAX must be a whole number from 1 to 50.');
  }
  return {
    ...postgresConnectionConfig({ url: env.MATTER_DATABASE_URL, caFile: env.MATTER_DATABASE_CA_FILE, ...options }),
    max,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000,
    statement_timeout: 30000,
    query_timeout: 35000,
    application_name: 'matter_admin_server',
  };
}
