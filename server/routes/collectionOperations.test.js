import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import router from './collections.js';
import Delivery from '../models/Delivery.js';
import User from '../models/User.js';
import BagRefundCase from '../models/BagRefundCase.js';
import { addDaysToDateKey, toBusinessDateKey } from '../utils/businessDate.js';

const id = '507f1f77bcf86cd799439011', ownerId = '507f1f77bcf86cd799439012';
const manager = { _id: id, role: 'manager', email: 'manager@example.test', permissions: { deliveries: true } };
const record = { _id: id, type: 'Collection', status: 'collected', customerId: 'C001', collectionRequest: { refundRequestedAfterCollection: true }, collectionRefund: { version: 2 } };
const assignment = { ownerId, dueDate: '2026-12-01', version: 2, eventId: 'assign-route-001' };
afterEach(() => mock.restoreAll());
function response() { return { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } }; }
async function invoke(path, method, overrides) {
  const handler = router.stack.find(layer => layer.route?.path === path && layer.route.methods[method]).route.stack[0].handle;
  const res = response();
  await handler({ user: manager, params: { id }, body: assignment, query: {}, app: { get: () => undefined }, ...overrides }, res);
  return res;
}
function stubAssignment({ paid = [], activeOwner = true, updated = { _id: id } } = {}) {
  mock.method(Delivery, 'findOne', () => ({ lean: async () => structuredClone(record) }));
  mock.method(Delivery, 'distinct', async () => paid);
  mock.method(BagRefundCase, 'distinct', async () => []);
  mock.method(User, 'findOne', () => ({ select: () => ({ lean: async () => activeOwner ? { ...manager, _id: ownerId } : null }) }));
  return mock.method(Delivery, 'findOneAndUpdate', async () => updated);
}
test('assignment handler restricts writes to management', async () => {
  const res = await invoke('/:id/refund-assignment', 'post', { user: { ...manager, role: 'dispatcher' } });
  assert.equal(res.code, 403);
});
test('demo email denies dispatchers before provider access', async () => {
  const fetcher = mock.method(globalThis, 'fetch', () => assert.fail('Must not send a demo'));
  const denied = await invoke('/refund-email-demo', 'post', { user: { ...manager, role: 'dispatcher' }, body: {} });
  assert.equal(denied.code, 403); assert.equal(fetcher.mock.callCount(), 0);
});
test('portal email and reminder configuration remain management-only', async () => {
  const user = { ...manager, role: 'dispatcher' };
  assert.equal((await invoke('/refund-portal-email', 'post', { user, body: {} })).code, 403);
  assert.equal((await invoke('/refund-escalation-config', 'get', { user })).code, 403);
});
test('assignment handler validates owner and refuses customers already recorded as refunded', async () => {
  let write = stubAssignment({ paid: ['C001'] });
  let res = await invoke('/:id/refund-assignment', 'post');
  assert.equal(res.code, 409); assert.equal(write.mock.callCount(), 0);
  mock.restoreAll(); write = stubAssignment({ activeOwner: false });
  res = await invoke('/:id/refund-assignment', 'post');
  assert.equal(res.code, 400); assert.equal(write.mock.callCount(), 0);
});
test('assignment uses version and unpaid-status guards and never writes payment evidence', async () => {
  const write = stubAssignment();
  const res = await invoke('/:id/refund-assignment', 'post');
  assert.equal(res.code, 200);
  const [filter, update] = write.mock.calls[0].arguments;
  assert.equal(filter['collectionRefund.version'], 2);
  assert.deepEqual(filter['collectionRefund.status'], { $ne: 'refunded' });
  assert.equal(update.$set['collectionRefund.owner'], ownerId);
  assert.equal(update.$set['collectionRefund.reference'], undefined);
  assert.equal(update.$set['collectionRefund.status'], undefined);
});
test('a competing update prevents a stale follow-up from being saved', async () => {
  stubAssignment({ updated: null });
  const res = await invoke('/:id/refund-assignment', 'post');
  assert.equal(res.code, 409);
});
test('possible duplicate creation returns existing cases for review without saving another request', async () => {
  let date = toBusinessDateKey(new Date());
  while (![2, 5, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())) date = addDaysToDateKey(date, 1);
  const existing = { _id: id, customerName: 'Sara', scheduledTime: date, status: 'pending' };
  mock.method(Delivery, 'find', () => ({ select: () => ({ limit: () => ({ lean: async () => [existing] }) }) }));
  const res = await invoke('/', 'post', { body: { customerSource: 'manual', customerName: 'Sara', address: 'Al Quoz', collectionDate: date, refundRequestedAfterCollection: true } });
  assert.equal(res.code, 409);
  assert.equal(res.body.code, 'POSSIBLE_DUPLICATE');
  assert.deepEqual(res.body.duplicates, [existing]);
});
test('existing open requests receive a possible-duplicate review link without changing records', async () => {
  const open = { _id: id, customerName: 'Sara', customerId: 'C001', scheduledTime: new Date('2026-11-26T20:00:00Z'), status: 'pending' };
  const chain = { select() { return this; }, populate() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return this; }, lean: async () => [open] };
  mock.method(Delivery, 'find', () => chain);
  mock.method(Delivery, 'aggregate', async () => [{ open:[{count:1}], all:[{count:1}] }]);
  const check = mock.method(Delivery, 'exists', async () => ({ _id: ownerId }));
  const res = await invoke('/', 'get');
  assert.equal(res.code, 200);
  assert.equal(res.body.data[0].possibleDuplicateId, ownerId);
  assert.deepEqual(check.mock.calls[0].arguments[0]._id, { $ne: id });
  assert.equal(open.possibleDuplicateId, undefined);
});

test('No bags count uses the queue filters across views and skips linked attempts', async () => {
  const chain = {select(){return this},populate(){return this},sort(){return this},skip(){return this},limit(){return this},lean:async()=>[]};
  const select = mock.method(chain, 'select');
  mock.method(Delivery,'find',()=>chain);
  const counts = mock.method(Delivery,'aggregate',async () => [{all:[{count:14}],no_bags:[{count:2}],in_progress:[{count:5}]}]);
  const request = {dateFrom:'2026-12-04',search:'Sample',driver:ownerId,evidence:'photo'};
  const all = await invoke('/', 'get', {query:{...request,view:'all',page:'2',limit:'6'}});
  assert.equal(all.body.total,14);
  assert.equal(all.body.noBagsCount,2);
  assert.equal(all.body.counts.in_progress,5);
  assert.equal(all.body.pages,3);
  const [scope,stage] = counts.mock.calls[0].arguments[0];
  assert.equal(String(scope.$match.driver),ownerId);
  assert.ok(scope.$match.$and && scope.$match.$or && scope.$match.scheduledTime);
  assert.equal(stage.$facet.no_bags[0].$match['collectionRequest.followUpId'],null);
  const onlyAttempts = await invoke('/', 'get', {query:{...request,view:'no_bags'}});
  const selectedFields = select.mock.calls.filter(call => typeof call.arguments[0] === 'string').at(-1).arguments[0].split(' ');
  for (const field of ['collectionDetails', 'proof.photoUrl', 'proof.images', 'proof.photoSource', 'proof.photoCapturedAt', 'proof.receivedAt']) {
    assert.ok(selectedFields.includes(field), 'No-bag queue is missing ' + field);
  }
  assert.equal(onlyAttempts.body.total,onlyAttempts.body.noBagsCount);
  assert.equal(onlyAttempts.body.pages,1);
  assert.equal(counts.mock.callCount(),2);
});

test('real schedule route writes both linked records in one transaction and acknowledges a repeated operation once', async () => {
  const now = new Date();
  let date = addDaysToDateKey(toBusinessDateKey(now),1);
  while (![2,5,6].includes(new Date(date+'T12:00:00Z').getUTCDay())) date=addDaysToDateKey(date,1);
  const original = { _id:id,type:'Collection',status:'completed',updatedAt:now,driver:id,customerId:'sample-1',
    customerName:'Example',address:'Sample court',scheduledTime:now,collectionDetails:{noBagsAvailable:true,attemptedAt:now},
    collectionRequest:{customerSource:'internal',phone:'example'},timeline:[] };
  const input = { driverId:ownerId,collectionDate:date,expectedUpdatedAt:now.toISOString(),eventId:'sample-followup-01' };
  const session = {};
  function chain(result) {return { session(value){assert.equal(value,session);return this},select(){return this},lean:async()=>result};}
  mock.method(Delivery.db,'transaction',async fn=>fn(session));
  mock.method(Delivery,'findOne',()=>chain(original));
  mock.method(User,'findOne',()=>chain({_id:ownerId,role:'driver',isActive:true}));
  mock.method(User,'findById',()=>({select:async()=>({pushTokens:[]})}));
  mock.method(Delivery,'exists',()=>({session:async value=>{assert.equal(value,session);return null;}}));
  const update = mock.method(Delivery,'findOneAndUpdate',async (guard,change,options)=>{
    assert.equal(guard.updatedAt,original.updatedAt);
    assert.equal(guard['collectionRequest.followUpId'],null);
    assert.equal(options.session,session);
    original.collectionRequest.followUpId=change.$set['collectionRequest.followUpId'];
    original.timeline.push(change.$push.timeline);
    return original;
  });
  const save = mock.method(Delivery.prototype,'save',async function(options){
    assert.equal(options.session,session);
    assert.equal(String(this.collectionRequest.previousAttemptId),id);
    assert.equal(String(this.driver),ownerId);
    assert.equal(this.status,'assigned');
    assert.equal(this.customerId,original.customerId);
    assert.deepEqual(this.timeline.map(item=>item.status),['collection_follow_up_created','driver_assigned']);
    return this;
  });
  const sourceOutcome=structuredClone(original.collectionDetails);
  const result = await invoke('/:id/follow-up','post',{body:input});
  assert.equal(result.code,201,JSON.stringify(result.body));
  assert.equal(result.body.duplicate,false);
  const retry = await invoke('/:id/follow-up','post',{body:input});
  assert.equal(retry.code,200);assert.equal(retry.body.duplicate,true);
  assert.equal(String(retry.body.id),String(result.body.id));
  assert.equal((await invoke('/:id/follow-up','post',{body:{...input,eventId:'changed-key'}})).code,409);
  assert.equal(save.mock.callCount(),1);assert.equal(update.mock.callCount(),1);
  assert.deepEqual(original.collectionDetails,sourceOutcome);assert.equal(original.driver,id);
});

test('collection driver choices use the same effective deliveries permission as follow-up scheduling', async () => {
  const people = [
    { _id:'driver-default', role:'driver', email:'default@example.test' },
    { _id:'driver-disabled', role:'driver', email:'disabled@example.test', permissionsConfigured:true, permissions:{deliveries:false} },
    { _id:'driver-enabled', role:'driver', email:'enabled@example.test', permissionsConfigured:true, permissions:{deliveries:true} },
  ];
  mock.method(User, 'find', query => {
    assert.equal(query.isActive, true);
    return { select(fields) {
      assert.ok(fields.split(' ').includes('permissionsConfigured'));
      return { lean:async () => people };
    } };
  });
  const res = await invoke('/people', 'get', {});
  assert.equal(res.code,200);
  assert.deepEqual(res.body.drivers.map(driver=>driver._id), ['driver-default','driver-enabled']);
});

test('completed pages sort pickup occurrence before pagination across storage formats', async () => {
  const aggregate = mock.method(Delivery, 'aggregate', async () => []);
  mock.method(Delivery, 'populate', async rows => rows);
  const res = await invoke('/', 'get', { query: { view: 'completed', page: '2', limit: '6', driver: ownerId } });
  assert.equal(res.code, 200);
  const stages = aggregate.mock.calls.map(call => call.arguments[0]).find(pipe => pipe.some(stage => stage.$sort));
  assert.equal(String(stages[0].$match.driver), ownerId);
  assert.deepEqual(stages[1].$set.pickupTime.$ifNull, [
    '$collectionDetails.completionReceipt.occurredAt', '$collectionDetails.manualReport.occurredAt', '$collectionDetails.collectedAt', null,
  ]);
  assert.deepEqual(stages.slice(2, 5), [{ $sort: { pickupTime: -1, _id: -1 } }, { $skip: 6 }, { $limit: 6 }]);
  assert.equal(stages[5].$project.collectionDetails, 1);
});
test('pickup calendar returns per-day counts and rejects a bad range before reading', async () => {
  const find = mock.method(Delivery, 'find', () => ({ select: () => ({ lean: () => ({ cursor: () => [
    { status: 'assigned', driver: ownerId, scheduledTime: new Date('2026-12-05T20:00:00Z') },
  ] }) }) }));
  const res = await invoke('/calendar', 'get', { query: { from: '2026-12-05', to: '2026-12-06' } });
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.data.map(day => [day.date, day.usual, day.booked, day.inProgress]), [['2026-12-05', true, 0, 0], ['2026-12-06', false, 1, 1]]);
  const bad = await invoke('/calendar', 'get', { query: { from: '2026-12-06', to: '2026-12-01' } });
  assert.equal(bad.code, 400);
  assert.equal(find.mock.callCount(), 1);
});
test('an extra-day pickup is saved with its reason and a history entry naming who booked it', async () => {
  let date = toBusinessDateKey(new Date());
  while ([2, 5, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())) date = addDaysToDateKey(date, 1);
  mock.method(Delivery, 'find', () => ({ select: () => ({ limit: () => ({ lean: async () => [] }) }) }));
  let saved;
  mock.method(Delivery.prototype, 'save', async function () { await this.validate(); saved = this; return this; });
  const user = { ...manager, profile: { firstName: 'Dana', lastName: 'K' } };
  const missing = await invoke('/', 'post', { user, body: { customerSource: 'manual', customerName: 'Sara', address: 'Al Quoz', collectionDate: date, refundRequestedAfterCollection: false } });
  assert.equal(missing.code, 400);
  const res = await invoke('/', 'post', { user, body: { customerSource: 'manual', customerName: 'Sara', address: 'Al Quoz', collectionDate: date, offScheduleReason: 'Emergency: bags at the door', refundRequestedAfterCollection: false } });
  assert.equal(res.code, 201);
  assert.equal(saved.collectionRequest.offScheduleReason, 'Emergency: bags at the door');
  assert.equal(String(saved.collectionRequest.recordedBy), id);
  const [event] = saved.timeline;
  assert.equal(event.status, 'collection_extra_day_booked');
  assert.equal(event.actor.name, 'Dana K');
  assert.match(event.notes, /Emergency: bags at the door/);
});
test('cancel and restore change only the status, guarded by the revision, and tell the driver app', async () => {
  const updatedAt = new Date('2026-12-06T08:00:00Z');
  const open = { _id: id, type: 'Collection', status: 'assigned', driver: ownerId, scheduledTime: new Date('2026-12-07T20:00:00Z'), updatedAt };
  let current = open;
  mock.method(Delivery, 'findById', () => ({ session: () => ({ lean: async () => structuredClone(current) }) }));
  const writes = mock.method(Delivery, 'findOneAndUpdate', async (filter, update) => ({ ...current, ...update.$set, _id: id, updatedAt }));
  const emitted = [];
  const app = { get: key => key === 'io' ? { emit: (name, data) => emitted.push([name, data.status]) } : undefined };
  const missing = await invoke('/:id/cancel', 'post', { app, body: { expectedUpdatedAt: updatedAt.toISOString() } });
  assert.equal(missing.code, 400);
  const res = await invoke('/:id/cancel', 'post', { app, body: { reason: 'Booked twice', expectedUpdatedAt: updatedAt.toISOString() } });
  assert.equal(res.code, 200);
  const [filter, update] = writes.mock.calls.at(-1).arguments;
  assert.deepEqual(filter, { _id: id, updatedAt, status: 'assigned', 'collectionArchive.archivedAt': null });
  assert.equal(update.$set.status, 'cancelled');
  assert.equal(update.$set['collectionRequest.cancellation'].reason, 'Booked twice');
  assert.deepEqual(emitted.at(-1), ['delivery:updated', 'cancelled']);
  current = { ...open, status: 'cancelled', collectionRequest: { cancellation: { reason: 'Booked twice', previousStatus: 'assigned' } } };
  const restored = await invoke('/:id/reopen', 'post', { app, body: { expectedUpdatedAt: updatedAt.toISOString() } });
  assert.equal(restored.code, 200);
  assert.equal(writes.mock.calls.at(-1).arguments[1].$set.status, 'assigned');
  writes.mock.mockImplementation(async () => null);
  const stale = await invoke('/:id/reopen', 'post', { app, body: { expectedUpdatedAt: updatedAt.toISOString() } });
  assert.equal(stale.code, 409);
});

test('undo reverts the last change by the same person straight from history, even to a past day, and refuses once time is up', async () => {
  const updatedAt = new Date();
  const earlier = new Date('2026-11-28T20:00:00Z');
  const moved = { _id: id, type: 'Collection', status: 'assigned', driver: ownerId, scheduledTime: new Date('2026-12-08T20:00:00Z'), updatedAt,
    timeline: [{ status: 'collection_rescheduled', timestamp: new Date(), actor: { id, name: 'manager@example.test' }, oldValues: { scheduledTime: earlier } }] };
  let current = moved;
  mock.method(Delivery, 'findById', () => ({ session: () => ({ lean: async () => structuredClone(current) }) }));
  const writes = mock.method(Delivery, 'findOneAndUpdate', async (filter, update) => ({ ...current, ...update.$set, _id: id, updatedAt }));
  const app = { get: () => undefined };
  const res = await invoke('/:id/undo', 'post', { app, body: { expectedUpdatedAt: updatedAt.toISOString() } });
  assert.equal(res.code, 200);
  const [filter, update] = writes.mock.calls.at(-1).arguments;
  assert.deepEqual(filter, { _id: id, updatedAt, status: 'assigned', 'collectionArchive.archivedAt': null });
  assert.deepEqual(update.$set.scheduledTime, earlier);
  assert.equal(update.$push.timeline.status, 'collection_change_undone');
  current = { ...moved, timeline: [{ ...moved.timeline[0], timestamp: new Date(Date.now() - 60000) }] };
  const late = await invoke('/:id/undo', 'post', { app, body: { expectedUpdatedAt: updatedAt.toISOString() } });
  assert.equal(late.code, 409);
  assert.match(late.body.message, /time to undo/);
  assert.equal(writes.mock.callCount(), 1);
});
