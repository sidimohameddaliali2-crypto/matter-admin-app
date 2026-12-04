import { toBusinessDateKey } from '../utils/businessDate.js';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import path from 'node:path';
import collectionsRoutes from '../routes/collections.js';
import { authenticateSocket } from '../middleware/socketAuth.js';
import { registerDriverWorklist } from '../services/driverWorklistSync.js';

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
export async function createDriverSyncFixture({ uri, port = 0, compiledCollections = false } = {}) {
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
  const objects = new Map(), requests = [], faults = [];
  let info, collectionCommitNotice, assignmentNotice, successCommitNotice;
  const seed = async () => {
    assert.equal(mongoose.connection.name, dbName);
    for (const model of models) await model.deleteMany({});
    collectionCommitNotice = null; assignmentNotice = null; successCommitNotice = null;
    objects.clear(); requests.length = 0; faults.length = 0;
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
    const assignmentPickup = compiledCollections ? await Delivery.create({
      type: 'Collection', status: 'pending', customerId: 'fixture-paired-assignment', customerName: 'Paired Assignment',
      scheduledTime: new Date(now), collectionRequest: { cohortTracked: true, customerSource: 'manual' },
    }) : null;
    const successPickup = compiledCollections ? await Delivery.create({
      type: 'Collection', status: 'assigned', customerId: 'fixture-paired-multi', customerName: 'Paired Multi Bag',
      driver: users.driverB.id, scheduledTime: new Date(now), collectionRequest: { cohortTracked: true, customerSource: 'manual',
        expectedQuantity: 2, expectedQuantitySource: 'staff_confirmed', assignedServiceDates: [toBusinessDateKey(now)] },
    }) : null;
    const meal = await Delivery.create({ type: 'Delivery', status: 'assigned', driver: users.driverA.id,
      customerId: 'fixture-customer-0008', customerName: 'Synthetic Meal Customer', scheduledTime: new Date(now), routeOrder: 2 });
    const bagId = 'BAG-00523';
    await Bag.collection.insertOne({ bagId, bagType: 'standard', lifecycleState: 'with_customer', location: 'customer',
      status: 'in_use', isActive: true, quantity: 1, custodyVersion: 1, condition: 'good', verifiedAt: new Date(now - 86400_000),
      assignedTo: { driver: new mongoose.Types.ObjectId(users.driverA.id), customer: { customerId: collection.customerId, customerName: collection.customerName } },
      history: [] });
    const successLabels = ['BAG-00821', 'BAG-00822'];
    if (successPickup) {
      const template = await Bag.collection.findOne({ bagId });
      delete template._id;
      await Bag.collection.insertMany(successLabels.map(label => ({ ...template, bagId: label,
        assignedTo: { driver: new mongoose.Types.ObjectId(users.driverA.id), customer: {
          customerId: successPickup.customerId, customerName: successPickup.customerName } } })));
    }
    info = { ...users, ...(successPickup && { successPickup: { id: String(successPickup._id), customerName: successPickup.customerName, bagIds: successLabels } }), ...(assignmentPickup && { assignmentPickup: { id: String(assignmentPickup._id), scheduledTime: assignmentPickup.scheduledTime.toISOString(), customerName: assignmentPickup.customerName } }), collection: { id: String(collection._id), scheduledTime: collection.scheduledTime.toISOString() },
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
    photoReceipts: await DeliveryPhotoReceipt.find({}).lean(), uploadedObjects: objects.size, requests: [...requests], collectionCommitNotice, assignmentNotice, successCommitNotice });
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  const server = createServer(app);
  const io = new Server(server);
  io.use(authenticateSocket);
  registerDriverWorklist(io);
  const broadcast = io.emit.bind(io);
  io.emit = (event, record, ...args) => {
    if (event === 'delivery:updated' && String(record?._id) === info?.assignmentPickup?.id)
      assignmentNotice = { requestId: String(record._id), driverId: String(record.driver?._id || record.driver || ''), at: Date.now() };
    const receipt = record?.collectionDetails?.completionReceipt;
    if (event === 'delivery:updated' && receipt?.eventId) {
      const notice = { requestId: String(record._id), eventId: receipt.eventId, at: Date.now() };
      if (notice.requestId === info?.collection?.id) collectionCommitNotice = notice;
      if (notice.requestId === info?.successPickup?.id) successCommitNotice = notice;
    }
    return broadcast(event, record, ...args);
  };
  app.set('io', io);
  app.get('/__fixture__/info', (_req, res) => res.json(info));
  app.post('/__fixture__/reset', async (_req, res, next) => { try { res.json(await seed()); } catch (error) { next(error); } });
  app.get('/__fixture__/state', async (_req, res, next) => { try { res.json(await state()); } catch (error) { next(error); } });
  app.get('/__fixture__/photo/:filename', (req, res) => {
    const stored = objects.get('photos/' + req.params.filename);
    if (!stored) return res.sendStatus(404);
    res.set('Cache-Control', 'no-store').type(stored.ContentType).send(stored.Body);
  });
  app.post('/__fixture__/fault', (req, res) => {
    const { method, path, kind, times = 1 } = req.body;
    if (!['drop-response', '503'].includes(kind) || typeof path !== 'string' || !path.startsWith('/api/')
        || !['GET', 'POST', 'PATCH', 'PUT'].includes(method) || !Number.isInteger(times) || times < 1 || times > 5) return res.status(400).json({ error: 'Invalid fixture fault.' });
    faults.push({ method, path, kind, times }); res.json({ success: true });
  });
  app.use((req, res, next) => {
    requests.push({ method: req.method, path: req.path, ...(req.method === 'POST' && req.path === '/api/auth/login' && { syntheticDriverLogin: req.body?.email === info.driverA.email }) });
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
  app.use('/api/collections', collectionsRoutes);
  app.use('/api/bag-operations', bagOperationRoutes);
  app.post('/api/upload/delivery-photo', protect,
    multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }).single('image'),
    deliveryPhotoHandler({ s3, bucket: 'synthetic-fixture', publicBase: 'https://photos.example.invalid' }));
  app.use((error, _req, res, _next) => res.status(500).json({ error: error.message }));
  if (compiledCollections) {
    const build = path.resolve(import.meta.dirname, '../../client/build');
    app.use(express.static(build));
    app.get('/collections', (_req, res) => res.sendFile(path.join(build, 'index.html')));
  }
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return { info, seed, state, objects, app, dbName, server, base: `http://127.0.0.1:${server.address().port}`,
    async close() {
      server.closeAllConnections();
      await new Promise(resolve => io.close(resolve));
      assert.equal(mongoose.connection.name, dbName);
      assert.ok(dbName.startsWith('driver_sync_fixture_'));
      await mongoose.connection.dropDatabase(); await mongoose.disconnect();
      for (const [key, value] of Object.entries(previousEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    } };
}
