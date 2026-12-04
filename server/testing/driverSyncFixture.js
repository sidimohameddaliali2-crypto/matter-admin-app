// Disposable loopback fixture. This module is never imported by server.js.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import multer from 'multer';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Delivery from '../models/Delivery.js';
import Bag from '../models/Bag.js';
import BagReviewCase from '../models/BagReviewCase.js';
import DriverLocationPoint from '../models/DriverLocationPoint.js';
import DeliveryPhotoReceipt from '../models/DeliveryPhotoReceipt.js';
import Handoff from '../models/Handoff.js';
import authRoutes from '../routes/auth.js';
import deliveryRoutes from '../routes/deliveries.js';
import driverRoutes from '../routes/drivers.js';
import bagRoutes from '../routes/bags.js';
import bagOperationRoutes from '../routes/bagOperations.js';
import { protect } from '../middleware/auth.js';
import { deliveryPhotoHandler } from '../services/deliveryPhotoUpload.js';

export const fixtureMongoUri = 'mongodb://127.0.0.1:27017/driver_reports_ci?directConnection=true';
export async function createDriverSyncFixture({ uri, port = 0 } = {}) {
  assert.equal(uri, fixtureMongoUri, 'Driver tests require the disposable loopback replica set.');
  const dbName = `driver_sync_fixture_${randomUUID().replaceAll('-', '')}`;
  const previousEnv = { JWT_SECRET: process.env.JWT_SECRET, MATTER_REPORTING_CAPTURE_ENABLED: process.env.MATTER_REPORTING_CAPTURE_ENABLED };
  const secret = 'synthetic-driver-sync-fixture-signing-key';
  process.env.JWT_SECRET = secret;
  process.env.MATTER_REPORTING_CAPTURE_ENABLED = '0';
  await mongoose.connect(uri, { dbName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 5000 });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  assert.ok(hello.setName && hello.isWritablePrimary, 'Transactions need a writable disposable replica set.');
  const models = [User, Delivery, Bag, BagReviewCase, DriverLocationPoint, DeliveryPhotoReceipt, Handoff];
  for (const model of models) await model.createCollection();
  const objects = new Map(), requests = [], events = [], faults = [];
  let info;
  const seed = async () => {
    assert.equal(mongoose.connection.name, dbName);
    for (const model of models) await model.deleteMany({});
    objects.clear(); requests.length = 0; events.length = 0; faults.length = 0;
    const password = 'synthetic-only-password-2026';
    const users = {};
    for (const [key, role] of [['driverA', 'driver'], ['driverB', 'driver'], ['admin', 'admin']]) {
      const user = await User.create({ email: `${key.toLowerCase()}@example.invalid`, password, role,
        profile: { firstName: `Fixture ${key}`, lastName: 'Test' }, isActive: true });
      users[key] = { id: String(user._id), email: user.email, password,
        token: jwt.sign({ id: String(user._id) }, secret),
        expiredToken: jwt.sign({ id: String(user._id) }, secret, { expiresIn: -60 }) };
    }
    const now = Date.now(), occurredAt = new Date(now - 60_000).toISOString();
    const collection = await Delivery.create({ type: 'Collection', status: 'assigned', driver: users.driverA.id,
      customerId: 'fixture-customer-0007', customerName: 'Synthetic Customer', scheduledTime: new Date(now - 86400_000),
      createdAt: new Date(now - 2 * 86400_000), routeOrder: 1 });
    const meal = await Delivery.create({ type: 'Delivery', status: 'assigned', driver: users.driverA.id,
      customerId: 'fixture-customer-0008', customerName: 'Synthetic Meal Customer', scheduledTime: new Date(now), routeOrder: 2 });
    const bagId = 'BAG-00523';
    await Bag.collection.insertOne({ bagId, bagType: 'standard', lifecycleState: 'with_customer', location: 'customer',
      status: 'in_use', isActive: true, quantity: 1, custodyVersion: 1, condition: 'good', verifiedAt: new Date(now - 86400_000),
      assignedTo: { driver: new mongoose.Types.ObjectId(users.driverA.id), customer: { customerId: collection.customerId, customerName: collection.customerName } },
      history: [] });
    info = { ...users, collection: { id: String(collection._id), scheduledTime: collection.scheduledTime.toISOString() },
      meal: { id: String(meal._id), scheduledTime: meal.scheduledTime.toISOString() }, bagId, occurredAt };
    return info;
  };
  await seed();
  const s3 = { async send(command) {
    const input = command.input;
    if (command.constructor.name === 'HeadObjectCommand') {
      const stored = objects.get(input.Key);
      if (!stored) throw Object.assign(new Error('Not found'), { name: 'NotFound' });
      return { Metadata: stored.Metadata, ContentLength: stored.Body.length, ContentType: stored.ContentType };
    }
    assert.equal(command.constructor.name, 'PutObjectCommand');
    objects.set(input.Key, { ...input, Body: Buffer.from(input.Body) });
    return {};
  } };
  const state = async () => ({ deliveries: await Delivery.find({}).select('+fleetProofReceipt').lean(), bags: await Bag.find({}).lean(),
    reviews: await BagReviewCase.find({}).lean(), locations: await DriverLocationPoint.find({}).lean(),
    photoReceipts: await DeliveryPhotoReceipt.find({}).lean(), uploadedObjects: objects.size, requests: [...requests] });
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.set('io', { emit: (...args) => events.push(args) });
  app.get('/__fixture__/info', (_req, res) => res.json(info));
  app.post('/__fixture__/reset', async (_req, res, next) => { try { res.json(await seed()); } catch (error) { next(error); } });
  app.get('/__fixture__/state', async (_req, res, next) => { try { res.json(await state()); } catch (error) { next(error); } });
  app.post('/__fixture__/fault', (req, res) => {
    const { method, path, kind, times = 1 } = req.body;
    if (!['drop-response', '503'].includes(kind) || typeof path !== 'string' || !path.startsWith('/api/')
        || !['GET', 'POST', 'PATCH', 'PUT'].includes(method) || !Number.isInteger(times) || times < 1 || times > 5) return res.status(400).json({ error: 'Invalid fixture fault.' });
    faults.push({ method, path, kind, times }); res.json({ success: true });
  });
  app.use((req, res, next) => {
    requests.push({ method: req.method, path: req.path });
    const fault = faults.find(item => item.times > 0 && item.method === req.method && item.path === req.path);
    if (fault) {
      fault.times--;
      if (fault.kind === '503') return res.status(503).json({ success: false, message: 'Synthetic outage.' });
      res.json = function dropCommittedResponse() { this.socket.destroy(); return this; };
    }
    next();
  });
  app.use('/api/auth', authRoutes);
  app.use('/api/deliveries', deliveryRoutes);
  app.use('/api/drivers', driverRoutes);
  app.use('/api/bags', bagRoutes);
  app.use('/api/bag-operations', bagOperationRoutes);
  app.post('/api/upload/delivery-photo', protect,
    multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }).single('image'),
    deliveryPhotoHandler({ s3, bucket: 'synthetic-fixture', publicBase: 'https://photos.example.invalid' }));
  app.use((error, _req, res, _next) => res.status(500).json({ error: error.message }));
  const server = app.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return { info, seed, state, objects, app, dbName, server, base: `http://127.0.0.1:${server.address().port}`,
    async close() {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
      assert.equal(mongoose.connection.name, dbName);
      assert.ok(dbName.startsWith('driver_sync_fixture_'));
      await mongoose.connection.dropDatabase(); await mongoose.disconnect();
      for (const [key, value] of Object.entries(previousEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    } };
}
