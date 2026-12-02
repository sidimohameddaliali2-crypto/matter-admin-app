// Startup/realtime smoke check for the disposable fixture, separate from the resettable suite.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import http from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import jwt from 'jsonwebtoken';
const pgPort=Number(process.env.PGTESTPORT);
assert.ok(Number.isSafeInteger(pgPort)&&pgPort>0&&pgPort<65536,'Provide a disposable local fixture port.');
const probe=http.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));
const port=probe.address().port;await new Promise(r=>probe.close(r));
const origin='http://127.0.0.1:'+port,secret='isolated_runtime_fixture_'.repeat(3);
// Explicit config prevents inherited cloud DB settings or credentials from entering this process.
const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP,
  APP_ENV:'staging',STAGING_LOCAL_FIXTURE:'1',PGHOST:'127.0.0.1',PGPORT:String(pgPort),PGDATABASE:'matter_staging',
  PGUSER:'matter_staging_app',PGPASSWORD:'fixture_app_only_7c36',JWT_SECRET:secret,CLIENT_URL:origin,PORT:String(port),ENABLE_DRIVER_CAPTURE_INGESTION:'1'};
const child=spawn(process.execPath,['main.js'],{cwd:new URL('../',import.meta.url),env,stdio:['ignore','pipe','pipe']});
let output='';child.stdout.on('data',b=>{output+=b;});child.stderr.on('data',b=>{output+=b;});
let exited=false;child.once('exit',()=>{exited=true;});
const read=(path,options={})=>fetch(origin+path,{...options,signal:AbortSignal.timeout(5000)});
try {
  let health;
  for(let i=0;i<100;i++) {
    if(exited) throw new Error('Runtime exited before readiness: '+output);
    try{health=await (await read('/api/health')).json();if(health.success) break;}catch{}
    await delay(100);
  }
  assert.equal(health?.environment,'staging-postgres');assert.equal(health?.database,'connected');
  const handshake=async token=>{
    const opened=await (await read('/socket.io/?EIO=4&transport=polling')).text();assert.equal(opened[0],'0');
    const sid=JSON.parse(opened.slice(1)).sid,path='/socket.io/?EIO=4&transport=polling&sid='+encodeURIComponent(sid);
    assert.equal((await read(path,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:'40'+JSON.stringify({token})})).status,200);
    const answer=await (await read(path)).text();
    await read(path,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:'1'});
    return answer;
  };
  const token=jwt.sign({id:'111111111111111111111111',sv:0},secret,{audience:'matter-driver-staging',issuer:'matter-staging',expiresIn:'1m'});
  assert.match(await handshake(token),/^40\{/);
  assert.match(await handshake('invalid'),/^44\{/);
  assert.equal((await read('/api/auth/me',{headers:{Authorization:'Bearer '+token}})).status,200);
  console.log(JSON.stringify({runtime:'passed',actualEntryPoint:true,health:true,authenticatedSocket:true,invalidSocketRejected:true}));
}finally{
  child.kill('SIGTERM');
  for(let i=0;i<100&&!exited;i++) await delay(100);
  if(!exited){child.kill('SIGKILL');throw new Error('Staging process did not stop gracefully.');}
}
