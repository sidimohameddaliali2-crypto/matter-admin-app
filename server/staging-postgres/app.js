import express from 'express';
import cors from 'cors';
import multer from 'multer';
import sharp from 'sharp';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { StagingStore, fault, userView, newId } from './store.js';
import { completeDelivery, updateStatus, bagMovement, uploadId, date } from './business.js';
import { ingestDriverCaptureBatch } from './domain/driverCaptureEvents.js';
import { ingestDriverCapturePhoto, MAX_CAPTURE_PHOTO_BYTES } from './domain/driverCapturePhotos.js';
import { normalizeBagId } from './domain/bagInventoryAudit.js';
import {getBusinessDayBounds,addDaysToDateKey,toBusinessDateKey} from '../utils/businessDate.js';

sharp.concurrency(2); sharp.cache({memory:32,files:0,items:16});
const asyncRoute = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
const own = (req,id) => { if(req.user.role==='driver' && req.user._id!==id) throw fault(403,'Access denied.'); };
const driverOnly = (req,res,next) => req.user.role==='driver'?next():next(fault(403,'Driver account required.'));
const dispatchOnly = (req,res,next) => ['admin','super_admin','dispatcher','manager'].includes(req.user.role)?next():next(fault(403,'Dispatch access required.'));
const publicUser = row => userView(row);
const key = req => req.get('Idempotency-Key') || req.get('X-Client-Event-Id');
const send = (res,result) => res.status(result.status).json(result.body);
const validPassword = value => typeof value==='string' && value.length>=12 && Buffer.byteLength(value,'utf8')<=72;

export function createPostgresStagingApp({pool,config,onDelivery=()=>{}}) {
  const store=new StagingStore(pool), app=express(), loginAttempts=new Map();
  let photosInFlight=0;
  const photoBudget=(req,res,next)=>{
    if(photosInFlight>=2) return res.set('Retry-After','5').status(429).json({success:false,message:'Photo storage busy; retain the original and retry.'});
    photosInFlight++;let released=false;
    const release=()=>{if(!released){released=true;photosInFlight--;}};
    res.once('close',release);res.once('finish',release);next();
  };
  const capture=store.captureRepository();
  app.disable('x-powered-by'); app.set('trust proxy','loopback');
  app.use(cors({origin:config.origin,credentials:true}));
  app.use((req,res,next)=>{res.set('X-MATTER-Environment','staging-postgres');next();});
  app.get('/api/health',asyncRoute(async(req,res)=>{
    const {rows:[row]}=await pool.query('SELECT current_database() AS db,current_user AS usr');
    const okay=row.db==='matter_staging' && row.usr==='matter_staging_app';
    res.status(okay?200:503).json({success:okay,database:okay?'connected':'disconnected',environment:'staging-postgres',
      databaseEngine:'postgresql',driverCaptureEnabled:config.captureEnabled,websiteEnabled:false,backgroundJobsEnabled:false});
  }));
  const token = row => jwt.sign({id:row.id,sv:row.session_version},config.jwtSecret,{algorithm:'HS256',audience:'matter-driver-staging',issuer:'matter-staging',expiresIn:'7d'});
  const authenticate=asyncRoute(async(req,res,next)=>{
    const bearer=req.get('Authorization');
    if(!bearer?.startsWith('Bearer ') || bearer.length>4096) throw fault(401,'Sign in to the staging app.');
    let claims;
    try { claims=jwt.verify(bearer.slice(7),config.jwtSecret,{algorithms:['HS256'],audience:'matter-driver-staging',issuer:'matter-staging'}); }
    catch { throw fault(401,'Staging session is invalid.'); }
    const row=typeof claims.id==='string' && await store.user(claims.id);
    if(!row?.active || claims.sv!==row.session_version) throw fault(401,'Staging session is no longer active.');
    req.user=publicUser(row); req.authRow=row; next();
  });
  // Binary ingestion owns its parser; never send original JPEGs through a JSON parser.
  app.post('/api/driver-events/batch',authenticate,driverOnly,(req,res,next)=>config.captureEnabled?next():next(fault(404,'Not found.')),
    express.json({limit:'64kb',strict:true}),asyncRoute(async(req,res)=>{
      res.json(await ingestDriverCaptureBatch({actor:{id:req.user._id,role:req.user.role},body:req.body,repository:capture}));
    }));
  app.put('/api/driver-events/photos/:photoId',authenticate,driverOnly,photoBudget,(req,res,next)=>config.captureEnabled?next():next(fault(404,'Not found.')),
    express.raw({type:'image/jpeg',limit:MAX_CAPTURE_PHOTO_BYTES}),asyncRoute(async(req,res)=>{
      res.json(await ingestDriverCapturePhoto({actor:{id:req.user._id,role:req.user.role},photoId:req.params.photoId,
        eventId:req.get('X-Capture-Event-Id'),contentMd5:req.get('X-Content-MD5'),bytes:req.body,repository:capture}));
    }));
  app.use(express.json({limit:'1mb',strict:true}));
  app.post('/api/auth/login',asyncRoute(async(req,res)=>{
    const now=Date.now(), ip=req.ip;
    for(const [k,v] of loginAttempts) if(v.until<now) loginAttempts.delete(k);
    if(loginAttempts.size>=1000 && !loginAttempts.has(ip)) throw fault(429,'Try signing in later.');
    const attempts=loginAttempts.get(ip)||{count:0,until:now+60000};
    if(++attempts.count>20) throw fault(429,'Too many login attempts. Try again later.');
    loginAttempts.set(ip,attempts);
    const {email,password}=req.body||{};
    if(typeof email!=='string' || email.length>254 || typeof password!=='string' || Buffer.byteLength(password)>72) throw fault(400,'Enter a valid email and password.');
    const row=(await pool.query('SELECT * FROM driver_staging_users WHERE email=$1',[email.trim().toLowerCase()])).rows[0];
    if(!row?.active || !await bcrypt.compare(password,row.password_hash)) throw fault(401,'Invalid email or password.');
    // Recheck after password verification so an account change cannot issue a usable stale session.
    const current=await store.user(row.id);
    if(!current?.active || current.password_hash!==row.password_hash || current.session_version!==row.session_version) throw fault(401,'Account changed; sign in again.');
    res.json({success:true,token:token(current),data:{user:publicUser(current),token:token(current)}});
  }));
  // Uploaded synthetic photos have opaque URLs for React Native Image compatibility.
  // No capture-ledger bytes are served through this route.
  app.get('/uploads/:id',photoBudget,asyncRoute(async(req,res)=>{
    uploadId(config.origin+'/uploads/'+req.params.id,config.origin);
    const row=(await pool.query('SELECT bytes,mime FROM driver_staging_uploads WHERE id=$1',[req.params.id])).rows[0];
    if(!row) throw fault(404,'Photo not found.');
    res.set('Cache-Control','private, max-age=3600').set('X-Content-Type-Options','nosniff').type(row.mime).send(row.bytes);
  }));
  app.use('/api',authenticate);
  app.get('/api/auth/me',(req,res)=>res.json({success:true,data:{user:req.user}}));
  app.put('/api/auth/profile',asyncRoute(async(req,res)=>{
    const profile={};
    for(const k of ['firstName','lastName','phone']) if(req.body[k]!==undefined) {
      if(typeof req.body[k]!=='string' || req.body[k].length>120) throw fault(400,'Invalid profile field.');
      profile[k]=req.body[k];
    }
    const {rows:[updated]}=await pool.query('UPDATE driver_staging_users SET profile=profile||$2::jsonb WHERE id=$1 RETURNING *',[req.user._id,JSON.stringify(profile)]);
    res.json({success:true,data:{user:publicUser(updated)}});
  }));
  app.put('/api/auth/change-password',asyncRoute(async(req,res)=>{
    if(!validPassword(req.body.newPassword) || typeof req.body.currentPassword!=='string' || !await bcrypt.compare(req.body.currentPassword,req.authRow.password_hash)) throw fault(400,'Check the current password and use a new password of 12–72 UTF-8 bytes.');
    const replacement=await bcrypt.hash(req.body.newPassword,12);
    const result=await pool.query('UPDATE driver_staging_users SET password_hash=$2,session_version=session_version+1 WHERE id=$1 AND password_hash=$3 AND active',[req.user._id,replacement,req.authRow.password_hash]);
    if(!result.rowCount) throw fault(409,'Account changed; sign in again.');
    res.json({success:true,message:'Password changed. Sign in again.'});
  }));
  // Capture tokens are deliberately not forwarded to an external push service.
  app.post('/api/auth/push-token',(req,res)=>res.json({success:true,pushEnabled:false}));
  app.delete('/api/auth/push-token',(req,res)=>res.json({success:true,pushEnabled:false}));
  const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:1,fields:4}});
  app.post('/api/upload/delivery-photo',driverOnly,photoBudget,upload.single('image'),asyncRoute(async(req,res)=>{
    if(!req.file || !['image/jpeg','image/png','image/webp'].includes(req.file.mimetype)) throw fault(400,'Upload one JPEG, PNG or WebP image.');
    let metadata;
    try { metadata=await sharp(req.file.buffer,{limitInputPixels:40000000,failOn:'error'}).metadata(); }
    catch { throw fault(422,'Image could not be decoded.'); }
    const expected={jpeg:'image/jpeg',png:'image/png',webp:'image/webp'}[metadata.format];
    if(expected!==req.file.mimetype || (metadata.pages||1)>1) throw fault(422,'Image type does not match its content.');
    const filename=/^[0-9]{10,16}-[a-z0-9]{1,32}\.jpg$/i.test(req.file.originalname)?'capture:'+req.file.originalname:null;
    const saved=await store.upload(req.user,req.file.buffer,expected,req.get('X-Photo-Id')||key(req)||filename);
    res.json({success:true,url:config.origin+'/uploads/'+saved.id,filename:saved.id,size:saved.size});
  }));
  const listDeliveries=async(req,res)=>{
    const driver=req.user.role==='driver'?req.user._id:req.query.driverId||null;
    if(req.user.role==='driver' && req.query.driverId && req.query.driverId!==driver) throw fault(403,'Access denied.');
    const values=[driver], clauses=['($1::text IS NULL OR driver_id=$1)'];
    if(req.path.endsWith('/driver/today') && !req.query.dateFrom && !req.query.dateTo) {
      const {startOfDay,endOfDayExclusive}=getBusinessDayBounds(new Date());
      values.push(startOfDay,endOfDayExclusive);clauses.push('scheduled_at>=$2 AND scheduled_at<$3');
    }
    const statuses=typeof req.query.status==='string'?req.query.status.split(','):[];
    if(statuses.length) { values.push(statuses.map(s=>s==='cancelled'?'failed':s)); clauses.push(`status=ANY($${values.length}::text[])`); }
    for(const [name,op] of [['dateFrom','>='],['dateTo','<=']]) if(req.query[name]) {
      const stamp=Date.parse(req.query[name]);
      if(!Number.isFinite(stamp)) throw fault(400,'Invalid delivery date filter.');
      values.push(new Date(stamp)); clauses.push(`scheduled_at${op}$${values.length}`);
    }
    const rows=(await pool.query('SELECT * FROM driver_staging_deliveries WHERE '+clauses.join(' AND ')+' ORDER BY scheduled_at,id LIMIT 1000',values)).rows;
    res.json({success:true,data:await store.deliveryViews(rows)});
  };
  app.get('/api/deliveries',asyncRoute(listDeliveries));
  app.post('/api/deliveries',dispatchOnly,asyncRoute(async(req,res)=>{
    const input=req.body;
    if(!key(req)) throw fault(400,'Use a stable Idempotency-Key for synthetic delivery creation.');
    if(input.synthetic!==true || !['Delivery','Task','Collection'].includes(input.type||'Delivery')) throw fault(400,'Create only explicitly synthetic staging deliveries.');
    const driver=await store.user(input.driverId);
    if(!driver?.active || driver.role!=='driver') throw fault(400,'Select an active staging driver.');
    const result=await store.action(req.user,key(req),{kind:'synthetic.create',input},async db=>{
    const id=newId(),scheduledTime=new Date().toISOString(),name=String(input.testName||'STAGING SYNTHETIC TEST').slice(0,120);
    const document={_id:id,type:input.type||'Delivery',taskType:input.taskType==='Bag Collection'?'Bag Collection':undefined,status:'assigned',scheduledTime,driver:driver.id,
      customerId:'C-STAGING',customerName:'Synthetic customer',address:'SYNTHETIC TEST ADDRESS',notes:name,proof:{},timeline:[]};
    await db.query('INSERT INTO driver_staging_deliveries(id,driver_id,status,scheduled_at,document) VALUES($1,$2,$3,$4,$5)',[id,driver.id,'assigned',scheduledTime,document]);
    return {status:201,body:{success:true,data:{delivery:await store.deliveryView({document,driver_id:driver.id},db)}}};
    });
    onDelivery(driver.id,result.body.data.delivery);send(res,result);
  }));
  for(const operation of ['assign','unassign']) app.patch('/api/deliveries/'+operation+'-driver',dispatchOnly,asyncRoute(async(req,res)=>{
    const input=req.body,ids=input.deliveryIds;
    if(!key(req)) throw fault(400,'Use a stable Idempotency-Key for staging assignment changes.');
    if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{24}$/.test(id))) throw fault(400,'Select 1–100 staging deliveries.');
    const result=await store.action(req.user,key(req),{kind:'assignment',operation,input},async db=>{
      const target=operation==='assign'?await store.user(input.driverId,db):null;
      if(operation==='assign' && (!target?.active||target.role!=='driver')) throw fault(400,'Select an active staging driver.');
      const rows=(await db.query('SELECT * FROM driver_staging_deliveries WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE',[[...new Set(ids)]])).rows;
      if(rows.length!==new Set(ids).size) throw fault(404,'A staging delivery was not found.');
      if(rows.some(r=>['delivered','completed','collected'].includes(r.status)||r.document.bagAssignment)) throw fault(409,'Complete or reconcile physical custody before reassignment.');
      const deliveries=[];
      for(const row of rows) {
        const status=target?(row.status==='pending'?'assigned':row.status):'pending';
        const document={...row.document,status,driver:target?.id||null};
        await db.query('UPDATE driver_staging_deliveries SET driver_id=$2,status=$3,document=$4,updated_at=now() WHERE id=$1',[row.id,target?.id||null,status,document]);
        deliveries.push(await store.deliveryView({...row,document,driver_id:target?.id||null},db));
      }
      return {status:200,body:{success:true,data:{deliveries}}};
    });
    for(const delivery of result.body.data.deliveries) if(delivery.driver?._id) onDelivery(delivery.driver._id,delivery);
    send(res,result);
  }));
  app.get('/api/deliveries/driver/today',driverOnly,asyncRoute(listDeliveries));
  app.get('/api/deliveries/:id',asyncRoute(async(req,res)=>res.json({success:true,data:{delivery:await store.deliveryView(await store.delivery(req.params.id,req.user))}})));
  app.patch('/api/deliveries/:id/acknowledge-change',driverOnly,asyncRoute(async(req,res)=>{
    const result=await store.action(req.user,key(req),{kind:'acknowledge',id:req.params.id},async db=>{
      const row=await store.delivery(req.params.id,req.user,db,true);
      return {status:200,body:{success:true,data:{delivery:await store.saveDelivery(db,row,{...row.document,changedSinceAssignment:false,assignmentChangeAcknowledgedAt:new Date().toISOString()})}}};
    });send(res,result);
  }));
  app.post('/api/deliveries/:id/complete',driverOnly,asyncRoute(async(req,res)=>{
    const result=await completeDelivery(store,req.user,req.params.id,req.body,config.origin,key(req));
    if(result.status===200) onDelivery(req.user._id,result.body.data.delivery);
    send(res,result);
  }));
  app.put('/api/deliveries/:id/status',driverOnly,asyncRoute(async(req,res)=>{
    const result=await updateStatus(store,req.user,req.params.id,req.body,key(req));
    onDelivery(req.user._id,result.body.data.delivery); send(res,result);
  }));
  app.post('/api/deliveries/:id/start',driverOnly,asyncRoute(async(req,res)=>send(res,await updateStatus(store,req.user,req.params.id,{status:'on_route'},key(req)))));
  app.get(['/api/drivers/:id','/api/users/drivers/:id'],asyncRoute(async(req,res)=>{
    own(req,req.params.id); const row=await store.user(req.params.id);
    if(!row || row.role!=='driver') throw fault(404,'Driver not found.');
    res.json({success:true,data:publicUser(row)});
  }));
  app.get('/api/users/drivers',asyncRoute(async(req,res)=>{
    const rows=(await pool.query("SELECT * FROM driver_staging_users WHERE role='driver' AND active AND ($1::text IS NULL OR id=$1)",[req.user.role==='driver'?req.user._id:null])).rows;
    res.json({success:true,data:rows.map(publicUser)});
  }));
  app.put('/api/drivers/:id/location',driverOnly,asyncRoute(async(req,res)=>{
    own(req,req.params.id); const {latitude,longitude,timestamp}=req.body;
    if(!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180||!date(timestamp)||Date.parse(timestamp)>Date.now()+60000) throw fault(400,'Invalid driver location.');
    const location={latitude,longitude,timestamp};
    // An old offline point must not replace the currently displayed driver point.
    await pool.query("UPDATE driver_staging_users SET profile=jsonb_set(profile,'{location}',$2) WHERE id=$1 AND (profile#>>'{location,timestamp}' IS NULL OR (profile#>>'{location,timestamp}')::timestamptz<=$3::timestamptz)",[req.user._id,JSON.stringify(location),timestamp]);
    res.json({success:true,data:{location}});
  }));
  app.put('/api/drivers/:id/availability',driverOnly,asyncRoute(async(req,res)=>{
    own(req,req.params.id); if(typeof req.body.isAvailable!=='boolean') throw fault(400,'Invalid availability.');
    await pool.query("UPDATE driver_staging_users SET profile=jsonb_set(profile,'{isAvailable}',$2::jsonb) WHERE id=$1",[req.user._id,JSON.stringify(req.body.isAvailable)]);
    res.json({success:true,data:{isAvailable:req.body.isAvailable}});
  }));
  app.get(['/api/drivers/:id/stats','/api/drivers/:id/metrics'],asyncRoute(async(req,res)=>{
    own(req,req.params.id);
    const timeframe=req.path.endsWith('/stats')?'today':req.query.timeframe||'week';
    const days={today:1,day:1,week:7,month:30}[timeframe];
    if(!days) throw fault(400,'Unsupported metrics timeframe.');
    const today=toBusinessDateKey(new Date());
    const start=getBusinessDayBounds(addDaysToDateKey(today,1-days)).startOfDay;
    const end=getBusinessDayBounds(today).endOfDayExclusive;
    const {rows:[r]}=await pool.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE status IN ('delivered','completed','collected'))::int AS completed,count(*) FILTER(WHERE status='failed')::int AS failed FROM driver_staging_deliveries WHERE driver_id=$1 AND scheduled_at>=$2 AND scheduled_at<$3",[req.params.id,start,end]);
    res.json({success:true,data:{...r,totalDeliveries:r.total,completedDeliveries:r.completed,failedDeliveries:r.failed,pendingDeliveries:r.total-r.completed-r.failed,timeframe,dateFrom:start,dateTo:end}});
  }));
  app.get('/api/bag-operations/pending',driverOnly,asyncRoute(async(req,res)=>{
    const {rows}=await pool.query("SELECT document FROM driver_staging_bags WHERE document#>>'{pendingHandover,driver}'=$1 ORDER BY code LIMIT 1000",[req.user._id]);
    res.json({success:true,data:rows.map(r=>r.document)});
  }));
  app.post('/api/bag-operations/movements',asyncRoute(async(req,res)=>{
    if(typeof req.body.bagId!=='string') throw fault(400,'Bag ID required.');
    send(res,await bagMovement(store,req.user,req.body.bagId,req.body,key(req)));
  }));
  app.patch('/api/bags/:code/return',asyncRoute(async(req,res)=>send(res,await bagMovement(store,req.user,normalizeBagId(req.params.code),req.body,key(req),{legacy:true}))));
  app.post('/api/bags/:code/collect',driverOnly,asyncRoute(async(req,res)=>send(res,await bagMovement(store,req.user,normalizeBagId(req.params.code),req.body,key(req),{legacy:true}))));
  app.get('/api/bags/inventory',asyncRoute(async(req,res)=>{
    const {rows}=await pool.query("SELECT document FROM driver_staging_bags WHERE ($1::text IS NULL OR document#>>'{assignedTo,driver}'=$1 OR document#>>'{pendingHandover,driver}'=$1) ORDER BY code LIMIT 1000",[req.user.role==='driver'?req.user._id:null]);
    res.json({success:true,data:rows.map(r=>r.document)});
  }));
  app.get('/api/bags/:code',asyncRoute(async(req,res)=>{
    const bag=await store.findBag(pool,req.params.code);
    if(!bag) throw fault(404,'Bag not found.');
    if(req.user.role==='driver' && bag.document.assignedTo?.driver!==req.user._id && bag.document.pendingHandover?.driver!==req.user._id) throw fault(403,'Bag is not in your custody.');
    res.json({success:true,data:bag.document});
  }));
  app.use((req,res)=>res.status(404).json({success:false,message:'This route is not available in PostgreSQL driver staging.'}));
  app.use((error,req,res,next)=>{
    if(error.type==='entity.parse.failed') return res.status(400).json({success:false,message:'Invalid JSON request.'});
    const status=error.status||error.statusCode||(error.code==='LIMIT_FILE_SIZE'?413:503);
    const safe=Number.isInteger(status)&&status>=400&&status<500;
    res.status(safe?status:503).json({success:false,message:safe?error.message:'Staging storage unavailable; keep saved work and retry.'});
  });
  return {app,store,authenticate,async authenticateSocket(socket,next){
    try {
      const claims=jwt.verify(socket.handshake.auth?.token,config.jwtSecret,{algorithms:['HS256'],audience:'matter-driver-staging',issuer:'matter-staging'});
      const user=await store.user(claims.id);
      if(!user?.active||user.session_version!==claims.sv) throw new Error('Invalid session');
      socket.data.user=publicUser(user);socket.data.sessionVersion=user.session_version;next();
    }catch{next(new Error('Staging authentication required'));}
  }};
}
