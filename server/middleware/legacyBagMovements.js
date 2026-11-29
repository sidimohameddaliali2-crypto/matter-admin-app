import mongoose from 'mongoose';
import Bag from '../models/Bag.js';
import {effectivePermissions} from '../models/User.js';
import {moveBag,recordBagException} from '../services/bagMovementStore.js';
import {acquisitionForProof} from '../services/arrivalSourceEvidence.js';
import {bagEventId,legacyBagReturn} from '../services/deliveryBagMovements.js';
import {findRegisteredBag} from '../services/bagRecordLookup.js';
import {normalizeBagId} from '../services/bagInventoryAudit.js';

// Old clients are kept compatible, but cannot bypass custody/history or delete
// physical assets. Reads never provision stock or backfill customer addresses.
export default async function legacyBagMovements(req,res,next){
  if(req.method==='GET')return next();
  const path=req.path.toLowerCase().replace(/\/+$/,'')||'/';
  const isReturn=(req.method==='POST'&&path==='/return')||(req.method==='PATCH'&&/^\/[^/]+\/return$/.test(path));
  const isAssign=req.method==='PATCH'&&/^\/[^/]+\/assign$/.test(path);
  const isReassign=req.method==='PATCH'&&path==='/reassign';
  const isDamage=req.method==='PATCH'&&/^\/[^/]+\/mark-damaged$/.test(path);
  const isBulk=req.method==='POST'&&path==='/assign/bulk';
  if(req.method==='DELETE'||/\/(override-quantity|unflag)$/.test(path)||(req.method==='POST'&&['/','/bulk'].includes(path)))return res.status(409).json({success:false,message:'Use Bag Operations for registration, physical reconciliation, repair or retirement. Inventory history cannot be deleted or quantity-overridden.'});
  if(!isReturn&&!isAssign&&!isReassign&&!isDamage&&!isBulk)return next();
  if(req.user.role!=='driver'&&!effectivePermissions(req.user).bags)return res.status(403).json({success:false,message:'Bag permission required.'});
  if ((isAssign || isBulk || isDamage) && !['super_admin','admin','manager','store_keeper'].includes(req.user.role))
    return res.status(403).json({success:false,message:'Warehouse access required.'});
  if (isReassign && req.user.role !== 'driver') return res.status(403).json({success:false,message:'Driver access required.'});

  async function lookup(identifier,command) {
    try {
      return mongoose.isValidObjectId(identifier) ? await Bag.findById(identifier).lean() : await findRegisteredBag(Bag.collection,identifier);
    } catch (error) {
      if (!error.reviewableBagFault) throw error;
      error.bagException = await recordBagException(identifier,command,req.user,error.message);
      throw error;
    }
  }

  async function prepare(identifier) {
    const command = {action:'pack',driverId:req.body.driverId,note:req.body.notes || 'Outbound handover prepared',
      eventId:req.body.eventId || bagEventId(`pack:0:${req.body.driverId}:`,normalizeBagId(identifier))};
    const bag = await lookup(identifier,command);
    if (bag && !req.body.eventId) command.eventId = `pack:${bag._id}:${bag.custodyVersion||0}:${req.body.driverId}`;
    return moveBag(bag?.bagId || identifier,command,req.user);
  }

  try {
    if (isBulk) {
      if (!Array.isArray(req.body.bagIds) || !req.body.bagIds.length || req.body.bagIds.length>500)
        return res.status(400).json({success:false,message:'Provide 1–500 bag IDs.'});
      const successes=[],failures=[];
      for (const identifier of req.body.bagIds) {
        try {
          const {bag} = await prepare(identifier);
          successes.push({bagId:bag.bagId,_id:bag._id});
        } catch (error) {
          if (!error.statusCode) throw error;
          failures.push({bagId:identifier,reason:error.message,...(error.bagException && {bagException:error.bagException})});
        }
      }
      return res.json({success:!failures.length,data:{successes,failures,assignedCount:successes.length,failedCount:failures.length},message:'Prepared handovers require driver acceptance.'});
    }
    const identifier = isReturn && req.method === 'POST' ? req.body.bagId || req.body.bagQRCode :
      isReassign ? req.body.bagId : decodeURIComponent(path.split('/')[1]);
    let result;
    if (isAssign) result = await prepare(identifier);
    else if (isReturn) {
      const bag = mongoose.isValidObjectId(identifier) ? await Bag.findById(identifier).lean() : null;
      result = await legacyBagReturn(bag?.bagId || identifier,req.body,req.user);
    } else if (isReassign) {
      const bagId = normalizeBagId(identifier);
      const command = {action:'deliver',deliveryId:req.body.deliveryId,customerId:req.body.customerId,
        eventId:bagEventId(`delivery:${req.body.deliveryId}:deliver:`,bagId),note:'Reported customer handover'};
      // An ID supplied to the compatibility API is not camera evidence.
      const evidence = acquisitionForProof(req.body.proof || {},bagId,req.body.deliveryId);
      result = await moveBag(bagId,{...command,...evidence,physicalScan:evidence?.acquisition === 'qr',scanCode:bagId},req.user);
    } else {
      const command = {action:'quarantine',proofPhotoUrl:req.body.proofPhotoUrl,note:req.body.description || 'Damage recorded at warehouse',
        eventId:req.body.eventId || bagEventId('damage:0:',normalizeBagId(identifier))};
      const bag = await lookup(identifier,command);
      if (bag && !req.body.eventId) command.eventId = `damage:${bag._id}:${bag.custodyVersion||0}`;
      result = await moveBag(bag?.bagId || identifier,command,req.user);
    }
    req.app.get('io')?.emit('bag:updated',{bagId:result.bag.bagId});
    return res.json({success:true,data:result.bag,message:isReassign?'Customer handover recorded.':req.user.role==='driver'?'Bag recorded in driver custody. Warehouse receipt is still required.':'Physical movement recorded.'});
  } catch (error) {
    if (error.bagException) return res.status(409).json({success:false,message:error.message,bagExceptions:[error.bagException]});
    return res.status(error.statusCode || 500).json({success:false,message:error.statusCode?error.message:'Bag movement failed.'});
  }
}
