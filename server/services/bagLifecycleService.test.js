import test from 'node:test';
import assert from 'node:assert/strict';
import {planBagMovement,executeBagMovement,BAG_STATES} from './bagLifecycleService.js';
import {auditBagInventory} from './bagInventoryAudit.js';
import {latestBagUseException} from './bagDispatchPolicy.js';
import {buildBagWorkspace,compareStockCount} from './bagOperationsService.js';
const operator={_id:'warehouse',role:'store_keeper',name:'Warehouse'};
const driver={_id:'driver',role:'driver',name:'Driver'};
const bag=(values={})=>({_id:'b1',bagId:'BAG-0001',status:'available',location:'warehouse',condition:'good',quantity:1,history:[],...values});
const command=(action,values={})=>({action,eventId:'event-1',note:'Physical evidence',...values});
const apply=(b,plan)=>{const after={...b,...plan.set,custodyVersion:(b.custodyVersion||0)+1,history:[...(b.history||[]),plan.event]};for(const key of Object.keys(plan.unset))delete after[key];return after;};

test('legacy stock is never automatically ready; observation needs physical evidence',()=>{
  assert.throws(()=>planBagMovement(bag(),command('release',{inspected:true}),operator),/legacy_unverified/);
  assert.throws(()=>planBagMovement(bag(),command('observe_warehouse'),operator),/physical bag/);
  const p=planBagMovement(bag(),command('observe_warehouse',{inspected:true}),operator);
  assert.equal(p.set.lifecycleState,'received');assert.equal(p.set.status,'maintenance');
});
test('full loop preserves the previous holder, cleaning and separate warehouse receipt',()=>{
  let b=bag();
  const transition=(action,actor,extra={})=>{const p=planBagMovement(b,command(action,{eventId:`${action}:${b.history.length}`,...extra}),actor);b=apply(b,p);};
  transition('observe_warehouse',operator,{inspected:true});transition('release',operator,{inspected:true});
  transition('pack',operator,{driverId:'driver'});assert.equal(b.location,'warehouse');
  transition('accept',driver);assert.equal(b.location,'driver');
  transition('deliver',driver,{deliveryId:'d1',customerId:'c1'});assert.equal(b.location,'customer');
  transition('collect',driver,{customerId:'c1'});assert.equal(b.location,'driver');assert.equal(b.status,'in_use');
  transition('receive',operator);assert.equal(b.lifecycleState,'received');assert.equal(b.lastCustomer.customerId,'c1');assert.equal(b.status,'maintenance');
  assert.equal(b.history.at(-1).before.location,'driver');transition('release',operator,{inspected:true});assert.equal(b.lifecycleState,'ready');
});
test('driver cannot claim warehouse receipt or accept another driver handover',()=>{
  assert.throws(()=>planBagMovement(bag({lifecycleState:'collected'}),command('receive'),driver),/permission/);
  assert.throws(()=>planBagMovement(bag({lifecycleState:'packed',pendingHandover:{driver:'other'}}),command('accept'),driver),/nominated/);
});
test('dispatch can hand unready stock to a driver and only admins see its audit after use',()=>{
  const dispatcher={_id:'dispatch',role:'dispatcher',name:'Dispatcher'};
  const pack=command('pack',{eventId:'handover:fixture',driverId:'driver',dispatcherHandover:true});
  const original=bag({lifecycleState:'cleaning',status:'maintenance',isFlagged:false});
  const prepared=apply(original,planBagMovement(original,pack,dispatcher));
  assert.equal(prepared.location,'warehouse');
  assert.equal(latestBagUseException(prepared.history),null);
  assert.throws(()=>planBagMovement(prepared,command('accept'),{...driver,_id:'another'}),/nominated/);
  const accepted=apply(prepared,planBagMovement(prepared,command('accept'),driver));
  const delivered=apply(accepted,planBagMovement(accepted,command('deliver',{eventId:'delivery',deliveryId:'d1',customerId:'c1',physicalScan:true}),driver));
  const collected=apply(delivered,planBagMovement(delivered,command('collect',{eventId:'collection',customerId:'c1'}),driver));
  const received=apply(collected,planBagMovement(collected,command('receive',{eventId:'receipt'}),operator));
  assert.equal(received.isFlagged,false);
  assert.equal(received.lifecycleState,'received');
  assert.equal(latestBagUseException(received.history).previousState,'cleaning');
  assert.equal(latestBagUseException(received.history).usedBy,'Driver');
  assert.equal(latestBagUseException(received.history).preparedBy,'Dispatcher');
  const snapshot={bags:[received],users:[driver],customers:[{customerId:'c1'}],deliveries:[],scans:[]};
  assert.ok(!buildBagWorkspace(snapshot).bags[0].reasons.includes('used_before_ready'));
  assert.ok(buildBagWorkspace(snapshot,[],new Date(),{includeUseExceptions:true}).bags[0].reasons.includes('used_before_ready'));
});
test('dispatcher readiness exception keeps custody safeguards and warehouse release rules',()=>{
  const dispatcher={_id:'dispatch',role:'dispatcher'};
  const pack=command('pack',{eventId:'handover:fixture',driverId:'driver',dispatcherHandover:true});
  for(const original of [bag({lifecycleState:'outbound',location:'driver'}),bag({lifecycleState:'packed'}),
      bag({lifecycleState:'retired'}),bag({isActive:false}),bag({assignedTo:{driver:'other'}})]){
    assert.throws(()=>planBagMovement(original,pack,dispatcher),/handover|assignment|inactive/);
  }
  const damaged=bag({lifecycleState:'quarantined',status:'maintenance',condition:'poor',isFlagged:true});
  assert.throws(()=>planBagMovement(damaged,{...pack,dispatcherHandover:false},operator),/quarantined/);
  const prepared=apply(damaged,planBagMovement(damaged,pack,dispatcher));
  const cancelled=apply(prepared,planBagMovement(prepared,command('cancel_handover'),operator));
  assert.equal(cancelled.lifecycleState,'quarantined');
  assert.equal(cancelled.status,'maintenance');
  assert.equal(cancelled.isFlagged,true);
  assert.equal(cancelled.pendingHandover,undefined);
  assert.equal(latestBagUseException(cancelled.history),null);
  const oldStock=bag({status:'maintenance'});
  const packedOld=apply(oldStock,planBagMovement(oldStock,pack,dispatcher));
  const cancelledOld=apply(packedOld,planBagMovement(packedOld,command('cancel_handover'),operator));
  assert.equal(cancelledOld.lifecycleState,undefined);
  assert.equal(cancelledOld.status,'maintenance');
});
test('a physical delivery scan from unready warehouse stock is audited without changing the driver flow',()=>{
  const delivery=command('deliver',{deliveryId:'d1',customerId:'c1',physicalScan:true});
  const unready=bag({lifecycleState:'received',status:'maintenance'});
  const delivered=apply(unready,planBagMovement(unready,delivery,driver));
  assert.equal(delivered.location,'customer');
  assert.equal(latestBagUseException(delivered.history).action,'deliver');
  const ready=bag({lifecycleState:'ready'});
  assert.equal(latestBagUseException(apply(ready,planBagMovement(ready,delivery,driver)).history),null);
});
test('a confirmed dispatcher scan replaces recorded customer or driver custody in one preparation',()=>{
  const dispatcher={_id:'dispatch',role:'dispatcher',name:'Dispatcher'};
  const c=command('pack',{eventId:'handover:corrected',driverId:'driver',dispatcherHandover:true,physicalScan:true,expectedVersion:7});
  for(const [location,lifecycleState] of [['customer','with_customer'],['driver','outbound'],['driver','collected']]){
    const original=bag({location,lifecycleState,status:'in_use',custodyVersion:7,currentDelivery:'previous-delivery',
      assignedTo:{driver:'previous-driver',customer:{customerId:'previous-customer'}},pendingHandover:{driver:'other',transfer:true}});
    assert.throws(()=>planBagMovement(original,{...c,physicalScan:false},dispatcher),/warehouse/);
    assert.throws(()=>planBagMovement(original,{...c,expectedVersion:6},dispatcher),/Refresh/);
    const prepared=apply(original,planBagMovement(original,c,dispatcher));
    assert.equal(prepared.location,'warehouse');
    assert.equal(prepared.lifecycleState,'packed');
    assert.equal(prepared.status,'assigned');
    assert.equal(prepared.pendingHandover.driver,'driver');
    assert.equal(prepared.pendingHandover.transfer,undefined);
    assert.equal(prepared.assignedTo,undefined);
    assert.equal(prepared.currentDelivery,undefined);
    assert.equal(prepared.lastCustomer.customerId,'previous-customer');
    assert.equal(prepared.history[0].reassignment.fromLocation,location);
    assert.equal(prepared.history[0].reassignment.fromDelivery,'previous-delivery');
    assert.deepEqual(planBagMovement(prepared,c,dispatcher),{duplicate:true});
    assert.throws(()=>planBagMovement(prepared,command('accept'),{...driver,_id:'previous-driver'}),/nominated/);
    const accepted=apply(prepared,planBagMovement(prepared,command('accept'),driver));
    assert.equal(accepted.assignedTo.driver,'driver');
    assert.equal(latestBagUseException(accepted.history).custodyCorrected,true);
    const cancelled=apply(prepared,planBagMovement(prepared,command('cancel_handover'),operator));
    assert.equal(cancelled.location,'warehouse');
    assert.equal(cancelled.lifecycleState,'received');
    assert.equal(cancelled.pendingHandover,undefined);
    assert.equal(cancelled.assignedTo,undefined);
  }
  assert.throws(()=>planBagMovement(bag({location:'driver',status:'retired',custodyVersion:7}),c,dispatcher),/Retired/);
});
test('cleaning and damage cannot be bypassed by release or retirement',()=>{
  assert.throws(()=>planBagMovement(bag({lifecycleState:'received'}),command('release'),operator),/inspection/);
  assert.throws(()=>planBagMovement(bag({lifecycleState:'received',condition:'poor'}),command('release',{inspected:true}),operator),/Damaged/);
  assert.throws(()=>planBagMovement(bag({lifecycleState:'ready'}),command('retire'),operator),/Manager/);
});
test('damage requires evidence and repair returns to cleaning, not available',()=>{
  assert.throws(()=>planBagMovement(bag({lifecycleState:'ready'}),command('quarantine'),operator),/photo/);
  const p=planBagMovement(bag({lifecycleState:'ready'}),command('quarantine',{proofPhotoUrl:'https://example.test/photo.jpg'}),operator);
  assert.equal(p.set.lifecycleState,'quarantined');assert.equal(p.set.condition,'poor');
  const repair=planBagMovement(apply(bag(),p),command('repair',{eventId:'repair',inspected:true}),operator);
  assert.equal(repair.set.lifecycleState,'received');assert.notEqual(repair.set.status,'available');
});
test('transfer does not change custody until receiving driver accepts',()=>{
  const original=bag({lifecycleState:'collected',location:'driver',assignedTo:{driver:'driver'}});
  const offered=apply(original,planBagMovement(original,command('offer_transfer',{driverId:'other'}),driver));
  assert.equal(offered.assignedTo.driver,'driver');
  const received=planBagMovement(offered,command('accept_transfer',{eventId:'transfer-receipt'}),{...driver,_id:'other'});
  assert.equal(received.set.assignedTo.driver,'other');assert.equal(received.set.lifecycleState,undefined);
});
test('stable event retry cannot move a bag twice or reuse another actor/action',()=>{
  const c=command('observe_warehouse',{inspected:true});const original=bag();const committed=apply(original,planBagMovement(original,c,operator));
  assert.deepEqual(planBagMovement(committed,c,operator),{duplicate:true});
  assert.throws(()=>planBagMovement(committed,{...c,action:'release'},operator),/already used/);
  assert.throws(()=>planBagMovement(committed,c,{...operator,_id:'other'}),/already used/);
});
test('stale screen versions fail rather than overwrite a more recent movement',()=>{
  assert.throws(()=>planBagMovement(bag({custodyVersion:3}),command('observe_warehouse',{expectedVersion:2,inspected:true}),operator),/changed/);
});
test('concurrent distinct movements do not overwrite one another',async()=>{
  let current=bag();let commits=0;
  const repo={find:async()=>structuredClone(current),commit:async(read,p)=>{if(commits++)return null;current=apply(current,p);return current;}};
  const outcomes=await Promise.allSettled([executeBagMovement(repo,'BAG-0001',command('observe_warehouse',{inspected:true}),operator),executeBagMovement(repo,'BAG-0001',command('observe_warehouse',{inspected:true,eventId:'another'}),operator)]);
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);assert.equal(current.history.length,1);
});
test('concurrent identical movement retries return one committed receipt',async()=>{
  let current=bag();let commits=0;
  const repo={find:async()=>structuredClone(current),commit:async(read,p)=>{if(commits++)return null;current=apply(current,p);return current;}};
  const results=await Promise.all([1,2].map(()=>executeBagMovement(repo,'BAG-0001',command('observe_warehouse',{inspected:true}),operator)));
  assert.equal(current.history.length,1);assert.equal(results.filter(r=>r.duplicate).length,1);
});
test('unknown scans do not provision inventory',async()=>{
  let writes=0;await assert.rejects(()=>executeBagMovement({find:async()=>null,commit:async()=>writes++},'BAG_9999',command('collect'),driver),/Bag BAG-9999 is not registered/);assert.equal(writes,0);
});

test('physical delivery scan reassigns a previous customer and preserves the custody audit',()=>{
  const oldCustomer={customerId:'old',customerName:'Previous customer'};
  const original=bag({lifecycleState:'with_customer',location:'customer',currentDelivery:'old-stop',assignedTo:{driver:'old-driver',customer:oldCustomer}});
  const c=command('deliver',{customerId:'new',customerName:'New customer',deliveryId:'new-stop',physicalScan:true});
  const p=planBagMovement(original,c,driver);
  assert.equal(p.set.assignedTo.customer.customerId,'new');
  assert.equal(p.event.reassignment.fromCustomer.customerId,'old');
  assert.equal(p.event.reassignment.fromDelivery,'old-stop');
  assert.equal(p.event.before.assignedTo.driver,'old-driver');
  assert.equal(p.event.assignedBy.user,'driver');
  assert.deepEqual(planBagMovement(apply(original,p),c,driver),{duplicate:true});
});
test('physical delivery scan is authoritative from every lifecycle state and keeps prior evidence',()=>{
  const c=command('deliver',{customerId:'new',deliveryId:'new-stop',physicalScan:true});
  for(const state of [...BAG_STATES,undefined]){
    const original=bag({lifecycleState:state,status:'retired',isActive:false,condition:'poor',isFlagged:true,location:'driver',quantity:5,assignedTo:{driver:'other',customer:{customerId:'old'}},pendingHandover:{driver:'other'}});
    const p=planBagMovement(original,c,driver);const next=apply(original,p);
    assert.equal(next.lifecycleState,'with_customer');assert.equal(next.status,'in_use');assert.equal(next.assignedTo.customer.customerId,'new');assert.equal(next.assignedTo.driver,'driver');assert.equal(next.location,'customer');assert.equal(next.isActive,true);assert.equal(next.quantity,1);assert.equal(next.pendingHandover,undefined);
    assert.equal(next.condition,'poor');assert.equal(next.isFlagged,true);assert.equal(p.event.before.isActive,false);assert.equal(p.event.before.quantity,5);assert.equal(p.event.before.assignedTo.driver,'other');assert.equal(p.event.physicalScan,true);
  }
});
test('non-scan requests still cannot revive retired stock, override driver custody or deliver damage',()=>{
  const c=command('deliver',{customerId:'new',deliveryId:'new-stop'});
  assert.throws(()=>planBagMovement(bag({lifecycleState:'retired',isActive:false}),c,driver),/inactive/);
  assert.throws(()=>planBagMovement(bag({lifecycleState:'outbound',location:'driver',assignedTo:{driver:'other'}}),c,driver),/another driver/);
  assert.throws(()=>planBagMovement(bag({lifecycleState:'outbound',condition:'poor'}),c,driver),/damaged/);
});
test('unknown physical delivery creates its initial customer custody and audit together',async()=>{
  let created=null;
  const repo={find:async()=>created,create:async(b,p)=>{created=apply(b,p);return created;},commit:async()=>assert.fail('unknown bag must be one insert')};
  const c=command('deliver',{customerId:'new',deliveryId:'new-stop',physicalScan:true});
  const result=await executeBagMovement(repo,'bag_00077',c,driver);
  assert.equal(result.bag.bagId,'BAG-00077');assert.equal(result.bag.status,'in_use');assert.equal(result.bag.history[0].before.state,'unregistered');assert.equal(result.bag.history[0].registeredFromScan,true);
  assert.equal((await executeBagMovement(repo,'BAG-00077',c,driver)).duplicate,true);assert.equal(created.history.length,1);
});
test('concurrent identical first scans create only one bag and one custody event',async()=>{
  let current=null,creates=0;const repo={find:async()=>current,create:async(b,p)=>{if(current)return null;creates++;current=apply(b,p);return current;}};
  const c=command('deliver',{customerId:'new',deliveryId:'stop',physicalScan:true});
  const outcomes=await Promise.all([executeBagMovement(repo,'BAG-00077',c,driver),executeBagMovement(repo,'BAG-00077',c,driver)]);assert.equal(creates,1);assert.equal(current.history.length,1);assert.equal(outcomes.filter(o=>o.duplicate).length,1);
});
test('a stored assignment without a physical scan cannot overwrite a different customer',()=>{
  const b=bag({assignedTo:{customer:{customerId:'old'}}});
  assert.throws(()=>planBagMovement(b,command('deliver',{customerId:'new',deliveryId:'new-stop'}),driver),/Scan the physical bag/);
});
test('offline evidence cannot overwrite a newer physical handover',()=>{
  const b=bag({lifecycleState:'outbound',location:'driver',assignedTo:{driver:'driver'},verifiedAt:new Date('2026-10-22T10:00:00Z')});
  assert.throws(()=>planBagMovement(b,command('deliver',{customerId:'c1',deliveryId:'d1',occurredAt:'2026-10-21T10:00:00Z'}),driver,new Date('2026-10-22T11:00:00Z')),/predates/);
});
test('stock comparison preserves leading zeros, ignores duplicate scans, and does not mutate stock',()=>{
  const bags=[bag({bagId:'BAG-00001'})],copy=structuredClone(bags);
  const result=compareStockCount(bags,['bag-0001','bag-0001']);
  assert.deepEqual(result.missingCodes,['BAG-00001']);assert.deepEqual(result.unexpectedCodes,['BAG-0001']);assert.equal(result.duplicateScans,1);assert.deepEqual(bags,copy);
});
test('audit and customer balances never turn legacy associations into confirmed holdings',()=>{
  const source={bags:[bag({status:'assigned',assignedTo:{customer:{customerId:'c1',customerName:'Customer'}}})],customers:[{customerId:'c1'}],users:[],deliveries:[],scans:[]};
  const before=structuredClone(source);const view=buildBagWorkspace(source);
  assert.equal(view.customers[0].confirmed,0);assert.equal(view.customers[0].ambiguous,1);assert.equal(view.summary.verifiedRecords,0);assert.deepEqual(source,before);
  assert.ok(auditBagInventory(source).findings.some(f=>f.code==='custody_ambiguous'));
});
