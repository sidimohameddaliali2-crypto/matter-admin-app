import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {stagingConfig} from '../config.js';
import {createPool,assertDatabase,migrate} from '../database.js';

test('staging sessions override asynchronous defaults without changing other connections',{skip:!process.env.PGTESTPORT},async()=>{
  const port=Number(process.env.PGTESTPORT);
  assert.ok(Number.isSafeInteger(port)&&port>0&&port<65536);
  // Deliberately fixed loopback/fixture credentials; never inherit cloud settings.
  const connection={host:'127.0.0.1',port,database:'matter_staging',connectionTimeoutMillis:5000};
  const admin=new pg.Pool({...connection,user:'doadmin',password:'local_fixture_only_7c36',max:1,options:'-c synchronous_commit=on'});
  const pools=[];let original,changed=false;
  try {
    assert.deepEqual((await admin.query('SELECT current_database() AS db,current_user AS usr')).rows[0],{db:'matter_staging',usr:'doadmin'});
    await admin.query("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='matter_staging_app') THEN CREATE ROLE matter_staging_app LOGIN PASSWORD 'fixture_app_only_7c36'; END IF; END $$;");
    original=(await admin.query("SELECT split_part(value,'=',2) AS value FROM pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) AS value WHERE s.setdatabase=(SELECT oid FROM pg_database WHERE datname='matter_staging') AND s.setrole=0 AND value LIKE 'synchronous_commit=%'")).rows[0]?.value;
    // This changes only the disposable fixture, to reproduce the reported default.
    await admin.query('ALTER DATABASE matter_staging SET synchronous_commit=off');changed=true;
    const defaults=new pg.Pool({...connection,user:'matter_staging_app',password:'fixture_app_only_7c36',max:1});pools.push(defaults);
    assert.equal((await defaults.query('SHOW synchronous_commit')).rows[0].synchronous_commit,'off');
    await assert.rejects(()=>assertDatabase(defaults,'matter_staging_app'),/Durable commits/);
    for(const migration of [false,true]) {
      const user=migration?'doadmin':'matter_staging_app';
      const config=stagingConfig({APP_ENV:'staging',STAGING_LOCAL_FIXTURE:'1',PGHOST:'127.0.0.1',PGPORT:String(port),PGDATABASE:'matter_staging',PGUSER:user,
        PGPASSWORD:migration?'local_fixture_only_7c36':'fixture_app_only_7c36',JWT_SECRET:'durability_fixture_'.repeat(3),CLIENT_URL:'http://127.0.0.1'},{migration});
      const pool=createPool(config);pools.push(pool);
      const clients=await Promise.all(Array.from({length:3},()=>pool.connect()));
      try {for(const client of clients) assert.equal((await client.query('SHOW synchronous_commit')).rows[0].synchronous_commit,'on');}
      finally {clients.forEach(client=>client.release());}
      await assertDatabase(pool,user);
      if(migration) await migrate(pool);
    }
    // A fresh unrelated connection still sees the original asynchronous fixture default.
    await defaults.end();pools.splice(pools.indexOf(defaults),1);
    const unchanged=new pg.Pool({...connection,user:'matter_staging_app',password:'fixture_app_only_7c36',max:1});pools.push(unchanged);
    assert.equal((await unchanged.query('SHOW synchronous_commit')).rows[0].synchronous_commit,'off');
  }finally{
    try {
      if(changed) {
        if(original) {
          assert.ok(['off','on','local','remote_write','remote_apply'].includes(original));
          await admin.query(`ALTER DATABASE matter_staging SET synchronous_commit='${original}'`);
        }else await admin.query('ALTER DATABASE matter_staging RESET synchronous_commit');
      }
    }finally{await Promise.allSettled(pools.map(pool=>pool.end()));await admin.end();}
  }
});
