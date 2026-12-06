import test from 'node:test';
import assert from 'node:assert/strict';
import { followUpRequest, existingFollowUp } from './collectionFollowUp.js';
import { collectionListFilter } from './collectionOperations.js';
import { projectPickup } from './collectionPickup.js';

const now = new Date('2026-12-04T15:15:00Z');
const record = {
  _id: 'attempt', type: 'Collection', status: 'completed', updatedAt: now,
  customerId: 'MANUAL-ONE', customerName: 'Sample', address: 'Sample court', driver: 'former-driver',
  scheduledTime: '2026-12-01T00:00:00+04:00', proof: { images: ['sample.jpg'] },
  collectionDetails: { noBagsAvailable: true, completionReceipt: { occurredAt: '2026-12-04T18:00:00+04:00' } },
  collectionRequest: { customerSource: 'manual', phone: 'example', refundRequestedAfterCollection: true },
};
const actor = { _id: 'requester' };
const input = { driverId: 'new-driver', collectionDate: '2026-12-05', expectedUpdatedAt: now.toISOString(), eventId: 'fixture-event-1' };
test('linked assigned pickup keeps original stable customer and destination, without copying attempt, evidence or payment', () => {
  const before = structuredClone(record);
  const child = followUpRequest(record, input, actor, null, now);
  assert.equal(child.status, 'assigned');
  assert.equal(child.customerId, record.customerId);
  assert.equal(child.driver, input.driverId);
  assert.equal(child.collectionRequest.previousAttemptId, record._id);
  assert.equal(child.collectionRequest.refundRequestedAfterCollection, true);
  assert.deepEqual(child.collectionRequest.assignedServiceDates, [input.collectionDate]);
  assert.equal(child.proof, undefined);
  assert.equal(child.collectionDetails, undefined);
  assert.equal(child.collectionRefund, undefined);
  assert.deepEqual(record,before);
});
test('no-bag eligibility, version and Dubai calendar including actual occurrence and historical precision', () => {
  const write = (row, body) => followUpRequest(row, body, actor, null, now);
  for (const patch of [{ collectionArchive: {archivedAt: now} }, {status:'cancelled'}, {collectionDetails:{}},
    {collectionDetails:{noBagsAvailable:true,syncReview:{eventId:'held'}}}]) {
    assert.throws(()=>write({...record,...patch},input), /unarchived no-bag/);
  }
  assert.throws(()=>write(record,{...input,expectedUpdatedAt:'2026-12-01'}), /changed/);
  assert.throws(()=>write(record,{...input,collectionDate:'2026-12-04'}), /after the original/);
  assert.throws(()=>write(record,{...input,collectionDate:'2026-12-06'}), /Tuesday/);
  assert.throws(()=>write(record,{...input,collectionDate:'2026-12-06',reason:'Customer asked for Sunday'}), /Tuesday, Friday or Saturday/);
  const historical = {...record,collectionDetails:{noBagsAvailable:true,manualReport:{businessDate:'2026-12-05'}}};
  assert.throws(()=>write(historical,input), /after the original/);
  assert.throws(()=>write({...record,address:''},input), /collection address/);
});
test('only exact internal customer supplies a missing historical address', () => {
  const historical = {...record,address:'',collectionRequest:{customerSource:'internal'},gpsLocation:{lat:1,lng:2}};
  assert.throws(()=>followUpRequest(historical,input,actor,{customerId:'other',address:'Wrong'},now), /collection address/);
  const child = followUpRequest(historical,input,actor,{customerId:record.customerId,address:'Current sample address'},now);
  assert.equal(child.address,'Current sample address');
  assert.equal(child.gpsLocation,undefined);
});
test('replay of the same user, original, operation, date and driver returns the durable linked id', () => {
  const linked = {...record,collectionRequest:{followUpId:'next'},timeline:[{operationId:input.eventId,status:'collection_follow_up_scheduled',actor:{id:actor._id},
    newValues:{followUpId:'next',driverId:input.driverId,collectionDate:input.collectionDate,reason:''}}]};
  assert.equal(existingFollowUp(linked,input,actor),'next');
  for (const patch of [{driverId:'other'}, {collectionDate:'2026-12-08'}, {reason:'changed'}]) assert.throws(()=>existingFollowUp(linked,{...input,...patch},actor), /different update/);
  assert.throws(()=>existingFollowUp(linked,input,{_id:'other'}), /different update/);
  assert.throws(()=>existingFollowUp(linked,{...input,eventId:'other'},actor), /already scheduled/);
});
test('No bags queue excludes linked and archived attempts; export shares same filters', () => {
  const query = {view:'no_bags',dateFrom:'2026-12-01',search:'Sample',driver:'unassigned'};
  const filter = collectionListFilter(query);
  assert.equal(filter['collectionRequest.followUpId'], null);
  assert.equal(filter['collectionArchive.archivedAt'], null);
  assert.equal(filter['collectionDetails.noBagsAvailable'],true);
  assert.equal(filter['collectionDetails.syncReview.eventId'],null);
  assert.deepEqual(filter.status,{$ne:'cancelled'});
  assert.equal(filter.driver,null);
  assert.ok(filter.scheduledTime.$gte);
  assert.ok(filter.$or);
  assert.equal(collectionListFilter({...query,view:'history'})['collectionRequest.followUpId'],undefined);
});
test('attempt note only comes from the timeline entry matching the saved receipt', () => {
  const occurredAt = '2026-12-04T15:10:00.000Z';
  const timeline = [{operationId:'one-result',newValues:{noBagsAvailable:true},notes:'No bag outside by Driver A. Attempt: '+occurredAt+'. Door was clear.'}];
  const collectionDetails = {noBagsAvailable:true,completionReceipt:{eventId:'one-result',actorName:'Driver A',occurredAt}};
  assert.equal(projectPickup({...record,timeline,collectionDetails}).attemptNote,'Door was clear.');
  assert.equal(projectPickup({...record,timeline:[],collectionDetails}).attemptNote,null);
});
