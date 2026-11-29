import { reportingCaptureEnabled, recordReportingDeliveryChanges, withReportingEvents } from './reportingOutbox.js';
import { affectedBagDeliveries } from './arrivalSourceEvidence.js';
import {createHash} from 'node:crypto';
import Bag from '../models/Bag.js';
import BagReviewCase from '../models/BagReviewCase.js';
import {normalizeBagId} from './bagInventoryAudit.js';
import User from '../models/User.js';
import Delivery from '../models/Delivery.js';
import mongoose from 'mongoose';
import { executeBagMovement } from './bagLifecycleService.js';
import { findRegisteredBag } from './bagRecordLookup.js';

const repository = session => ({
  find:bagId=>findRegisteredBag(Bag.collection,bagId,session),
  commit:async(bag,plan)=>{
    const version=bag.custodyVersion===undefined?{custodyVersion:{$exists:false}}:{custodyVersion:bag.custodyVersion};
    const update={$set:{...plan.set,custodyVersion:(bag.custodyVersion||0)+1},$push:{history:plan.event}};
    if(Object.keys(plan.unset).length)update.$unset=plan.unset;
    const result=await Bag.collection.findOneAndUpdate({_id:bag._id,...version,'history.eventId':{$ne:plan.event.eventId}},update,{returnDocument:'after', session});
    return result?.value??null;
  }
});
function bindDelivery(command,user,delivery) {
  if(!delivery||String(delivery.driver)!==String(user._id))throw Object.assign(new Error('This delivery is not assigned to you.'),{statusCode:403});
  if(command.customerId&&delivery.customerId!==command.customerId)throw Object.assign(new Error('Customer does not match the delivery.'),{statusCode:409});
  return {...command,deliveryId:delivery._id,customerId:delivery.customerId,customerName:delivery.customerName};
}

export function bagEventId(prefix, label) {
  const fullId = prefix + label;
  return fullId.length <= 200 ? fullId : prefix + createHash('sha256').update(label).digest('hex');
}

const exceptionKey = (bagId,command,user) => {
  const label = normalizeBagId(bagId);
  const parts = [label, String(user._id), command.action, command.eventId,
    String(command.deliveryId || ''), String(command.driverId || '')];
  // Completion clients reuse one movement ID per order, action and bag. Each distinct
  // camera capture can be reviewed on its own; the bag ledger still moves only once.
  if (command.deliveryId && ['collect','deliver'].includes(command.action)
      && command.eventId === bagEventId(`delivery:${command.deliveryId}:${command.action}:`,label)) {
    const scannedAt = command.acquisition === 'qr' && evidenceTime(command.scannedAt);
    if (scannedAt && +scannedAt <= Date.now()) parts.push('qr',scannedAt.toISOString());
    else if (command.acquisition === 'manual') parts.push('manual');
  }
  return 'movement:' + createHash('sha256').update(JSON.stringify(parts)).digest('hex');
};
const exceptionSummary = record => ({
  subjectKey:record.subjectKey, bagId:record.bagId, action:record.attempt.action, reason:record.attempt.reason
});
const caseError = summary => Object.assign(new Error(summary.reason), {statusCode:409, bagException:summary});
const evidenceTime = value => value && Number.isFinite(+new Date(value)) ? new Date(value) : undefined;

// One case per attempted movement, including a submission whose label has no Bag record.
// Replays preserve the original evidence and any decisions made by the reviewer.
export async function recordBagException(bagId,command,user,reason,priorCustody) {
  const subjectKey = exceptionKey(bagId,command,user);
  const now = new Date();
  const attempt = {
    action:command.action, eventId:String(command.eventId || '').slice(0,200), actor:user._id,
    driverId:command.driverId, deliveryId:command.deliveryId, customerId:command.customerId,
    acquisition:['qr','manual'].includes(command.acquisition) ? command.acquisition : 'unknown',
    scannedAt:evidenceTime(command.scannedAt), occurredAt:evidenceTime(command.occurredAt),
    reason, priorCustody
  };
  // _id also guarantees uniqueness on installations where autoIndex is disabled.
  const _id = new mongoose.Types.ObjectId(subjectKey.slice('movement:'.length, 'movement:'.length + 24));
  const filter = {_id,subjectKey};
  const record = {subjectKey,bagId:normalizeBagId(bagId).slice(0,160),attempt,status:'open',version:1,
    history:[{status:'open',note:reason,actor:user._id,timestamp:now}],createdAt:now,updatedAt:now};
  try {
    const saved = await BagReviewCase.findOneAndUpdate(filter,{$setOnInsert:record},
      {upsert:true,new:true,timestamps:false}).lean();
    return exceptionSummary(saved);
  } catch (error) {
    if (error.code !== 11000) throw error;
    const saved = await BagReviewCase.findOne(filter).lean();
    if (!saved) throw error;
    return exceptionSummary(saved);
  }
}

function authorizeMovement(action, role) {
  const driverActions = ['accept','accept_transfer','offer_transfer','deliver','collect'];
  const warehouseActions = ['observe_warehouse','pack','cancel_handover','receive','start_cleaning','release','quarantine','repair','retire'];
  if (![...driverActions,...warehouseActions].includes(action)) throw Object.assign(new Error('Unsupported bag movement.'),{statusCode:400});
  const allowed = driverActions.includes(action) ? role === 'driver' :
    ['super_admin','admin','manager'].includes(role) || (role === 'store_keeper' && action !== 'retire') || (role === 'dispatcher' && action === 'pack');
  if (!allowed) throw Object.assign(new Error('Permission denied for this bag movement.'),{statusCode:403});
}

export async function moveBag(bagId,command,user) {
  authorizeMovement(command.action,user.role);
  if (typeof command.eventId !== 'string' || !command.eventId || command.eventId.length > 200) throw Object.assign(new Error('A stable movement event ID is required.'),{statusCode:400});
  for(const value of [command.driverId,command.deliveryId])if(value&&!mongoose.isValidObjectId(value))throw Object.assign(new Error('Invalid driver or delivery reference.'),{statusCode:400});
  if(command.driverId){const target=await User.findById(command.driverId).select('role isActive');if(!target||target.role!=='driver'||!target.isActive)throw Object.assign(new Error('Select an active driver.'),{statusCode:400});command={...command,driverId:new mongoose.Types.ObjectId(String(command.driverId))};}
  const name=[user.profile?.firstName,user.profile?.lastName].filter(Boolean).join(' ')||user.name||user.role;
  const actor={_id:user._id,role:user.role,name};
  if(command.action==='deliver'&&!command.deliveryId)throw Object.assign(new Error('Delivery is required.'),{statusCode:400});
  const run = async session => {
    if (['deliver','collect'].includes(command.action) && command.deliveryId) {
      const query = Delivery.findById(command.deliveryId);
      if (session) query.session(session);
      command = bindDelivery(command,user,await query.select('driver customerId customerName'));
    }
    const cases = BagReviewCase.findOne({subjectKey:exceptionKey(bagId,command,user)});
    if (session) cases.session(session);
    const prior = await cases.lean();
    if (prior) throw caseError(exceptionSummary(prior));
    return executeBagMovement(repository(session),bagId,command,actor);
  };
  let result;
  try {
    if (command.action==='deliver' && reportingCaptureEnabled()) {
      return await withReportingEvents(async (session,enqueue) => {
        const movement = await run(session);
        if (!movement.duplicate) {
          const affected = affectedBagDeliveries(movement.bag,command.eventId);
          const existing = await Delivery.find({_id:{$in:affected}}).session(session).select('_id').lean();
          await recordReportingDeliveryChanges(session,enqueue,existing.map(row=>row._id),Delivery.collection);
        }
        return movement;
      });
    }
    result = await run();
  } catch (error) {
    if (!error.reviewableBagFault) throw error;
    // A rejected movement aborts its optional reporting transaction. Store the
    // immutable case outside that transaction before reporting it to the caller.
    const summary = await recordBagException(bagId,command,user,error.message,error.priorCustody);
    throw caseError(summary);
  }
  // Bag state + receipt are authoritative and atomic. Updating the related
  // delivery is retryable from that same receipt, never from all historical uses.
  if(command.action==='receive'){
    const receipt=result.bag.history.find(event=>event.eventId===command.eventId);
    if(receipt?.before?.currentDelivery){
      await Delivery.updateOne({_id:receipt.before.currentDelivery,'bagReturnReceipts.eventId':{$ne:receipt.eventId}},{$push:{bagReturnReceipts:{bagId:result.bag.bagId,eventId:receipt.eventId,receivedAt:receipt.timestamp}}});
      await Delivery.updateOne({_id:receipt.before.currentDelivery,'bagAssignment.bagId':result.bag.bagId,'bagAssignment.status':{$ne:'returned'}},{$set:{'bagAssignment.status':'returned','bagAssignment.returnedAt':receipt.timestamp}});
    }
  }
  return result;
}
