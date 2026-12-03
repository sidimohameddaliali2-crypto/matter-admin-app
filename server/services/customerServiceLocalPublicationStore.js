import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {cloudSqlText as lit} from './customerServiceCloudStore.js';

const project = 'trhhjfgfmxofxhnzocks';
export async function localPublicationStore(workdir) {
  if (!workdir || !path.isAbsolute(workdir) || (await readFile(path.join(workdir,'supabase/.temp/project-ref'),'utf8')).trim() !== project)
    throw Error('The native Supabase CLI must be linked to Matter’s reporting project.');
  async function query(sql) {
    const temp = await mkdtemp(path.join(os.tmpdir(),'matter-directory-sql-'));
    try {
      const file = path.join(temp,'query.sql');
      await writeFile(file,sql,{flag:'wx',mode:0o600});
      const {stdout} = await promisify(execFile)('supabase',['db','query','--linked','--workdir',workdir,'-o','json','--file',file],
        {timeout:90000,maxBuffer:24*1024*1024});
      const result = JSON.parse(stdout);
      if (!Array.isArray(result.rows)) throw Error();
      return result.rows.length ? Object.values(result.rows[0])[0] : null;
    } catch {
      throw Error('The direct Supabase query did not return a verified result.');
    } finally {
      await rm(temp,{recursive:true,force:true});
    }
  }
  return {
    query,
    async archivePage(kind,cursor,size) {
      if (kind !== 'servicecustomers' || !Number.isInteger(size) || size < 1 || size > 500) throw Error('Unexpected archive request.');
      return query(`SELECT COALESCE(json_agg(r),'[]') FROM (SELECT kind,id,payload,sha256 FROM gallabox_private.inbox_record
        WHERE kind='servicecustomers' AND id>${lit(cursor)} ORDER BY id LIMIT ${size}) r`);
    },
    async stage(run,rows) {
      await query(`INSERT INTO gallabox_private.inbox_staging(run_id,kind,id,body,payload,sha256)
        SELECT ${lit(run)},kind,id,body,payload,sha256 FROM jsonb_to_recordset(${lit(JSON.stringify(rows))}::jsonb)
        AS x(kind text,id text,body jsonb,payload text,sha256 text)`);
    }
  };
}
