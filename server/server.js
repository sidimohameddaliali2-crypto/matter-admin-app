import './loadEnv.js';
import './observability/installActivity.js';
import { registerDriverWorklist } from './services/driverWorklistSync.js';
import { startActivityHistory, activityJournal, onActivityRecorded } from './observability/activityStore.js';
import { apiRuntimeSettings, createApiRuntime } from './services/apiRuntime.js';
import { createRequestTrace } from './observability/requestTrace.js';
import { resolveTraceRoute } from './observability/routeCatalog.js';
import traceabilityRoutes from './routes/traceability.js';
import path from 'path';
import {mountCustomerServiceInAdmin} from './services/customerServiceAdminMount.js';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('🔧 Environment check:', {
  nodeEnv: process.env.NODE_ENV,
  hasMongoConnection: Boolean(process.env.MONGODB_URI),
  port: process.env.PORT,
  hasSpacesKey: !!process.env.SPACES_KEY,
  hasSpacesSecret: !!process.env.SPACES_SECRET,
  spacesEndpoint: process.env.SPACES_ENDPOINT
});

import express from 'express';
import mongoose from 'mongoose';
import { mongoConnectionOptions } from './config/mongoConnection.js';
import cors from 'cors';
import compression from 'compression';
import http from 'http';
import { Server } from 'socket.io';
import { initializeSpaces } from './config/spaces.js';
import { startFlaggedNotifier } from './jobs/flaggedCustomerNotifier.js';
import { startRecalculateDriverKpisJob } from './jobs/recalculateDriverKpis.js';
import { startImportMatterDeliveriesJob } from './jobs/importMatterDeliveries.js';
import { startMatterImportWorker } from './jobs/processMatterImports.js';
import { startMatterDeliveryReviewsJob } from './jobs/reviewMatterDeliveries.js';
import { startCaptureMatterSalesJob } from './jobs/captureMatterSales.js';
import { startRecordVehicleLocationsJob } from './jobs/recordVehicleLocations.js';
import { startReportingEmitter } from './services/reportingOutbox.js';
import { startCustomerTrackerVisitsJob } from './jobs/syncCustomerTrackerVisits.js';
import { authenticateSocket, registerStaffSocket, activityHistoryRoom } from './middleware/socketAuth.js';
import {authenticateStaffToken} from './middleware/auth.js';
import {createDriverAuditIntegration} from './services/driverAuditIntegration.js';
import {createDriverAuditReaderProxy} from './services/driverAuditReaderProxy.js';

initializeSpaces();

const app = express();
app.set('activityHistoryEnabled', true);
startActivityHistory();
const server = http.createServer(app);
const managedApi = apiRuntimeSettings();
let socketBusReady = false, reportReady = process.env.DRIVER_AUDIT_ENABLED !== '1';
let customerServiceReady = process.env.CUSTOMER_SERVICE_STORAGE !== 'supabase';
const apiRuntime = managedApi ? createApiRuntime({
  settings: managedApi,
  readiness: () => ({ ready: mongoose.connection.readyState === 1 && socketBusReady && reportReady && customerServiceReady,
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected', socketBusReady, reportReady, customerServiceReady }),
  disconnectSockets: () => io.engine.close(),
}) : null;
if (apiRuntime) app.use(apiRuntime.track);

const defaultOrigins = [
  process.env.CLIENT_URL,
  process.env.FRONTEND_URL,
  process.env.API_BASE_URL,
  process.env.SERVER_PUBLIC_URL,
  'https://matterapp.online',
  'http://localhost:3000',
  'http://localhost:5000',
  ...String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim()),
].filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || defaultOrigins.includes(origin)) {
      return callback(null, true);
    }
    console.warn(`CORS: origin not in allow-list, headers withheld: ${origin}`);
    return callback(null, false);
  },
  credentials: true,
  exposedHeaders: ['X-Request-ID'],
};

const io = new Server(server, {
  cors: {
    ...corsOptions,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  }
});
io.use(authenticateSocket);
let activitySignal = null;
onActivityRecorded(() => {
  if (activitySignal) return;
  activitySignal = setTimeout(() => {
    activitySignal = null;
    io.to(activityHistoryRoom).emit('activity:recorded');
  }, 1000);
  activitySignal.unref?.();
});
registerDriverWorklist(io);

app.set('io', io);

app.use(createRequestTrace({ resolveRoute: resolveTraceRoute }));
const driverAuditIntegration = process.env.DRIVER_AUDIT_SERVING_STORE === 'supabase'
  && process.env.DRIVER_AUDIT_ENABLED === '1' && process.env.DRIVER_AUDIT_IMPORT_ENABLED === '0'
  ? createDriverAuditReaderProxy()
  : createDriverAuditIntegration({db:()=>mongoose.connection.db,authenticateStaffToken});
app.use(driverAuditIntegration);
server.once('close', () => driverAuditIntegration.close?.());
app.use(cors(corsOptions));
app.use(compression());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

app.use('/uploads', express.static('uploads'));

app.use(express.static(path.join(__dirname, '../client/build'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.css')) {
      res.setHeader('Content-Type', 'text/css');
    } else if (filePath.endsWith('.js')) {
      res.setHeader('Content-Type', 'application/javascript');
    }
  }
}));

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI, mongoConnectionOptions(process.env.MONGODB_URI));
    console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
    void driverAuditIntegration.prewarm().then(ready => {
      reportReady = process.env.DRIVER_AUDIT_ENABLED !== '1' || ready === true;
      if (ready) console.log('Driver Reports ready after database startup');
      if (ready === false) console.warn('Driver Reports startup load will retry on request');
    }).catch(() => console.warn('Driver Reports startup load will retry on request'));
    return conn;
  } catch (error) {
    console.error('❌ MongoDB connection error:', error.message);
    console.error('💡 Troubleshooting: Check MongoDB Atlas IP whitelist and connection string');
    console.log('🔄 Retrying connection in 5 seconds...');
    setTimeout(() => connectDB(), 5000);
  }
};

connectDB();

mongoose.connection.on('connected', () => {
  console.log('✅ Mongoose connected to MongoDB');
  setupMongooseSlowQueryMonitoring();
});

mongoose.connection.on('disconnected', () => {
  console.warn('⚠️  Mongoose disconnected from MongoDB');
  console.log('🔄 Attempting to reconnect in 5 seconds...');
  setTimeout(() => connectDB(), 5000);
});

mongoose.connection.on('error', (err) => {
  console.error('❌ Mongoose connection error:', err.message);
});

import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import deliveryRoutes from './routes/deliveries.js';
import collectionRoutes from './routes/collections.js';
import collectionRefundLinkRoutes from './routes/collectionRefundLinks.js';
import accountsRefundPortalRoutes from './routes/accountsRefundPortal.js';
import { startRefundEscalationsJob } from './jobs/refundEscalations.js';
import { startCollectionRefundEmailsJob } from './jobs/collectionRefundEmails.js';
import bagRoutes from './routes/bags.js';
import bagOperationsRoutes from './routes/bagOperations.js';
import dispatcherLocationReviewsRoutes from './routes/dispatcherLocationReviews.js';
import dispatcherHandoversRoutes from './routes/dispatcherHandovers.js';
import dispatcherFleetRoutes from './routes/dispatcherFleet.js';
import bagRefundRoutes from './routes/bagRefunds.js';
import bagFollowupRoutes from './routes/bagFollowups.js';
import reportRoutes from './routes/reports.js';
import driverRoutes from './routes/drivers.js';
import uploadRoutes from './routes/upload.js';
import deliveryChangeRoutes from './routes/deliveryChanges.js';
import eventRoutes from './routes/events.js';
import alertsRoutes from './routes/alerts.js';
import communicationRoutes from './routes/communications.js';
import handoffRoutes from './routes/handoffs.js';
import menuRoutes from './routes/menus.js';
import mealCreationRoutes from './routes/mealCreation.js';
import supyService from './services/supyService.js';
import customerRoutes from './routes/customers.js';
import incidentRoutes from './routes/incidents.js';
import storeKeeperScansRoutes from './routes/storeKeeperScans.js';
import bagNotesRoutes from './routes/bagNotes.js';
import deliveryIssuesRoutes from './routes/deliveryIssues.js';
import partnerAuthRoutes from './routes/partnerAuth.js';
import partnerPortalRoutes from './routes/partnerPortal.js';
import adminPartnerRoutes from './routes/adminPartners.js';
import memberAuthRoutes from './routes/memberAuth.js';
import memberPortalRoutes from './routes/memberPortal.js';
import webhookRoutes from './routes/webhooks.js';
import employeeRoutes from './routes/employees.js';
import matterCoreRoutes from './routes/matterCore.js';
import matterApiRoutes from './routes/matterApi.js';
import { createGallaboxSubscriptionLookupRouter } from './routes/gallaboxSubscriptionLookup.js';
import truckoomApiRoutes from './routes/truckoomApi.js';
import xeroRoutes from './routes/xero.js';
import vehicleRoutes from './routes/vehicles.js';
import yellowblockRoutes from './routes/yellowblock.js';
import externalDeliveryApiRoutes from './routes/externalDeliveryApi.js';
import externalReportingApiRoutes from './routes/externalReportingApi.js';
import externalDriverLocationApiRoutes from './routes/externalDriverLocationApi.js';
import mobileUpdatesRoutes from './routes/mobileUpdates.js';
import { createMcpRouter } from './routes/mcp.js';
import { createMcpOAuthIntegration } from './routes/mcpOAuth.js';

import { initRedis, getRedisClient } from './config/cache.js';
import { createAdapter } from '@socket.io/redis-adapter';
import { setupMongooseSlowQueryMonitoring } from './middleware/slowQueryLogger.js';
const customerServiceRuntime = mountCustomerServiceInAdmin({app,onError:()=>console.error('Customer service is unavailable while its Supabase connection is verified. Other app routes remain available.')});
if (process.env.CUSTOMER_SERVICE_STORAGE === 'supabase') {
  void customerServiceRuntime?.ready?.then(runtime => { customerServiceReady = Boolean(runtime); });
}
app.use('/api/traceability', traceabilityRoutes);
app.use('/api/mobile', mobileUpdatesRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/users/drivers', driverRoutes);
app.use('/api/users', userRoutes);
app.use('/api/deliveries', deliveryRoutes);
const mcpOAuth = createMcpOAuthIntegration();
app.use(mcpOAuth.router);
app.use('/api/mcp', createMcpRouter({ oauthProvider: mcpOAuth.provider }));
app.use('/api/collections', collectionRoutes);
app.use('/api/collection-refund-links', collectionRefundLinkRoutes);
app.use('/api/collection-refund-portal', accountsRefundPortalRoutes);
app.use(['/refund/complete', '/refund/portal'], (_req, res, next) => { res.set({ 'Cache-Control': 'no-store, private', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex, nofollow, noarchive' }); next(); });
app.use('/api/bags', bagRoutes);
app.use('/api/bag-operations', bagOperationsRoutes);
app.use('/api/dispatcher-location-reviews', dispatcherLocationReviewsRoutes);
app.use('/api/dispatcher-handovers', dispatcherHandoversRoutes);
app.use('/api/dispatcher-fleet', dispatcherFleetRoutes);
app.use('/api/bag-refunds', bagRefundRoutes);
app.use('/api/bag-followups', bagFollowupRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/drivers', driverRoutes);
app.use('/api/delivery-changes', deliveryChangeRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/alerts', alertsRoutes);
app.use('/api/communications', communicationRoutes);
app.use('/api/handoffs', handoffRoutes);
app.use('/api/menus', menuRoutes);
app.use('/api/meal-creation', mealCreationRoutes);
app.use('/api/matter-core', matterCoreRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/incidents', incidentRoutes);
app.use('/api/store-keeper-scans', storeKeeperScansRoutes);
app.use('/api/bag-notes', bagNotesRoutes);
app.use('/api/delivery-issues', deliveryIssuesRoutes);
app.use('/api/partner/auth', partnerAuthRoutes);
app.use('/api/partner', partnerPortalRoutes);
app.use('/api/admin/partners', adminPartnerRoutes);
app.use('/api/member/auth', memberAuthRoutes);
app.use('/api/member', memberPortalRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/matter', matterApiRoutes);
const gallaboxLookupRouter = createGallaboxSubscriptionLookupRouter();
app.use('/api/integrations/gallabox', gallaboxLookupRouter);
server.once('close', () => gallaboxLookupRouter.close());
app.use('/api/truckoom', truckoomApiRoutes);
app.use('/api/vehicles', vehicleRoutes);
app.use('/api/xero', xeroRoutes);
app.use('/api/yellowblock', yellowblockRoutes);
app.use('/api/external/deliveries', externalDeliveryApiRoutes);
app.use('/api/external/reporting', externalReportingApiRoutes);
app.use('/api/external/drivers', externalDriverLocationApiRoutes);


app.get('/api/health', (req, res) => {
  res.status(200).json({ 
    success: true, 
    message: 'Server is healthy',
    timestamp: new Date().toISOString(),
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    deployment: apiRuntime ? apiRuntime.status() : { role: 'legacy-jobs', backgroundJobs: !localPreviewMode,
      socketBusReady, reportEnabled: process.env.DRIVER_AUDIT_ENABLED === '1',
      ready: mongoose.connection.readyState === 1 && socketBusReady && reportReady && customerServiceReady }
  });
});

app.head('/api/health', (req, res) => {
  res.status(200).end();
});

app.get('/api/test', (req, res) => {
  res.json({ 
    success: true, 
    message: 'Server is running!',
    timestamp: new Date().toISOString()
  });
});

app.get('/api/users/drivers/test', (req, res) => {
  res.json({ 
    success: true, 
    message: 'Drivers endpoint is accessible!',
    timestamp: new Date().toISOString()
  });
});

io.on('connection', (socket) => {
  console.log('🔌 User connected:', socket.id);

  registerStaffSocket(socket);

  socket.on('disconnect', () => {
    console.log('🔌 User disconnected:', socket.id);
  });
});

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
    return next();
  }
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(path.join(__dirname, '../client/build', 'index.html'), (err) => {
    if (err) {
      console.error('Error serving index.html:', err);
      res.status(500).send('Error loading application');
    }
  });
});

app.use((err, req, res, next) => {
  console.error('🚨 Global error handler:', err.stack);
  
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

app.use('/api/*', (req, res) => {
  
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found`,
    availableRoutes: [
      'GET /api/test',
      'GET /api/users/drivers',
      'POST /api/users/drivers',
      'GET /api/users/drivers/:id',
      'GET /api/deliveries',
      'POST /api/deliveries',
      'GET /api/auth/me',
      'POST /api/auth/login'
    ]
  });
});

const PORT = process.env.PORT || 5000;
const localPreviewMode = process.env.LOCAL_PREVIEW_MODE === '1';

if (!localPreviewMode) await initRedis().catch((error) => {
  console.warn('⚠️  Redis initialization failed:', error.message);
  console.log('💡 Continuing without cache. Install Redis for production optimization.');
});

const redisPubClient = getRedisClient();
if (redisPubClient) {
  try {
    const redisSubClient = redisPubClient.duplicate();
    await redisSubClient.connect();
    io.adapter(createAdapter(redisPubClient, redisSubClient));
    socketBusReady = true;
    console.log('✅ Socket.io Redis adapter attached');
  } catch (error) {
    console.warn('⚠️  Failed to attach Socket.io Redis adapter:', error.message);
    console.warn('   Falling back to the default in-memory adapter — broadcasts will not reach every PM2 instance.');
  }
} else {
  console.warn('⚠️  Socket.io running without a Redis adapter (Redis unavailable) — cross-instance broadcasts will not reach every dispatcher in PM2 cluster mode.');
}

if (apiRuntime) {
  if (!process.env.MATTER_API_CONTROL_SOCKET) throw Error('Managed API control socket is required');
  const stopControl = await apiRuntime.listen(process.env.MATTER_API_CONTROL_SOCKET);
  let stopping = false;
  const stop = async () => {
    if (stopping) return; stopping = true;
    io.engine.close();
    await new Promise(resolve => server.close(resolve));
    await driverAuditIntegration.close?.();
    await activityJournal.flush().catch(() => {});
    await stopControl();
    process.exit(0);
  };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
}
server.listen(PORT, managedApi ? '127.0.0.1' : undefined, () => {
  console.log(`
🚀 Server running in ${process.env.NODE_ENV || 'development'} mode
📍 Port: ${PORT}
🌐 URL: http://localhost:${PORT}
📚 API: http://localhost:${PORT}/api
🔌 Socket.io: Enabled

📋 Available endpoints:
   ✅ GET  /api/test - Server test
   ✅ GET  /api/users/drivers - Get all drivers
   ✅ POST /api/users/drivers - Create driver
   ✅ GET  /api/users/drivers/:id - Get driver by ID
   ✅ GET  /api/auth/me - Get current user
   ✅ POST /api/auth/login - User login

🔧 Debug endpoints:
   ✅ GET  /api/users/drivers/test - Test drivers endpoint

📱 React app served from: ${path.join(__dirname, '../client/dist')}
  `);

});

if (!localPreviewMode && !managedApi) {
startFlaggedNotifier();
startCollectionRefundEmailsJob();
startRefundEscalationsJob();
startRecalculateDriverKpisJob();
startImportMatterDeliveriesJob();
startMatterDeliveryReviewsJob();
startMatterImportWorker(io);
startCaptureMatterSalesJob();
startRecordVehicleLocationsJob();
startReportingEmitter();
startCustomerTrackerVisitsJob(io);

supyService.warmCache();

if (process.env.ENABLE_FLAGGED_ALERTS === '1') {
  const intervalHours = parseInt(process.env.FLAGGED_ALERT_INTERVAL_HOURS || '24', 10);
  const intervalMs = intervalHours * 60 * 60 * 1000;
  try {
    startFlaggedNotifier(intervalMs);
    console.log('Flagged alerts notifier started; intervalHours=', intervalHours);
  } catch (err) {
    console.error('Failed to start flagged notifier:', err.message);
  }
}

} else {
  console.log(managedApi ? 'Managed web release: scheduled jobs remain with the existing job owner.' : 'Local preview mode: background jobs, cache warm-up, and Redis disabled.');
}

process.on('unhandledRejection', (err, promise) => {
  console.log('🚨 Unhandled Promise Rejection:', err.message);
  console.log(err.stack);
  server.close(() => {
    process.exit(1);
  });
});

process.on('uncaughtException', (err) => {
  console.log('🚨 Uncaught Exception:', err.message);
  console.log(err.stack);
  process.exit(1);
});

export { io };
