import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { buildCollectionRefundRequestEdit } from './collectionRefundRequestEdit.js';
import { removeClientCollectionRequestEdits } from '../middleware/collectionRefundInput.js';
import router from '../routes/collections.js';
import Delivery from '../models/Delivery.js';
const actor = { _id: '507f1f77bcf86cd799439012', role: 'admin', profile: { firstName: 'Admin' } };
const record = { _id: '507f1f77bcf86cd799439011', type: 'Collection', status: 'pending', customerId: 'C001', collectionRequest: { refundRequestedAfterCollection: true }, collectionRefund: { version: 2 } };
const input = { refundRequestedAfterCollection: false, version: 2, eventId: 'refund-intent-edit-001', reason: 'Request selected by mistake' };
afterEach(() => mock.restoreAll());
test('only admins can edit refund intent, with a required reason, changed flag and expected version', () => {
  for (const role of ['driver', 'dispatcher', 'manager', 'viewer']) assert.throws(() => buildCollectionRefundRequestEdit(record, input, { ...actor, role }), error => error.statusCode === 403);
  assert.throws(() => buildCollectionRefundRequestEdit(record, { ...input, reason: ' ' }, actor), /reason/);
  assert.throws(() => buildCollectionRefundRequestEdit(record, { ...input, version: 1 }, actor), /changed/);
  assert.throws(() => buildCollectionRefundRequestEdit(record, { ...input, refundRequestedAfterCollection: true }, actor), /different/);
  assert.throws(() => buildCollectionRefundRequestEdit(record, { ...input, refundRequestedAfterCollection: 'false' }, actor), /Choose/);
});
test('edit changes only intent and concurrency version while preserving before/after audit, customer and collection', () => {
  const update = buildCollectionRefundRequestEdit(record, input, actor);
  assert.deepEqual(update.$set, { 'collectionRequest.refundRequestedAfterCollection': false });
  assert.deepEqual(update.$inc, { 'collectionRefund.version': 1 });
  const audit = update.$push['collectionRequest.editHistory'];
  assert.equal(audit.previousRefundRequested, true); assert.equal(audit.refundRequested, false); assert.equal(audit.reason, input.reason); assert.equal(audit.actorName, 'Admin');
  assert.equal(update.$set['collectionRefund.status'], undefined); assert.equal(update.$set.status, undefined);
});
test('completed refunds cannot be hidden and ordinary delivery edits cannot overwrite intent/history', () => {
  assert.throws(() => buildCollectionRefundRequestEdit({ ...record, collectionRefund: { version: 2, status: 'refunded' } }, input, actor), /already Done/);
  const body = { address: 'keep', collectionRequest: { refundRequestedAfterCollection: false }, $set: { 'collectionRequest.editHistory': [] }, $rename: { notes: 'collectionRequest' } };
  removeClientCollectionRequestEdits(body); assert.deepEqual(body, { address: 'keep', $set: {}, $rename: {} });
});
const handler = router.stack.find(layer => layer.route?.path === '/:id/refund-request').route.stack[0].handle;
async function invoke(body = input, user = actor) {
  const response = { code: 200, status(value) { this.code = value; return this; }, json(value) { this.body = value; return this; } };
  await handler({ user, params: { id: record._id }, body, app: { get: () => null } }, response); return response;
}
test('route enforces admin access and optimistic update including unrefunded status', async () => {
  assert.equal((await invoke(input, { ...actor, role: 'manager' })).code, 403);
  mock.method(Delivery, 'findOne', () => ({ lean: async () => record })); let captured;
  mock.method(Delivery, 'findOneAndUpdate', async (filter, update) => { captured = { filter, update }; return record; });
  assert.equal((await invoke()).code, 200); assert.equal(captured.filter['collectionRefund.version'], 2); assert.deepEqual(captured.filter['collectionRefund.status'], { $ne: 'refunded' });
});
test('competing refund completion or request edits reject stale writes and retries remain idempotent', async () => {
  mock.method(Delivery, 'findOne', () => ({ lean: async () => record }));
  const write = mock.method(Delivery, 'findOneAndUpdate', async () => null);
  assert.equal((await invoke()).code, 409);
  mock.method(Delivery, 'findOne', () => ({ lean: async () => ({ ...record, collectionRequest: { editHistory: [{ eventId: input.eventId, actor: actor._id, refundRequested: false, reason: input.reason }] } }) }));
  const before = write.mock.callCount(); assert.equal((await invoke()).body.duplicate, true); assert.equal(write.mock.callCount(), before);
});
