import { readFileSync } from 'node:fs';

export const STAGING_HOST = 'matter-database-do-user-28348199-0.f.db.ondigitalocean.com';
export function stagingConfig(env = process.env, { migration = false } = {}) {
  if (env.APP_ENV !== 'staging') throw new Error('APP_ENV must be staging.');
  const fixture = env.STAGING_LOCAL_FIXTURE === '1';
  const local = ['127.0.0.1', 'localhost', 'pg-test'].includes(env.PGHOST);
  if (env.PGDATABASE !== 'matter_staging') throw new Error('PGDATABASE must be matter_staging.');
  if (fixture ? !local : env.PGHOST !== STAGING_HOST) throw new Error('Unapproved staging database host.');
  if (env.PGUSER !== (migration ? 'doadmin' : 'matter_staging_app')) throw new Error('Use the dedicated staging database role.');
  if (env.PGPASSWORD && env.STAGING_PG_PASSWORD_BASE64) throw new Error('Use one staging password setting.');
  const password=env.STAGING_PG_PASSWORD_BASE64 ? Buffer.from(env.STAGING_PG_PASSWORD_BASE64,'base64').toString('utf8') : env.PGPASSWORD;
  if (!password) throw new Error('A staging database password is required.');
  if (env.MONGODB_URI || env.DATABASE_URL || env.PGSERVICE || env.PGSERVICEFILE || env.PGOPTIONS || env.PGHOSTADDR) throw new Error('Remove alternate database connection settings.');
  const forbidden = Object.keys(env).filter(key => env[key] && /^(SPACES_|SLACK_|GALLABOX_|MATTER_API_|SUPY_|XERO_|TRUCKOOM_|BREVO_|SMTP_|GOOGLE_|FILEMAKER_|ATHLEAT_|SHOPIFY_|CUSTOMER_SERVICE_|REDIS_URL$)/.test(key));
  if (forbidden.length) throw new Error('Remove external integration credentials from staging.');
  if (!fixture && env.CLIENT_URL !== 'https://staging.matterapp.online') throw new Error('CLIENT_URL must select the staging origin.');
  if (fixture && env.CLIENT_URL && !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::[0-9]+)?$/.test(env.CLIENT_URL)) throw new Error('Local fixtures require a loopback origin.');
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) throw new Error('A separate staging JWT_SECRET of at least 32 characters is required.');
  const port = Number(env.PORT || 5000), pgPort = Number(env.PGPORT || (fixture ? 5432 : 25060));
  for (const value of [port, pgPort]) if (!Number.isSafeInteger(value) || value < 1 || value > 65535) throw new Error('Invalid port.');
  if (!fixture && pgPort !== 25060) throw new Error('Unexpected staging database port.');
  const ssl = fixture ? false : { ca: readFileSync(env.POSTGRES_CA_FILE || '', 'utf8'), rejectUnauthorized: true };
  return { fixture, origin: env.CLIENT_URL || 'http://127.0.0.1', port, jwtSecret: env.JWT_SECRET,
    captureEnabled: env.ENABLE_DRIVER_CAPTURE_INGESTION === '1', pg: {
      host: env.PGHOST, port: pgPort, database: env.PGDATABASE, user: env.PGUSER, password,
      ssl, max: 5, connectionTimeoutMillis: 5000, statement_timeout: 15000, query_timeout: 20000,
      // Session-only: do not inherit asynchronous defaults from the shared cluster/role.
      options:'-c synchronous_commit=on -c search_path=pg_catalog,public -c lock_timeout=5000 -c idle_in_transaction_session_timeout=15000',
      application_name: 'matter-driver-staging', allowExitOnIdle: true,
    } };
}
