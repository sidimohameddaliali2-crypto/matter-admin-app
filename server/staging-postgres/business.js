import { fault, hash } from './store.js';
import { cleanBagProof, isBagCollection, recordDeliveryBagMovements, previousCompletedBagProof } from './domain/deliveryBagMovements.js';
import { cameraRequestMatches, captureFleetProofReceipt } from './domain/fleetProofReceipt.js';
import { normalizeBagId } from './domain/bagInventoryAudit.js';
import { bagEventId } from './domain/bagEventIdentity.js';
import { acquisitionForProof } from './domain/arrivalSourceEvidence.js';

export const date = value => typeof value==='string' && /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
const finite = Number.isFinite;
const validPoint = p => p && finite(p.lat) && finite(p.lng) && Math.abs(p.lat)<=90 && Math.abs(p.lng)<=180;
const terminal = new Set(['delivered','completed','collected']);
const proofFields=['timestamp','type','verified','bagId','bagIds','returnedBags','scannedBags','bagAcquisitions','deliveryMethod','qrSkipped','notes','photoCapturedAt','photoSource','cameraBinding','location','handsetFix','clientEventId','photoEvidence'];
function validatePhotoEvidence(p,id) {
  if(p===undefined) return;
  const keys=['schemaVersion','photoId','deliveryId','shiftId','bootSessionId','byteSize','contentMd5','captureStartedAt','captureCompletedAt','location'];
  if(!p || typeof p!=='object' || Array.isArray(p) || Object.keys(p).some(k=>!keys.includes(k))) throw fault(400,'Unknown photo evidence fields.');
  if(!p || p.schemaVersion!==1 || p.deliveryId!==id || typeof p.photoId!=='string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(p.photoId)
    || !Number.isSafeInteger(p.byteSize) || p.byteSize<1 || p.byteSize>750000 || !/^[a-f0-9]{32}$/i.test(p.contentMd5||'')
    || !date(p.captureStartedAt) || (p.captureCompletedAt!==undefined && !date(p.captureCompletedAt))) throw fault(400,'Invalid photo capture evidence.');
  for(const key of ['shiftId','bootSessionId']) if(p[key]!==undefined && (typeof p[key]!=='string' || p[key].length>128)) throw fault(400,'Invalid capture identity.');
  if(p.location) {
    const l=p.location;
    const allowed=['status','reason','latitude','longitude','fixAt','accuracyM','ageMs','provider','fixElapsedRealtimeNs','mocked','qualityFlags','lastKnownFix'];
    if(typeof l!=='object' || Array.isArray(l) || Object.keys(l).some(k=>!allowed.includes(k))) throw fault(400,'Unknown capture GPS fields.');
    if(!['available','unavailable'].includes(l.status)) throw fault(400,'Invalid capture GPS state.');
    if(l.status==='unavailable' && (l.latitude!=null || l.longitude!=null)) throw fault(400,'Unavailable capture GPS cannot contain live coordinates.');
    if(l.status==='available' && (!finite(l.latitude)||Math.abs(l.latitude)>90||!finite(l.longitude)||Math.abs(l.longitude)>180||!finite(l.accuracyM)||l.accuracyM<0||!date(l.fixAt))) throw fault(400,'Invalid capture GPS fix.');
    if(l.lastKnownFix && (!finite(l.lastKnownFix.latitude)||Math.abs(l.lastKnownFix.latitude)>90||!finite(l.lastKnownFix.longitude)||Math.abs(l.lastKnownFix.longitude)>180||!date(l.lastKnownFix.fixAt)||!finite(l.lastKnownFix.accuracyM)||l.lastKnownFix.accuracyM<0)) throw fault(400,'Invalid historical GPS fix.');
    if(l.qualityFlags!==undefined && (!Array.isArray(l.qualityFlags)||l.qualityFlags.length>16||l.qualityFlags.some(v=>typeof v!=='string'||v.length>100))) throw fault(400,'Invalid GPS quality flags.');
  }
  if(/(?:file|content):\/\//i.test(JSON.stringify(p))) throw fault(400,'Local file paths are not evidence.');
}
export function uploadId(url, origin) {
  if(typeof url!=='string' || !url.startsWith(origin+'/uploads/')) throw fault(400,'A staging photo upload is required.');
  const id=url.slice((origin+'/uploads/').length);
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) throw fault(400,'Invalid staging photo reference.');
  return id;
}
async function bindPhoto(db,url,origin,actor,id) {
  const photo=uploadId(url,origin);
  const result=await db.query('UPDATE driver_staging_uploads SET delivery_id=$3 WHERE id=$1 AND actor_id=$2 AND (delivery_id IS NULL OR delivery_id=$3) RETURNING id',[photo,actor._id,id]);
  if(!result.rowCount) throw fault(403,'Photo is not owned by this driver and delivery.');
}
export async function completeDelivery(store, actor, id, body, origin, key) {
  return store.action(actor,key||body.proof?.clientEventId,{kind:'delivery.complete',id,body},async db=>{
    const row=await store.delivery(id,actor,db,true);
    const doc=structuredClone(row.document);
    const originalProof=previousCompletedBagProof(doc);
    const collection=isBagCollection(doc,body.proof);
    const target=collection?'collected':doc.type==='Task'?'completed':'delivered';
    if(!['pending','assigned','on_route','picked_up',target].includes(row.status)) throw fault(409,'This stop cannot be completed from its current state.');
    const raw=body.proof || {};
    if(!raw || typeof raw!=='object' || Array.isArray(raw)) throw fault(400,'Invalid proof.');
    for(const values of [body.bagIds,raw.bagIds,raw.returnedBags,raw.scannedBags]) {
      if(values!==undefined && (!Array.isArray(values)||values.length>32||values.some(v=>typeof v!=='string'||v.length>160))) throw fault(400,'Submit at most 32 bounded bag labels per list.');
    }
    for(const value of [body.bagId,raw.bagId]) if(value!=null && (typeof value!=='string'||value.length>160)) throw fault(400,'Invalid bag label.');
    if(raw.bagAcquisitions!==undefined && (!Array.isArray(raw.bagAcquisitions)||raw.bagAcquisitions.length>32)) throw fault(400,'Too many bag acquisitions.');
    if(raw.notes!==undefined && (typeof raw.notes!=='string'||raw.notes.length>2000)) throw fault(400,'Proof notes must be at most 2000 characters.');
    if(!cameraRequestMatches(raw,id,actor._id,[body.photoUrl,typeof body.photo==='string'?body.photo:null])) throw fault(400,'Camera evidence does not match this account, photo or delivery.');
    validatePhotoEvidence(raw.photoEvidence,id);
    if(raw.clientEventId!==undefined && (typeof raw.clientEventId!=='string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(raw.clientEventId))) throw fault(400,'Invalid client event identity.');
    const now=new Date().toISOString();
    for(const field of ['timestamp','photoCapturedAt']) if(raw[field]!==undefined && !(field==='photoCapturedAt' && raw[field]===null) && (!date(raw[field]) || Date.parse(raw[field])>Date.now()+60000)) throw fault(400,'Invalid capture or submission timestamp.');
    if(body.location!==undefined && body.location!==null && !validPoint(body.location)) throw fault(400,'Invalid completion location.');
    if(raw.location!==undefined && !validPoint(raw.location)) throw fault(400,'Invalid proof location.');
    const photo=body.photoUrl || (typeof body.photo==='string'?body.photo:null) || raw.photoUrl || raw.images?.[0] || doc.proof?.photoUrl || doc.deliveryPhoto;
    if(!photo) throw fault(400,'Take and upload a delivery photo first.');
    if(terminal.has(row.status) && doc.proof?.photoUrl!==photo) throw fault(409,'A completed delivery keeps its original photo.');
    if(raw.images!==undefined && (!Array.isArray(raw.images) || raw.images.length>5 || raw.images.some(p=>p!==photo))) throw fault(400,'Photo references conflict.');
    await bindPhoto(db,photo,origin,actor,id);
    const selected=Object.fromEntries(proofFields.filter(k=>raw[k]!==undefined).map(k=>[k,raw[k]]));
    if(selected.cameraBinding) selected.cameraBinding={actorId:raw.cameraBinding.actorId,orderId:raw.cameraBinding.orderId,capturedAt:raw.cameraBinding.capturedAt};
    if(selected.handsetFix) {
      const f=selected.handsetFix;
      if(f.version!==1||!date(f.observedAt)||!finite(f.accuracyMetres)||f.accuracyMetres<=0) throw fault(400,'Invalid handset fix metadata.');
      selected.handsetFix={version:f.version,observedAt:f.observedAt,accuracyMetres:f.accuracyMetres};
    }
    if(selected.location) selected.location={lat:raw.location.lat,lng:raw.location.lng};
    const previous=doc.proof || {};
    const samePhoto=previous.photoUrl===photo;
    if(samePhoto && previous.photoCapturedAt && raw.photoCapturedAt && previous.photoCapturedAt!==raw.photoCapturedAt) throw fault(409,'The original photo capture time cannot change.');
    doc.proof={...previous,...cleanBagProof(selected,id),photoUrl:photo,images:[photo],receivedAt:samePhoto?(previous.receivedAt||now):now,
      timestamp:raw.timestamp||(samePhoto && previous.timestamp)||now,
      photoCapturedAt:raw.photoCapturedAt||(samePhoto && previous.photoCapturedAt)||null};
    // A new image cannot inherit another photo's clock or handset evidence.
    // Receipt/submission clocks never stand in for an unavailable shutter clock.
    if(!samePhoto) for(const field of ['photoSource','cameraBinding','location','handsetFix','photoEvidence']) {
      if(selected[field]===undefined) delete doc.proof[field];
    }
    doc.proof.photoCaptureTimeStatus=samePhoto && previous.photoCaptureTimeStatus ||
      (doc.proof.photoCapturedAt ? (doc.proof.cameraBinding?'camera_reported':samePhoto && previous.photoCapturedAt?'legacy_unverified':'client_reported') : 'unavailable');
    if(body.location) doc.proof.location={lat:body.location.lat,lng:body.location.lng};
    if(samePhoto) {
      for(const field of ['photoCapturedAt','photoCaptureTimeStatus','photoSource','cameraBinding','location','handsetFix','photoEvidence','timestamp','receivedAt']) {
        if(previous[field]!==undefined) doc.proof[field]=previous[field];
      }
    }
    const receipt=captureFleetProofReceipt(doc,raw,row.driver_id,{actor,previousPhoto:previous.photoUrl,previousReceipt:doc.fleetProofReceipt,handsetLocation:body.location||raw.location});
    if(receipt && (!samePhoto || !doc.fleetProofReceipt)) doc.fleetProofReceipt=receipt;
    const exceptions=await recordDeliveryBagMovements(doc,{...body,status:target,proof:doc.proof},actor,originalProof,{
      moveBag:(code,cmd,user)=>store.moveBag(db,code,cmd,user),
      recordBagException:(code,cmd,user,reason)=>store.review(db,code,cmd,user,reason),
    });
    const collectionOpen=collection && exceptions.length>0;
    if(!collectionOpen && !terminal.has(doc.status)) {
      doc.status=target; doc.completedAt=now;
      if(target==='delivered') doc.deliveredTime=now;
      doc.timeline=[...(doc.timeline||[]),{status:target,timestamp:now,actor:actor._id}];
    }
    doc.deliveryPhoto=photo;
    const delivery=await store.saveDelivery(db,row,doc);
    return {status:collectionOpen?409:200,body:{success:!collectionOpen,
      message:collectionOpen?'Collection remains open; bag evidence is saved for review.':'Delivery saved.',
      ...(exceptions.length?{bagExceptions:exceptions}:{}),collectionOpen,
      data:{delivery,...(exceptions.length?{bagExceptions:exceptions}:{}),collectionOpen}}};
  });
}
export async function updateStatus(store,actor,id,body,key) {
  if(terminal.has(body.status)) throw fault(400,'Use the delivery completion workflow with photo evidence.');
  const target=body.status==='cancelled'?'failed':body.status;
  if(!['pending','on_route','picked_up','failed'].includes(target)) throw fault(400,'Invalid driver status.');
  return store.action(actor,key,{kind:'delivery.status',id,body},async db=>{
    const row=await store.delivery(id,actor,db,true), doc=structuredClone(row.document);
    if(terminal.has(row.status)) throw fault(409,'A completed stop cannot be changed by a driver.');
    if(row.status===target) return {status:200,body:{success:true,data:{delivery:await store.deliveryView(row,db)}}};
    if(target==='pending' && row.status!=='failed') throw fault(409,'Only a failed stop can be retried.');
    if(row.status==='failed' && target!=='pending') throw fault(409,'Retry this failed stop first.');
    if(target==='picked_up') {
      const bag=await store.findBag(db,body.bagId,true);
      if(!bag || bag.document.lifecycleState!=='outbound' || bag.document.assignedTo?.driver!==actor._id) throw fault(409,'Accept physical bag handover before pickup.');
      doc.bagAssignment={bagId:bag.code,status:'assigned',assignedAt:new Date().toISOString(),assignedBy:actor._id};
    }
    doc.status=target;
    if(target==='pending') delete doc.failure;
    if(target==='failed') doc.failure={reason:String(body.proof?.failReason||body.proof?.reason||'driver_report').slice(0,500),note:String(body.proof?.note||'').slice(0,2000),at:new Date().toISOString()};
    doc.timeline=[...(doc.timeline||[]),{status:target,timestamp:new Date().toISOString(),actor:actor._id}];
    return {status:200,body:{success:true,data:{delivery:await store.saveDelivery(db,row,doc)}}};
  },{cacheImplicit:typeof body.proof?.timestamp==='string'});
}
export async function bagMovement(store,actor,code,input,key,{legacy=false}={}) {
  return store.action(actor,key,{kind:'bag.movement',code,input,legacy},async db=>{
    let command={...input};
    if(legacy) {
      const bag=await store.findBag(db,code,true);
      const action=actor.role==='driver'?'collect':'receive';
      const cycle=input.deliveryId||bag?.document.currentDelivery||bag?.document.returnedAt||'opening';
      const acquisition=acquisitionForProof({bagAcquisitions:[{orderId:String(input.deliveryId||''),bagId:code,...input.acquisition}]},code,input.deliveryId||'');
      command={action,eventId:input.eventId||bagEventId(`legacy:${cycle}:${action}:`,normalizeBagId(code)),
        deliveryId:input.deliveryId,customerId:input.customerId,note:input.notes||input.reason||`Reported ${action}`,
        ...acquisition,physicalScan:acquisition?.acquisition==='qr',scanCode:code,occurredAt:acquisition?.scannedAt};
    }
    try {
      const result=await store.moveBag(db,code,command,actor);
      if(command.action==='receive') {
        const event=result.bag.history?.find(e=>e.eventId===command.eventId);
        const deliveryId=event?.before?.currentDelivery;
        if(deliveryId) {
          const row=(await db.query('SELECT * FROM driver_staging_deliveries WHERE id=$1 FOR UPDATE',[deliveryId])).rows[0];
          if(row) {
            const doc=row.document;
            if(!(doc.bagReturnReceipts||[]).some(e=>e.eventId===command.eventId)) doc.bagReturnReceipts=[...(doc.bagReturnReceipts||[]),{bagId:result.bag.bagId,eventId:command.eventId,receivedAt:event.timestamp}];
            if(doc.bagAssignment?.bagId===result.bag.bagId) doc.bagAssignment={...doc.bagAssignment,status:'returned',returnedAt:event.timestamp};
            await store.saveDelivery(db,row,doc);
          }
        }
      }
      return {status:200,body:{success:true,data:result}};
    } catch(error) {
      if(!error.bagException) throw error;
      return {status:409,body:{success:false,message:error.message,bagExceptions:[error.bagException],bagUnderReview:true}};
    }
  });
}
