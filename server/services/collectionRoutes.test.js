import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import router from '../routes/collections.js';
import Customer from '../models/Customer.js';
import Delivery from '../models/Delivery.js';

const original = { findCustomer: Customer.findOne, save: Delivery.prototype.save };
afterEach(() => { Customer.findOne = original.findCustomer; Delivery.prototype.save = original.save; });
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
// A Friday at least a week ahead, so the test never ages into a past date.
function nextFriday() {
  const day = new Date(Date.now() + 7 * 864e5);
  while (day.getUTCDay() !== 5) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}
const body = { customerSource: 'manual', customerName: 'Manual Customer', address: 'Al Quoz, Dubai', collectionDate: nextFriday(), refundRequestedAfterCollection: true };
const post = router.stack.find(layer => layer.route?.path === '/' && layer.route.methods.post).route.stack[0].handle;

test('request becomes an unassigned Collection delivery and emits the existing dispatch event', async () => {
  let written, event;
  Delivery.prototype.save = async function () {
    await this.validate();
    written = this;
    return this;
  };
  const res = response();
  await post({ body: { ...body, driver: 'malicious', status: 'collected' }, user: { _id: '507f1f77bcf86cd799439011' }, app: { get: () => ({ emit: (name, data) => { event = { name, data }; } }) } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(written.type, 'Collection');
  assert.equal(written.driver, null);
  assert.equal(written.status, 'pending');
  assert.equal(written.collectionRequest.refundRequestedAfterCollection, true);
  assert.equal(event.name, 'delivery:created');
});
test('missing selected customer returns a useful error without creating any delivery', async () => {
  Customer.findOne = () => ({ select() { return this; }, lean: async () => null });
  Delivery.prototype.save = () => { throw new Error('must not write'); };
  const res = response();
  await post({ body: { ...body, customerSource: 'internal', customerId: 'removed' }, user: { _id: 'staff' } }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /Customer no longer exists/);
});
test('collection access requires an operations role with delivery permission, or Customer Service for its own routes', () => {
  const guard = router.stack[1].handle;
  const run = (user, method = 'GET', path = '/') => { const res = response(); res.setHeader = () => {}; let next = false; guard({ user, method, path }, res, () => { next = true; }); return { next, status: res.statusCode }; };
  for (const role of ['driver', 'store_keeper', 'viewer']) assert.deepEqual(run({ role }), { next: false, status: 403 });
  assert.equal(run({ role: 'manager', permissionsConfigured: true, permissions: { deliveries: false } }).status, 403);
  assert.equal(run({ role: 'dispatcher' }).next, true);
  const cs = { role: 'viewer', permissionsConfigured: true, permissions: { customer_service: true } };
  assert.equal(run(cs, 'POST', '/').next, true);
  assert.equal(run(cs, 'GET', '/to-assign').status, 403);
  assert.equal(run(cs, 'POST', '/0123456789abcdef01234567/reschedule').status, 403);
});
