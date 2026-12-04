import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { transaction } from './database.js';
import { executeBagMovement } from './domain/bagLifecycleService.js';
import { normalizeBagId } from './domain/bagInventoryAudit.js';
import { exceptionKey } from './domain/bagEventIdentity.js';

export const newId = () => randomBytes(12).toString('hex');
export const fault = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
export const canonical = value => value === null || typeof value !== 'object' ? JSON.stringify(value)
  : Array.isArray(value) ? '['+value.map(canonical).join(',')+']'
    : '{'+Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
export const hash = value => createHash('sha256').update(canonical(value)).digest('hex');
export const userView = row => ({ _id: row.id, id: row.id, email: row.email, role: row.role,
  profile: row.profile, isActive: row.active,
  permissions: { driverMobile: row.role === 'driver', deliveries: row.role !== 'driver' } });

export class StagingStore {
  constructor(pool) { this.pool=pool; }
  async user(id, db=this.pool) { return (await db.query('SELECT * FROM driver_staging_users WHERE id=$1',[id])).rows[0]; }
  async delivery(id, actor, db=this.pool, lock=false) {
    const row=(await db.query('SELECT * FROM driver_staging_deliveries WHERE id=$1'+(lock?' FOR UPDATE':''),[id])).rows[0];
    if(!row) throw fault(404,'Delivery not found.');
    if(actor.role==='driver' && row.driver_id!==actor._id) throw fault(403,'This delivery is not assigned to you.');
    return row;
  }
  async deliveryView(row, db=this.pool) {
    const driver=row.driver_id && await this.user(row.driver_id,db);
    return {...row.document, driver:driver?userView(driver):null};
  }
  async deliveryViews(rows) {
    const ids=[...new Set(rows.map(row=>row.driver_id).filter(Boolean))];
    const users=ids.length?(await this.pool.query('SELECT * FROM driver_staging_users WHERE id=ANY($1::text[])',[ids])).rows:[];
    const drivers=new Map(users.map(row=>[row.id,userView(row)]));
    return rows.map(row=>({...row.document,driver:drivers.get(row.driver_id)||null}));
  }
  async saveDelivery(db, row, document) {
    await db.query('UPDATE driver_staging_deliveries SET document=$2,status=$3,updated_at=now() WHERE id=$1',
      [row.id,document,document.status]);
    return this.deliveryView({...row,document,status:document.status},db);
  }
  async action(actor, key, payload, run, {cacheImplicit=true}={}) {
    const fingerprint=hash(payload);
    const eventId=key || 'implicit:'+fingerprint;
    if(typeof eventId!=='string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/.test(eventId)) throw fault(400,'Invalid action identity.');
    return transaction(this.pool,async db=>{
      if(!key && !cacheImplicit) return run(db);
      const old=(await db.query('SELECT * FROM driver_staging_actions WHERE actor_id=$1 AND event_id=$2',[actor._id,eventId])).rows[0];
      if(old) {
        if(old.payload_hash!==fingerprint) throw fault(409,'Action identity was already used with different data.');
        return old.response;
      }
      const response=await run(db);
      await db.query('INSERT INTO driver_staging_actions(actor_id,event_id,payload_hash,response) VALUES($1,$2,$3,$4)',[actor._id,eventId,fingerprint,response]);
      return response;
    });
  }
  async findBag(db, code, lock=false) {
    return (await db.query('SELECT * FROM driver_staging_bags WHERE code=$1'+(lock?' FOR UPDATE':''),[normalizeBagId(code)])).rows[0];
  }
  async review(db, bagId, command, actor, reason, priorCustody) {
    const key=exceptionKey(bagId,command,actor);
    const document={subjectKey:key,bagId:normalizeBagId(bagId).slice(0,160),status:'open',version:1,
      attempt:{...command,actor:actor._id,reason,priorCustody},createdAt:new Date().toISOString()};
    await db.query('INSERT INTO driver_staging_reviews(subject_key,actor_id,delivery_id,bag_code,document) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
      [key,actor._id,command.deliveryId||null,document.bagId,document]);
    const saved=(await db.query('SELECT document FROM driver_staging_reviews WHERE subject_key=$1',[key])).rows[0].document;
    return {subjectKey:saved.subjectKey,bagId:saved.bagId,action:saved.attempt.action,reason:saved.attempt.reason};
  }
  async moveBag(db, code, command, actor) {
    const driverActions=['accept','accept_transfer','offer_transfer','deliver','collect'];
    const warehouseActions=['observe_warehouse','pack','cancel_handover','receive','start_cleaning','release','quarantine','repair','retire'];
    if(![...driverActions,...warehouseActions].includes(command.action)) throw fault(400,'Unsupported bag movement.');
    const allowed=driverActions.includes(command.action)?actor.role==='driver'
      : ['admin','super_admin','manager'].includes(actor.role) || (actor.role==='store_keeper' && command.action!=='retire') || (actor.role==='dispatcher' && command.action==='pack');
    if(!allowed) throw fault(403,'Permission denied for this bag movement.');
    if(typeof command.eventId!=='string' || !command.eventId || command.eventId.length>200) throw fault(400,'A stable movement event ID is required.');
    if(command.driverId) {
      const target=await this.user(command.driverId,db);
      if(!target?.active || target.role!=='driver') throw fault(400,'Select an active driver.');
    }
    if(['deliver','collect'].includes(command.action) && command.deliveryId) {
      const delivery=await this.delivery(command.deliveryId,actor,db,true);
      if(command.customerId && command.customerId!==delivery.document.customerId) throw fault(409,'Customer does not match the delivery.');
      command={...command,customerId:delivery.document.customerId,customerName:delivery.document.customerName};
    }
    const prior=(await db.query('SELECT document FROM driver_staging_reviews WHERE subject_key=$1',[exceptionKey(code,command,actor)])).rows[0];
    if(prior) throw fault(409,prior.document.attempt.reason,{bagException:{subjectKey:prior.document.subjectKey,bagId:prior.document.bagId,action:command.action,reason:prior.document.attempt.reason}});
    try {
      return await executeBagMovement({
        find:async id=>(await this.findBag(db,id,true))?.document,
        commit:async (bag,plan)=>{
          const document={...bag,...plan.set,custodyVersion:(bag.custodyVersion||0)+1,history:[...(bag.history||[]),plan.event]};
          for(const key of Object.keys(plan.unset)) delete document[key];
          const result=await db.query('UPDATE driver_staging_bags SET document=$2,version=$3 WHERE code=$1 AND version=$4 RETURNING document',
            [normalizeBagId(bag.bagId),document,document.custodyVersion,bag.custodyVersion||0]);
          return result.rows[0]?.document;
        },
      },code,command,actor);
    } catch(error) {
      if(!error.reviewableBagFault) throw error;
      const summary=await this.review(db,code,command,actor,error.message,error.priorCustody);
      throw fault(409,summary.reason,{bagException:summary});
    }
  }
  captureRepository() {
    return {
      accept:record=>transaction(this.pool,async db=>{
        const inserted=await db.query('INSERT INTO driver_staging_events(actor_id,event_id,payload_hash,original_event,received_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING event_id',
          [record.accountId,record.eventId,record.payloadHash,record.event,record.serverReceivedAt]);
        const row=(await db.query('SELECT payload_hash FROM driver_staging_events WHERE actor_id=$1 AND event_id=$2',[record.accountId,record.eventId])).rows[0];
        return {payloadHash:row.payload_hash,duplicate:inserted.rowCount===0};
      },'capture:'+record.accountId),
      findEvent:async key=>{
        const row=(await this.pool.query('SELECT payload_hash,original_event FROM driver_staging_events WHERE actor_id=$1 AND event_id=$2',[key.accountId,key.eventId])).rows[0];
        return row && {payloadHash:row.payload_hash,originalEvent:row.original_event};
      },
      findPhoto:async key=>{
        const row=(await this.pool.query('SELECT event_id,sha256,ledger_hash FROM driver_staging_photos WHERE actor_id=$1 AND photo_id=$2',[key.accountId,key.photoId])).rows[0];
        return row && {eventId:row.event_id,contentSha256:row.sha256,ledgerPayloadHash:row.ledger_hash};
      },
      ownsDelivery:async key=>(await this.pool.query('SELECT 1 FROM driver_staging_deliveries WHERE id=$1 AND driver_id=$2',[key.deliveryId,key.accountId])).rowCount===1,
      acceptPhoto:record=>transaction(this.pool,async db=>{
        const prior=await db.query('SELECT 1 FROM driver_staging_photos WHERE actor_id=$1 AND photo_id=$2',[record.accountId,record.photoId]);
        if(!prior.rowCount) {
          const owner=await db.query('SELECT 1 FROM driver_staging_deliveries WHERE id=$1 AND driver_id=$2 FOR SHARE',[record.deliveryId,record.accountId]);
          if(!owner.rowCount) throw fault(403,'Delivery is not assigned to this driver.');
        }
        const inserted=await db.query('INSERT INTO driver_staging_photos(actor_id,photo_id,event_id,delivery_id,ledger_hash,md5,sha256,bytes,recorded_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING photo_id',
          [record.accountId,record.photoId,record.eventId,record.deliveryId,record.ledgerPayloadHash,record.contentMd5,record.contentSha256,record.originalBytes,record.serverRecordedAt]);
        const row=(await db.query('SELECT event_id,sha256,ledger_hash FROM driver_staging_photos WHERE actor_id=$1 AND photo_id=$2',[record.accountId,record.photoId])).rows[0];
        return {eventId:row.event_id,contentSha256:row.sha256,ledgerPayloadHash:row.ledger_hash,duplicate:inserted.rowCount===0};
      },'capture:'+record.accountId),
    };
  }
  async upload(actor,bytes,mime,captureKey) {
    const sha=createHash('sha256').update(bytes).digest('hex');
    const identity=captureKey || 'unkeyed:'+randomUUID();
    if(typeof identity!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/.test(identity)) throw fault(400,'Invalid photo upload identity.');
    return transaction(this.pool,async db=>{
      await db.query('INSERT INTO driver_staging_uploads(id,actor_id,capture_key,sha256,bytes,mime) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',[randomUUID(),actor._id,identity,sha,bytes,mime]);
      const row=(await db.query('SELECT id,mime,sha256,octet_length(bytes) AS size FROM driver_staging_uploads WHERE actor_id=$1 AND capture_key=$2',[actor._id,identity])).rows[0];
      if(row.sha256!==sha || row.mime!==mime) throw fault(409,'Photo upload identity was already used with different bytes.');
      return row;
    },'upload:'+actor._id);
  }
}
