import { loadEnvironment,secret } from './cli.js';
import { stagingConfig } from './config.js';
import { createPool,migrate } from './database.js';
loadEnvironment();
let pool;
try {
  const env={...process.env,PGUSER:'doadmin',PGPASSWORD:await secret('doadmin password for staging schema only (hidden): ')};
  delete env.STAGING_PG_PASSWORD_BASE64;
  pool=createPool(stagingConfig(env,{migration:true}));
  const checksum=await migrate(pool);
  console.log('Verified PostgreSQL staging schema version 1:',checksum);
} catch(error) { console.error('Staging migration failed:',error.code||error.message);process.exitCode=1; }
finally { await pool?.end(); }
