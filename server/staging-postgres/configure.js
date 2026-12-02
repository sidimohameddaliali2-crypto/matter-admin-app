import { writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { hostname, userInfo } from 'node:os';
import { secret, envPath } from './cli.js';
import { STAGING_HOST } from './config.js';
try {
  if(hostname()!=='matterapp-staging' || userInfo().username!=='matter') throw new Error('Run only as matter on matterapp-staging.');
  const password=await secret('matter_staging_app database password (hidden): ');
  if(!password) throw new Error('Password is required.');
  const lines={APP_ENV:'staging',NODE_ENV:'production',PGHOST:STAGING_HOST,PGPORT:'25060',PGDATABASE:'matter_staging',PGUSER:'matter_staging_app',
    STAGING_PG_PASSWORD_BASE64:Buffer.from(password,'utf8').toString('base64'),POSTGRES_CA_FILE:'/home/matter/.postgresql/matter-staging-ca.crt',
    CLIENT_URL:'https://staging.matterapp.online',JWT_SECRET:randomBytes(48).toString('hex'),PORT:'5000',ENABLE_DRIVER_CAPTURE_INGESTION:'1'};
  await writeFile(envPath,Object.entries(lines).map(([k,v])=>k+'='+v).join('\n')+'\n',{mode:0o600,flag:'wx'});
  console.log('Created private staging runtime configuration. Password was not printed. Existing files are never overwritten.');
} catch(error) { console.error(error.code==='EEXIST'?'Configuration already exists; it was left unchanged.':error.message);process.exitCode=1; }
