import {normalizeMysqlRows} from './customerServiceMysqlRows.js';
import mongoose from 'mongoose';
const HOST='read-only-production-do-user-27569392-0.m.db.ondigitalocean.com';
const PROJECTION='id,name,first_name,last_name,telephone,whatsapp_number,email,deleted_at,anonymized_at,created_at,updated_at';
const assertLocalPreview=()=>{if(!/^matter_service_test_[a-f0-9]{32}$/.test(mongoose.connection.name||'')||!['127.0.0.1','localhost','::1'].includes(mongoose.connection.host))throw Error();};
// Local preview only. The owner explicitly approved this source's existing
// REQUIRED encryption-only mode; this is not certificate-verified transport.
export async function readMysqlCustomerDirectory({env=process.env,assertLocal=assertLocalPreview,clientFactory=async options=>(await import('mysql2/promise')).createConnection(options),clock=()=>new Date(),pageSize=1000,maxRecords=10000,maxIdentityRecords=25000,maxBytes=16*1024*1024,timeoutMs=30000}={}){
 let connection,timer,expired=false,transaction=false;
 try{
  await assertLocal();
  if(env.CUSTOMER_SERVICE_MYSQL_REQUIRED_MODE_APPROVED!=='true'||env.MATTER_V2_DB_READ_ENABLED!=='true'||env.MATTER_V2_DB_SSLMODE!=='REQUIRED'||env.MATTER_V2_DB_HOST!==HOST)throw Error();
  const port=Number(env.MATTER_V2_DB_PORT);
  if(!Number.isInteger(port)||port<1||port>65535||!env.MATTER_V2_DB_USERNAME||!env.MATTER_V2_DB_PASSWORD||!env.MATTER_V2_DB_DATABASE)throw Error();
  for(const [value,limit]of [[pageSize,1000],[maxRecords,10000],[maxIdentityRecords,25000],[maxBytes,16*1024*1024],[timeoutMs,60000]])if(!Number.isSafeInteger(value)||value<1||value>limit)throw Error();
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;connection?.destroy();reject(Error());},timeoutMs);});
  const bounded=p=>Promise.race([p,deadline]);
  const pending=Promise.resolve().then(()=>clientFactory({host:HOST,port,user:env.MATTER_V2_DB_USERNAME,password:env.MATTER_V2_DB_PASSWORD,database:env.MATTER_V2_DB_DATABASE,ssl:{rejectUnauthorized:false,verifyIdentity:false},connectTimeout:Math.min(timeoutMs,10000),multipleStatements:false,dateStrings:true,supportBigNumbers:true,bigNumberStrings:true}));
  pending.then(c=>{if(expired)c.destroy();},()=>{});connection=await bounded(pending);
  if(connection?.connection?.stream?.encrypted!==true)throw Error();
  const query=async(sql,values)=>{if(expired)throw Error();const [rows]=await bounded(connection.query(values===undefined?sql:{sql,values,timeout:Math.min(timeoutMs,10000)}));return rows;};
  await query("SET SESSION time_zone = '+00:00'");
  await query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');transaction=true;
  let bytes=0,pagesRead=0;
  const readTable=async(table,projection,recordLimit=maxRecords)=>{
  const readCount=async()=>{const rows=await query(`SELECT COUNT(*) AS count FROM ${table}`,[]);if(rows.length!==1)throw Error();const n=Number(rows[0].count);if(!Number.isSafeInteger(n)||n<0||n>recordLimit)throw Error();return n;};
  const count=await readCount(),raw=[],ids=new Set();let last='0';
  while(raw.length<count){
   const rows=await query(`SELECT ${projection} FROM ${table} WHERE id > ? ORDER BY id ASC LIMIT ?`,[last,Math.min(pageSize,count-raw.length)]);
   if(!Array.isArray(rows)||!rows.length||rows.length>Math.min(pageSize,count-raw.length))throw Error();
   bytes+=Buffer.byteLength(JSON.stringify(rows));if(bytes>maxBytes)throw Error();
   for(const row of rows){const id=String(row.id);if(!/^[1-9]\d{0,19}$/.test(id)||BigInt(id)<=BigInt(last)||ids.has(id))throw Error();ids.add(id);last=id;raw.push(row);}pagesRead++;
  }
  if(await readCount()!==count||raw.length!==count)throw Error();
  return{raw,count,ids};};
  const {raw,count,ids}=await readTable('users',PROJECTION);
  const subscriptions=await readTable('subscription','id,user_id,telephone,whatsapp_number,created_at,updated_at',maxIdentityRecords);
  const imports=await readTable('offline_customer_imports','id,name,phone,email,created_user_id,created_subscription_id,processed_at,created_at,updated_at',maxIdentityRecords);
  await query('ROLLBACK');transaction=false;
  return normalizeMysqlRows({raw,count,ids,subscriptions,imports,pagesRead,observedAt:new Date(clock()).toISOString()});
 }catch{throw new Error('Nutrition database customer read failed; previous local directory must be retained.');}
 finally{clearTimeout(timer);if(connection){if(transaction&&!expired)try{await connection.query({sql:'ROLLBACK',timeout:1000});}catch{}try{connection.destroy();}catch{}}}
}
