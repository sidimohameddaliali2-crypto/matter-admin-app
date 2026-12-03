import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,writeFile,stat,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import {localPublicationStore} from '../services/customerServiceLocalPublicationStore.js';
import {publishDirectory} from '../services/customerServiceDirectoryWriter.js';
import {customerSourceQueries,normalizeLocalCustomerExport} from '../services/customerServiceLocalDirectorySource.js';
import {readMatterCustomerDirectory} from '../services/customerServiceMatterDirectory.js';

const [mode,reader,...rest] = process.argv.slice(2);
if (!['--check','--apply'].includes(mode) || !reader || !path.isAbsolute(reader) || rest.length) {
  console.error('Usage: node server/scripts/customerServiceSyncFromLocal.js --check|--apply /absolute/path/to/approved/mysql-readonly.py');
  process.exitCode = 2;
} else {
  process.umask(0o077);
  const store = await localPublicationStore(process.env.MATTER_DIRECTORY_SUPABASE_WORKDIR);
  const temp = await mkdtemp(path.join(os.tmpdir(),'matter-customer-directory-'));
  try {
    const sourceConfig = process.env.MATTER_DIRECTORY_API_CONFIG_PATH
      ? dotenv.parse(await readFile(process.env.MATTER_DIRECTORY_API_CONFIG_PATH)) : process.env;
    const apiEnv = {MATTER_API_BASE_URL:sourceConfig.MATTER_API_BASE_URL,
      MATTER_API_TOKEN:sourceConfig.MATTER_API_TOKEN,MATTER_API_READ_ENABLED:'true'};
    if (new URL(apiEnv.MATTER_API_BASE_URL).href.replace(/\/$/,'') !== 'https://backend-v2.matternutrition.xyz/api/v1') throw Error('Unexpected subscription source.');
    // Establish the existing destination and limit loads on the local-only source.
    await store.query('SELECT revision FROM gallabox_private.inbox_head WHERE singleton');
    const queryPath = path.join(temp,'queries.json'), resultPath = path.join(temp,'rows.json');
    await writeFile(queryPath,JSON.stringify(customerSourceQueries),{mode:0o600,flag:'wx'});
    await promisify(execFile)('python3',[reader,queryPath,resultPath],{timeout:90000,maxBuffer:4096});
    const info = await stat(resultPath);
    if (!info.isFile() || info.size > 16*1024*1024 || (info.mode & 0o077) !== 0) throw Error('Unexpected source export.');
    const mysql = normalizeLocalCustomerExport(JSON.parse(await readFile(resultPath,'utf8')));
    await rm(resultPath);
    const api = await readMatterCustomerDirectory({env:apiEnv,includeDetails:true});
    console.log(JSON.stringify(await publishDirectory({store,mysql,api,apply:mode==='--apply'})));
  } catch {
    console.error('Source sync failed. The next run must reread and reconcile both sources.');
    process.exitCode = 1;
  } finally {
    await rm(temp,{recursive:true,force:true});
  }
}
