import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import Delivery from '../models/Delivery.js';
import Bag from '../models/Bag.js';
import BagReviewCase from '../models/BagReviewCase.js';
import User from '../models/User.js';
import routes from '../routes/deliveries.js';

// Exercise the actual route handlers, transaction callback, proof merge and
// movement policy. Database adapters are in-memory; replica/HTTP tests remain
// responsible for Mongo rollback and authentication middleware coverage.
function fixture(t, fields = {}) {
  const oldCapture = process.env.MATTER_REPORTING_CAPTURE_ENABLED;
  process.env.MATTER_REPORTING_CAPTURE_ENABLED = '0';
  t.after(() => {
    if (oldCapture === undefined) delete process.env.MATTER_REPORTING_CAPTURE_ENABLED;
    else process.env.MATTER_REPORTING_CAPTURE_ENABLED = oldCapture;
  });
  const actor = { _id: new mongoose.Types.ObjectId(), role: 'driver' };
  const delivery = new Delivery({
    _id: new mongoose.Types.ObjectId(), driver: actor._id, customerId: 'fixture-route',
    customerName: 'Fixture', scheduledTime: new Date(), status: 'assigned', ...fields,
  });
  const saved = [], reviews = new Map();
  t.mock.method(delivery, 'save', async () => { saved.push(delivery.toObject()); return delivery; });
  t.mock.method(delivery, 'populate', async () => delivery);
  t.mock.method(mongoose.connection, 'transaction', async callback => callback({ fixture: true }));
  t.mock.method(Delivery, 'findById', () => ({ select() { return this; }, session: async () => delivery }));
  t.mock.method(Delivery, 'find', () => ({ select() { return this; }, lean: async () => [] }));
  t.mock.method(User, 'findByIdAndUpdate', async () => null);
  t.mock.method(Bag.collection, 'find', () => ({ limit() { return this; }, toArray: async () => [] }));
  t.mock.method(BagReviewCase, 'findOne', ({ subjectKey }) => ({ session() { return this; },
    lean: async () => [...reviews.values()].find(row => row.subjectKey === subjectKey) || null }));
  t.mock.method(BagReviewCase, 'findOneAndUpdate', (filter, update) => ({ lean: async () => {
    const key = String(filter._id);
    if (!reviews.has(key)) reviews.set(key, { _id: filter._id, ...update.$setOnInsert });
    return reviews.get(key);
  } }));
  return { actor, delivery, saved, reviews };
}

async function request(path, context, body, actor = context.actor) {
  const handler = routes.stack.find(layer => layer.route?.path === path && layer.route.methods.patch)?.route.stack.at(-1).handle;
  assert.equal(typeof handler, 'function');
  const response = { statusCode: 200, status(code) { this.statusCode = code; return this; },
    json(value) { this.body = JSON.parse(JSON.stringify(value)); return this; } };
  await handler({ params: { id: String(context.delivery._id) }, body, user: actor,
    get: () => undefined, app: { get: () => ({ emit() {} }) } }, response);
  return response;
}

for (const path of ['/:id/status', '/:id/bag-assignment']) {
  test(`${path} keeps a legacy bag collection open and returns its persisted exception on replay`, async t => {
    const context = fixture(t, { type: 'Task', taskType: 'Bag Collection' });
    const body = { status: 'delivered', operationId: 'fixture-bag-collection', proof: {
      type: 'bag_collection', scannedBags: ['BAG-9999'], photoUrl: 'https://example.invalid/collection.jpg',
    } };
    const response = await request(path, context, body);
    assert.equal(response.statusCode, 409);
    assert.equal(response.body.collectionOpen, true);
    assert.equal(response.body.bagExceptions.length, 1);
    assert.equal(context.delivery.status, 'assigned');
    assert.equal(context.delivery.completedAt, undefined);
    assert.equal(context.delivery.deliveredTime, undefined);
    assert.equal(context.delivery.timeline.length, 0);
    assert.equal(context.saved.length, 1);
    assert.equal(context.reviews.size, 1);
    assert.equal(context.delivery.proof.photoUrl, body.proof.photoUrl);
    assert.deepEqual(context.delivery.proof.scannedBags.toObject(), []);
    const retry = await request(path, context, body);
    assert.equal(retry.statusCode, 409);
    assert.deepEqual(retry.body.bagExceptions, response.body.bagExceptions);
    assert.equal(context.reviews.size, 1);
  });

  test(`${path} completes the food handover while reporting an unresolved returned bag`, async t => {
    const context = fixture(t, { type: 'Delivery' });
    const response = await request(path, context, { status: 'delivered', operationId: 'fixture-food-handover', proof: {
      type: 'photo_only', returnedBags: ['BAG-9999'], photoUrl: 'https://example.invalid/food.jpg',
    } });
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.collectionOpen, false);
    assert.equal(response.body.bagExceptions.length, 1);
    assert.equal(context.delivery.status, 'delivered');
    assert.equal(context.delivery.timeline.length, 1);
    assert.equal(context.reviews.size, 1);
    assert.deepEqual(context.delivery.proof.returnedBags.toObject(), []);
  });

  test(`${path} rejects another driver before storing proof or bag review`, async t => {
    const context = fixture(t, { type: 'Task', taskType: 'Bag Collection' });
    t.mock.method(console, 'error', () => {});
    const response = await request(path, context, { status: 'delivered', proof: { scannedBags: ['BAG-9999'] } },
      { _id: new mongoose.Types.ObjectId(), role: 'driver' });
    assert.equal(response.statusCode, 403);
    assert.equal(context.delivery.status, 'assigned');
    assert.equal(context.saved.length, 0);
    assert.equal(context.reviews.size, 0);
  });

  test(`${path} cannot bypass the canonical result action for a real Collection record`, async t => {
    const context = fixture(t, { type: 'Collection' });
    t.mock.method(console, 'error', () => {});
    const response = await request(path, context, { status: 'delivered', proof: { scannedBags: ['BAG-9999'] } });
    assert.equal(response.statusCode, 409);
    assert.match(response.body.message, /collection result action/);
    assert.equal(context.delivery.status, 'assigned');
    assert.equal(context.saved.length, 0);
    assert.equal(context.reviews.size, 0);
  });
}
