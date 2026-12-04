// Staging-only policy snapshot from backend PR #259, commit 7408d41.
// Keep the custody/proof behavior aligned with the reviewed mobile PRs.
import { createHash } from 'node:crypto';
import { normalizeBagId,isStandardBagId,effectiveBagState } from './bagInventoryAudit.js';
export const BAG_STATES=['ready','packed','outbound','with_customer','collected','received','cleaning','quarantined','retired'];
const id=v=>String(v?._id??v??'');
const fault=(message,statusCode=409)=>Object.assign(new Error(message),{statusCode,reviewableBagFault:statusCode!==403});
const warehouseRoles=new Set(['super_admin','admin','manager','store_keeper']);
export const bagCommandFingerprint=(command,actor)=>createHash('sha256').update(JSON.stringify({action:command.action,actor:id(actor._id),driverId:id(command.driverId),deliveryId:id(command.deliveryId),customerId:command.customerId||'',inspected:command.inspected===true})).digest('hex');

// Pure transition policy. The store commits state and the event together in one
// atomic bag-document update; no transaction-capable Mongo deployment is required.
export function planBagMovement(bag,command,actor,now=new Date()) {
  const {action}=command;
  if(!command.eventId||typeof command.eventId!=='string'||command.eventId.length>200)throw fault('A stable movement event ID is required.',400);
  const fingerprint=bagCommandFingerprint(command,actor);
  const prior=(bag.history||[]).find(h=>h.eventId===command.eventId);
  if(prior){if(prior.fingerprint!==fingerprint)throw fault('Movement ID already used for a different action.');return {duplicate:true};}
  if (!isStandardBagId(bag.bagId)) throw fault('Invalid or placeholder bag label. Check the full printed ID.',400);
  let occurredAt=now;
  if(command.occurredAt){
    occurredAt=new Date(command.occurredAt);
    if(!Number.isFinite(occurredAt.getTime())||occurredAt.getTime()>now.getTime()+60000)throw fault('Movement capture time is invalid. Check the device clock.',400);
    if(bag.lifecycleState&&bag.verifiedAt&&occurredAt.getTime()<new Date(bag.verifiedAt).getTime()-60000)throw fault('Offline movement predates a newer physical handover. Review custody before retrying.');
  }
  if(bag.custodyVersion!=null&&(!Number.isInteger(bag.custodyVersion)||bag.custodyVersion<0))throw fault('Invalid custody version. Reconcile this record before movement.');
  if(bag.isActive===false||bag.status==='retired')throw fault('Retired or inactive bags cannot re-enter circulation.');
  if(command.expectedVersion!=null&&command.expectedVersion!==(bag.custodyVersion||0))throw fault('Bag changed since it was opened. Refresh before confirming.');
  const state=effectiveBagState(bag);
  const isWarehouse=warehouseRoles.has(actor.role);
  const isDriver=actor.role==='driver';
  const ownDriver=id(bag.assignedTo?.driver)===id(actor._id);
  const note=typeof command.note==='string'?command.note.trim():'';
  if(note.length>2000)throw fault('Evidence notes must be at most 2,000 characters.',400);
  const set={}; const unset={};
  const warehouse=()=>{if(!isWarehouse)throw fault('Warehouse receiving permission is required.',403);};
  const requireState=(...allowed)=>{if(!allowed.includes(state))throw fault(`Cannot ${action.replaceAll('_',' ')} a bag in ${state}.`);};
  const clearAssignment=()=>{set.lastCustomer=bag.assignedTo?.customer||bag.lastCustomer||null;unset.assignedTo='';unset.currentDelivery='';unset.pendingHandover='';};
  const outstandingCustomer = !!(bag.assignedTo?.customer?.customerId || bag.currentDelivery || bag.location === 'customer');
  const requireNoCustomer = () => {
    if (outstandingCustomer) throw fault('A customer association is still outstanding. Record collection and warehouse receipt before reuse.');
  };
  const requireCamera = () => {
    const captured = new Date(command.scannedAt);
    if (command.acquisition !== 'qr' || !command.scannedAt || !Number.isFinite(+captured) || captured > now) {
      throw fault('A camera scan of this label is required. Manual or missing scan evidence needs review.');
    }
    if (bag.verifiedAt && +captured < +new Date(bag.verifiedAt) - 60000) {
      throw fault('The camera scan predates a newer bag movement. Review custody before retrying.');
    }
  };
  if(action==='observe_warehouse'){
    warehouse();requireState('legacy_unverified');if(!note||command.inspected!==true)throw fault('Confirm the physical bag and provide opening-count evidence.',400);
    requireNoCustomer();
    if (bag.location === 'driver' || bag.assignedTo?.driver || bag.pendingHandover?.driver) throw fault('This bag has a recorded driver handover. Reconcile custody before opening stock.');
    if(bag.quantity!=null&&bag.quantity!==1)throw fault('This tag represents an unresolved quantity. Reconcile individual physical tags first.');
    set.lifecycleState=bag.condition==='poor'?'quarantined':'received';set.location='warehouse';set.status='maintenance';set.quantity=1;clearAssignment();
  }else if(action==='pack'){
    // Owner (2026-11-23): dispatchers can prepare ready warehouse bags only;
    // receipt, cleaning, repair and the receiving driver's acceptance stay separate.
    if(actor.role!=='dispatcher')warehouse();requireState('ready');if(bag.location!=='warehouse')throw fault('Receive this bag at the warehouse before preparing a handover.');if(!command.driverId)throw fault('Select the receiving driver.',400);
    requireNoCustomer();
    if (bag.assignedTo?.driver || bag.pendingHandover?.driver) throw fault('A recorded driver assignment must be reconciled before packing.');
    if(bag.isFlagged||bag.condition==='poor')throw fault('Flagged or damaged stock cannot be dispatched.');
    set.lifecycleState='packed';set.status='assigned';set.pendingHandover={driver:command.driverId,preparedBy:actor._id,preparedAt:now,eventId:command.eventId};
  }else if(action==='accept'){
    if(!isDriver)throw fault('Driver permission is required to accept a handover.',403);
    requireState('packed');
    if(id(bag.pendingHandover?.driver)!==id(actor._id))throw fault('Only the nominated driver may accept this bag.');
    requireNoCustomer();
    if (bag.location !== 'warehouse' || bag.isFlagged || bag.condition === 'poor') throw fault('Only usable stock prepared at the warehouse can be accepted.');
    set.lifecycleState='outbound';set.location='driver';set.status='assigned';set.assignedTo={driver:actor._id,assignedBy:bag.pendingHandover.preparedBy,assignmentTime:now};unset.pendingHandover='';
  }else if(action==='cancel_handover'){
    warehouse();requireState('packed');if(!note)throw fault('Record why the prepared handover is cancelled.',400);
    set.lifecycleState='ready';set.status='available';unset.pendingHandover='';
  }else if(action==='deliver'){
    if(!isDriver)throw fault('Driver permission is required for delivery.',403);
    if(!command.customerId||!command.deliveryId)throw fault('The delivery needs a recorded customer before bag custody can be confirmed.');
    requireNoCustomer();
    requireState('outbound');
    if (bag.location !== 'driver' || !ownDriver) throw fault('The bag is not in this driver’s accepted custody.');
    if (bag.pendingHandover?.driver) throw fault('A pending driver transfer must be settled before delivery.');
    if (bag.quantity !== 1 || bag.isFlagged || bag.condition === 'poor' || bag.status === 'maintenance') throw fault('Only one usable physical bag may be delivered.');
    requireCamera();
    set.lifecycleState='with_customer';set.location='customer';set.status='in_use';set.currentDelivery=command.deliveryId;
    set.assignedTo={driver:actor._id,customer:{customerId:command.customerId,customerName:command.customerName||''},assignmentTime:now,expectedReturn:command.expectedReturn||null};
  }else if(action==='collect'){
    if(!isDriver)throw fault('Only the collecting driver can record pickup.',403);
    if(command.deliveryId&&!command.customerId)throw fault('The collection needs a recorded customer before bag custody can be confirmed.');
    if(command.customerId&&bag.assignedTo?.customer?.customerId&&bag.assignedTo.customer.customerId!==command.customerId)throw fault('The scanned bag belongs to a different customer. Review this exception.');
    requireState('with_customer');
    if (bag.location !== 'customer' || !bag.assignedTo?.customer?.customerId || bag.quantity !== 1) throw fault('A single customer-held bag is required for collection.');
    requireCamera();
    set.lifecycleState='collected';set.location='driver';set.status='in_use';set.assignedTo={...bag.assignedTo,driver:actor._id};
  }else if(action==='receive'){
    warehouse();requireState('collected','outbound');if (state==='outbound') requireNoCustomer();if (bag.location!=='driver') throw fault('Warehouse receipt requires recorded driver custody.');if(!note)throw fault('Receiving evidence or handover note is required.',400);
    set.lifecycleState=bag.condition==='poor'||bag.isFlagged?'quarantined':'received';set.location='warehouse';set.status='maintenance';set.returnedAt=now;set.returnedBy=actor._id;set.returnedByName=actor.name||'';clearAssignment();
  }else if(action==='start_cleaning'){
    warehouse();requireState('received');set.lifecycleState='cleaning';set.status='maintenance';
  }else if(action==='release'){
    warehouse();requireState('received','cleaning');if(command.inspected!==true)throw fault('Confirm cleaning and inspection before release.',400);
    if(bag.condition==='poor'||bag.isFlagged)throw fault('Damaged or flagged bags must be reviewed before release.');
    set.lifecycleState='ready';set.location='warehouse';set.status='available';set.quantity=1;set.isActive=true;
  }else if(action==='quarantine'){
    warehouse();if(bag.location!=='warehouse'||state==='retired')throw fault('Receive the physical bag before quarantine.');
    if(!note||typeof command.proofPhotoUrl!=='string'||!/^https?:\/\//i.test(command.proofPhotoUrl)||command.proofPhotoUrl.length>2000)throw fault('Damage description and photo evidence are required.',400);
    set.lifecycleState='quarantined';set.status='maintenance';set.condition='poor';set.isFlagged=true;set.flagReason=note;set.damageEvidence={description:note,proofPhotoUrl:command.proofPhotoUrl,reportedBy:actor._id,reportedAt:now};
    requireNoCustomer();
    clearAssignment();
  }else if(action==='repair'){
    warehouse();requireState('quarantined');if(!note||command.inspected!==true)throw fault('Record repair findings and confirm inspection.',400);
    set.lifecycleState='received';set.condition='good';set.isFlagged=false;set.flagReason='';set.status='maintenance';
  }else if(action==='retire'){
    if(!['super_admin','admin','manager'].includes(actor.role))throw fault('Manager approval is required to retire a bag.',403);
    if(bag.location!=='warehouse'||state==='retired'||!note)throw fault('Receive the bag at warehouse and provide a retirement reason.');
    requireNoCustomer();
    set.lifecycleState='retired';set.status='retired';set.isActive=false;clearAssignment();
  }else if(action==='offer_transfer'){
    if(!isDriver)throw fault('Driver permission is required to offer a transfer.',403);
    requireState('outbound','collected');
    if(!ownDriver || bag.location !== 'driver')throw fault('Only the current holder can offer to another driver.');
    if(!command.driverId||id(command.driverId)===id(actor._id))throw fault('Select a different receiving driver.',400);
    if(bag.pendingHandover?.driver)throw fault('A pending driver transfer must be settled before another offer.');
    set.pendingHandover={driver:command.driverId,preparedBy:actor._id,preparedAt:now,transfer:true};
  }else if(action==='accept_transfer'){
    if(!isDriver)throw fault('Driver permission is required to accept a transfer.',403);
    requireState('outbound','collected');
    if(bag.location !== 'driver' || !bag.pendingHandover?.transfer || id(bag.pendingHandover.driver)!==id(actor._id)) throw fault('Only the nominated receiving driver can accept.');
    set.assignedTo={...bag.assignedTo,driver:actor._id};unset.pendingHandover='';
  }else throw fault('Unsupported bag movement.',400);
  set.verifiedAt=now;set.updatedAt=now;
  return {set,unset,event:{eventId:command.eventId,fingerprint,eventType:action,status:set.status||bag.status,location:set.location||bag.location,lifecycleState:set.lifecycleState||state,assignedBy:{user:actor._id,name:actor.name||actor.role},assignedTo:action==='pack'?{driver:command.driverId}:set.assignedTo||bag.assignedTo,notes:note,physicalScan:['deliver','collect'].includes(action),proofPhotoUrl:command.proofPhotoUrl||null,before:{state,status:bag.status,location:bag.location,isActive:bag.isActive,condition:bag.condition,isFlagged:bag.isFlagged,pendingHandover:bag.pendingHandover,quantity:bag.quantity??null,assignedTo:bag.assignedTo,currentDelivery:bag.currentDelivery},occurredAt,timestamp:now}};
}

export async function executeBagMovement(repository,bagId,command,actor) {
  const code=normalizeBagId(bagId);
  const bag = await repository.find(code);
  if (!bag) {
    if (!isStandardBagId(code)) throw fault('Invalid or placeholder bag label. Check the full printed ID.', 400);
    throw fault('Bag ' + code + ' is not registered. Check the full printed label, including leading zeros.', 404);
  }
  try {
    const plan = planBagMovement(bag, command, actor);
    if (plan.duplicate) return {bag,duplicate:true};
    if (typeof command.scanCode === 'string') plan.event.scanCode = command.scanCode;
    if (command.deliveryId) plan.event.deliveryId = command.deliveryId;
    if (plan.event.physicalScan) {
      plan.event.acquisition = 'qr';
      plan.event.scannedAt = new Date(command.scannedAt);
    }
    const updated = await repository.commit(bag,plan);
    if (updated) return {bag:updated,duplicate:false};
    const current = await repository.find(code);
    if (current && planBagMovement(current,command,actor).duplicate) return {bag:current,duplicate:true};
    throw fault('Concurrent bag movement detected. Refresh and reconcile before retrying.');
  } catch (error) {
    if (error.reviewableBagFault) error.priorCustody = {
      recordId:bag._id, state:effectiveBagState(bag), location:bag.location,
      driverId:bag.assignedTo?.driver, pendingDriverId:bag.pendingHandover?.driver, customerId:bag.assignedTo?.customer?.customerId,
      deliveryId:bag.currentDelivery, version:bag.custodyVersion
    };
    throw error;
  }
}
