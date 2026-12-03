import {createSupportSubscriptionSource} from '../services/customerServiceLiveSubscriptions.js';
// A disposable local rehearsal: real support routes, auth and PostgreSQL commands,
// fictional accounts, and a read-only operational fixture. No production server,
// env loader, collector, remote database, provider send or operational write starts.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Staff from '../models/ServiceStaffProfile.js';
import ServiceRequest from '../models/ServiceRequest.js';
import Customer from '../models/Customer.js';
import Delivery from '../models/Delivery.js';
import Bag from '../models/Bag.js';
import { createCloudStore, encodeCloudRecord, configureCloudInbox, cloudInbox } from '../services/customerServiceCloudStore.js';
import { createCloudTransportFromPool } from '../services/customerServiceCloudTransport.js';
import { createCloudInboxReader } from '../services/customerServiceCloudInbox.js';
import { createExistingAppStaffAuth } from '../services/customerServiceStaffAuth.js';
import { resolveStaffLogin } from '../services/customerServiceStaffDirectory.js';
import { commandRequest } from '../services/customerServiceRequests.js';
import service from '../routes/customerService.js';
import directory from '../routes/customerServiceCustomers.js';
import { createServiceMediaRouter } from '../routes/customerServiceMedia.js';

export async function startSupportWorkspaceLocalPreview({ port = 5097, nutritionRoster = null } = {}) {
  if (process.env.CUSTOMER_SERVICE_TEST_ISOLATED !== 'true') throw Error('Set CUSTOMER_SERVICE_TEST_ISOLATED=true for this fictional local rehearsal.');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid local port.');
  if (cloudInbox() || mongoose.connections.some(connection => connection.readyState !== 0)) throw Error('Start this rehearsal in a separate process with no existing database runtime.');
  const originalFind = User.findById, originalDistinct = Customer.distinct, originalDelivery = Delivery.find, originalBag = Bag.find;
  const previousSecret = process.env.JWT_SECRET;
  const db = new PGlite();
  let server, cloudConfigured = false, closing;
  function stop() {
    if (!closing) closing = (async () => {
      if (server?.listening) { server.closeAllConnections(); await new Promise(done => server.close(done)); }
      if (cloudConfigured) configureCloudInbox(null);
      User.findById = originalFind; Customer.distinct = originalDistinct; Delivery.find = originalDelivery; Bag.find = originalBag;
      if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
      await db.close();
    })();
    return closing;
  }
  try {
  await db.waitReady;
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  for (const name of [
    'server/migrations/20261107_gallabox_inbox.sql',
    'supabase/migrations/20261107204719_gallabox_hosted_capture.sql',
    'supabase/migrations/20261107221358_gallabox_cloud_workflow.sql',
    'supabase/migrations/20261107231821_gallabox_staff_login_links.sql',
    'supabase/migrations/20261107233132_gallabox_message_time_index.sql',
    'supabase/migrations/20261109032038_gallabox_request_workflow.sql',
    'supabase/migrations/20261109120000_gallabox_request_issue_keys.sql'
  ]) await db.exec(fs.readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replace(/^CREATE EXTENSION.*\n/gm, ''));
  await db.exec("INSERT INTO gallabox_private.inbox_head(singleton,origin) VALUES(true,'fictional-local-support'); INSERT INTO gallabox_private.worker_control(singleton,enabled,writer_mode,workflow_mode,token_hash) VALUES(true,false,'cloud','cloud','fictional');");
  let tail = Promise.resolve();
  const pool = { async connect() { let release; const previous = tail; tail = new Promise(done => { release = done; }); await previous; return { query: sql => db.exec(sql), release }; } };
  const store = createCloudStore({ transport: createCloudTransportFromPool(async () => pool) });
  configureCloudInbox({ store, nutritionRoster, workflow: true, reader: createCloudInboxReader(store), hosted: true });
  cloudConfigured = true;
  const ObjectId = mongoose.Types.ObjectId;
  const leadId = String(new ObjectId()), reviewerId = String(new ObjectId()), deniedId = String(new ObjectId()), delegateId = String(new ObjectId());
  const designDemo = process.env.SUPPORT_PREVIEW_SCENARIO === 'dense';
  const customerName = designDemo ? 'Amina Karim' : 'Fictional customer';
  const leadName = designDemo ? 'Maya Reed' : 'Fictional lead';
  const subjects = new Map([leadId, reviewerId, deniedId, delegateId].map((id, i) => [id, {
    _id: id, isActive: true, role: 'admin', serviceOnly: true, permissionsConfigured: true,
    profile: { firstName: [leadName, 'Fictional reviewer', 'Denied account', 'Fictional assigner'][i], lastName: '' },
    email: 'fixture-' + i + '@example.invalid', permissions: {
      customer_service: i !== 2, deliveries: true, bags: true,
      ...(designDemo && i === 0 ? { dashboard: true, customers: true, subscription: true, users: true } : {})
    }
  }]));
  const fixtureGrants = new Map([[leadId, ['closeSensitive', 'approveExceptions']], [reviewerId, []], [delegateId, ['assignRequests']]]);
  for (const [i, id] of [...fixtureGrants.keys()].entries()) {
    await db.query("INSERT INTO gallabox_private.staff_directory VALUES($1,'fictional',$2,$3,$4,true,now())", [id, 'agent-' + i, subjects.get(id).profile.firstName, subjects.get(id).email]);
    await db.query("INSERT INTO gallabox_private.staff_login(provider,subject,staff_id,evidence) VALUES('matter',$1,$1,'fictional-local')", [id]);
    await Staff.create({ userId: id, enabled: true, mode: id === leadId ? 'supervisor' : 'reviewer', grants: fixtureGrants.get(id), displayName: subjects.get(id).profile.firstName });
  }
  User.findById = id => ({ select: async () => subjects.get(String(id)) || null });
  process.env.JWT_SECRET = randomUUID();
  const auth = createExistingAppStaffAuth({ resolve: resolveStaffLogin });
  const source = { source: 'gallabox', scope: 'fixture:channel' };
  const cid = new ObjectId(), oldCid = new ObjectId(), mid = new ObjectId(), cancellationMessage = new ObjectId(), imageId = new ObjectId(), deliveryId = new ObjectId();
  async function seed(kind, body) {
    const row = encodeCloudRecord(kind, { _id: new ObjectId(), ...body });
    await db.query('INSERT INTO gallabox_private.inbox_record(kind,id,body,payload,sha256,revision) VALUES($1,$2,$3,$4,$5,1)', [kind, row.id, row.body, row.payload, row.sha256]);
    return row.id;
  }
  const now = new Date();
  const received = designDemo ? new Date(now.getTime() - 12 * 60000) : now;
  const plans = [
    { id: 'fictional-sub-current', plan: { name: 'Thrive' }, status: 'active', start: '2026-12-01', end: '2026-12-28' },
    { id: 'fictional-sub-previous', plan: { name: 'Lean' }, status: 'expired', start: '2026-11-01', end: '2026-11-28' }
  ];
  if (designDemo) plans.push(
    { id: 'fixture-lean-dec', plan: { name: 'Lean' }, status: 'active', start: '2026-12-02', end: '2026-12-29' },
    ...['Balanced', 'Thrive', 'Lean'].map((name, i) => {
      const month = String(10 - i).padStart(2, '0');
      return { id: 'fixture-plan-' + month, plan: { name }, status: 'expired', start: '2026-' + month + '-01', end: '2026-' + month + '-28' };
    })
  );
  await seed('servicecustomerdirectorystates', { key: 'matter_customer_directory', activeGeneration: 'fictional', status: 'ready', lastSuccessfulAt: now, sourceObservedAt: now });
  await seed('servicecustomers', { customerId: 'matter:0007', matterCustomerId: '0007', name: customerName, email: 'customer@example.invalid', phone: '+971500000007', active: true, generation: 'fictional', sourceObservedAt: now, sourceStates: { nutritionDatabase: { state: 'available' } }, subscriptions: [] });
  if (!nutritionRoster) await seed('servicecustomers', { customerId:'matter:2577', matterCustomerId:'2577', name:'Fictional roster-only account',
    active:true, generation:'fictional', sourceObservedAt:now, sourceStates:{nutritionDatabase:{state:'available'}}, subscriptions:[] });
  await seed('servicesourcecontacts', { ...source, customerId: 'matter:0007', externalContactId: 'contact-7', matchState: 'matched' });
  await seed('serviceconversations', { ...source, _id: oldCid, customerName, lastMessageAt: new Date(now - 86400000), externalConversationId: 'older-unlinked-thread', sourceMetadata: { externalContactId: 'contact-7', synthetic: true, providerInbox: { status: 'resolved' } } });
  await seed('serviceconversations', { ...source, _id: cid, customerName, customerId: 'matter:0007', lastMessageAt: now, externalConversationId: 'current-verified-thread', sourceMetadata: { externalContactId: 'contact-7', synthetic: true, identityMatch: { kind: 'current_contact', method: 'exact_email' }, providerInbox: { status: 'open', observedAt: now } } });
  for (const [id, text] of [[mid, 'My delivery went to the old address. Please check it.'], [cancellationMessage, 'I would like to cancel my subscription. Please check the effective date.']]) await seed('servicemessages', { ...source, _id: id, conversationId: cid, externalMessageId: String(id), authorType: 'customer', authorName: customerName, sentAt: id === mid ? received : now, type: 'text', text });
  await seed('servicemessages', { ...source, _id: imageId, conversationId: cid, externalMessageId: 'fictional-image', authorType: 'customer', sentAt: now, type: 'image', mediaState: 'available', sourceMetadata: { media: { type: 'image', url: 'https://files.gallabox.com/fixture/fixture.png', mimeType: 'image/png' } } });
  Customer.distinct = async (field, query) => field === 'customerId' && query.matterCustomerId === '0007' ? ['LOCAL-FIXTURE-7'] : [];
  function operationalQuery(rows) { let selected = rows, field; const query = { select() { return query; }, where(key) { field = key; return query; }, equals(id) { selected = selected.filter(r => String(r[field]) === String(id)); return query; }, lt(id) { selected = selected.filter(r => String(r[field]) < String(id)); return query; }, sort() { return query; }, limit(n) { selected = selected.slice(0, n); return query; }, async lean() { return selected; } }; return query; }
  Delivery.find = query => operationalQuery(query.$or?.[0]?.matterCustomerId === '0007' && query.type === 'Delivery' ? [{ _id: deliveryId, type: 'Delivery', status: 'delivered', scheduledTime: now, matterSubscriptionId: 'fictional-sub-current', customerId: 'LOCAL-FIXTURE-7', addressDetails: { area: 'Fictional area' } }] : []);
  Bag.find = () => operationalQuery([]);
  const leadToken = jwt.sign({ id: leadId }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const { user: lead } = await auth.authenticate('Bearer ' + leadToken);
  let ticket = await commandRequest({ actor: lead, operation: 'create', requestId: randomUUID(), messageId: String(mid), title: 'Delivery at the old address', classification: { kind: 'complaint', topic: 'tag_delivery', subtopic: 'wrong_address' }, ownerId: leadId, nextAction: designDemo ? 'Confirm the address used for delivery' : 'Check the exact delivery and confirm the outcome', dueAt: new Date(Date.now() + 86400000).toISOString() });
  if (designDemo) {
    async function designMessage(text, authorType, sentAt, internalNote = false) {
      const id = new ObjectId();
      await seed('servicemessages', { ...source, _id: id, conversationId: cid, externalMessageId: String(id),
        authorType, authorName: authorType === 'staff' ? leadName : customerName, sentAt, type: 'text', text, internalNote });
      return String(id);
    }
    const note = await designMessage('The delivery record shows the previous address. I’ll check when the new address was saved.', 'staff', new Date(now - 6 * 60000), true);
    const reply = await designMessage('I updated my address yesterday. Can you check which address was on today’s delivery?', 'customer', new Date(now - 3 * 60000));
    for (const messageId of [note, reply]) {
      ticket = await commandRequest({ actor: lead, id: String(ticket._id), version: ticket.version, operation: 'link_message',
        requestId: randomUUID(), messageId, reason: 'Same delivery and address report.' });
    }
    ticket = await commandRequest({ actor: lead, id: String(ticket._id), version: ticket.version, operation: 'link_operation',
      requestId: randomUUID(), kind: 'delivery', targetId: String(deliveryId), messageId: String(mid) });
    // Historical fixture snapshots keep their own source message, ticket identity and outcome.
    for (const [days, title, message, outcome] of [
      [7, 'Pause next week’s meals', 'Can I pause next week’s meals?', 'Confirmed the requested pause dates with the customer.'],
      [15, 'Change delivery window', 'Could I use the afternoon delivery window?', 'Confirmed the updated delivery window with the customer.']
    ]) {
      const at = new Date(now - days * 86400000), closed = new Date(at.getTime() + 7200000);
      const messageId = new ObjectId(await designMessage(message, 'customer', at));
      await ServiceRequest.create({ conversationId: cid, customerName, user_id: '0007', originMessageId: messageId, originIssueKey: 'primary',
        evidenceMessageIds: [messageId], title, excerpt: message, receivedAt: at, createdAt: at, updatedAt: closed, ownerId: new ObjectId(leadId),
        status: 'resolved', version: 2, classification: { kind: 'inquiry', topic: 'tag_plan', group: 'Plan questions' },
        resolution: { outcomeLabel: outcome, at: closed, actorId: leadId },
        history: [{ event: 'create', actorId: leadId, at }, { event: 'resolve', actorId: leadId, at: closed, reason: outcome }] });
    }
  }
  const app = express();
  app.use((req, res, next) => {
    // Even an accidentally stale absolute-API client build must stay local.
    res.set('Content-Security-Policy', "connect-src 'self'; form-action 'self'; frame-src 'none'");
    next();
  });
  app.use(express.json());
  app.set('supportWorkspaceFixture', true);
  app.locals.supportSubscriptionSource = createSupportSubscriptionSource({list: async ({page, pageSize, customerId}) => {
    const rows = !customerId || customerId === '0007' ? plans.map(s => ({customer_id:'0007',
      subscription_id:s.id, plan:s.plan, subscription_status:s.status, starting_date:s.start, cycle_end_date:s.end})) : [];
    return {data:rows,meta:{page,page_size:pageSize,total_pages:Math.ceil(rows.length/pageSize),total_records:rows.length,next_page:null}};
  }});
  app.set('customerServiceAuth', auth);
  // This endpoint exists only in this explicitly isolated loopback process.
  const fixtureSessions = new Map([['reviewer', reviewerId], ['denied', deniedId], ['delegate', delegateId]]);
  app.get('/__preview/session', (req, res) => { const id = fixtureSessions.get(req.query.role) || leadId; res.set('Cache-Control', 'no-store').json({ token: jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '1h' }), user: subjects.get(id), ticketId: String(ticket._id), conversationId: String(cid), olderConversationId: String(oldCid), user_id: '0007', messageId: String(mid), cancellationMessageId: String(cancellationMessage), imageId: String(imageId), deliveryId: String(deliveryId) }); });
  app.get('/__preview/ticket', (_req, res) => res.redirect('/customer-service/workspace/tickets/' + ticket._id));
  if (designDemo) app.get('/customer-service/workspace/tickets/6b118c3252c9e4674c99e351', (_req, res) => res.redirect('/__preview/ticket'));
  app.get('/api/auth/me', async (req, res) => { try { await auth.authenticate(req.headers.authorization); const id = jwt.verify(req.headers.authorization.slice(7), process.env.JWT_SECRET).id; res.json({ success: true, data: { user: subjects.get(id) } }); } catch { res.status(401).json({ success: false, message: 'Staff sign-in required.' }); } });
  app.use('/api/customer-service', directory);
  const fixturePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jL1sAAAAASUVORK5CYII=', 'base64');
  app.use('/api/customer-service', createServiceMediaRouter({ fetchImpl: async url => { if (url !== 'https://files.gallabox.com/fixture/fixture.png') throw Error('Only fictional media is available.'); return new Response(fixturePng, { headers: { 'content-type': 'image/png' } }); } }));
  app.use('/api/customer-service', service);
  app.all('/api/*', (req, res) => res.status(404).json({ success: false, message: 'Outside this fictional support rehearsal.' }));
  const build = fileURLToPath(new URL('../../client/build', import.meta.url));
  app.use(express.static(build));
  app.get('*', (req, res) => res.sendFile(resolve(build, 'index.html')));
  server = app.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  return { app, server, db, store, url, seed, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const preview = await startSupportWorkspaceLocalPreview({ port: Number(process.env.SUPPORT_PREVIEW_PORT || 5097) });
  console.log('Fictional support rehearsal: ' + preview.url);
  console.log('Session setup is available only from the loopback /__preview/session endpoint. No live records or messages are used.');
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => preview.stop().then(() => process.exit(0)));
}
