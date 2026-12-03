import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import mongoose from 'mongoose';
import jwtTokens from 'jsonwebtoken';
import {
  createCloudStore,
  encodeCloudRecord,
  configureCloudInbox
} from './customerServiceCloudStore.js';
import { createCloudTransportFromPool } from './customerServiceCloudTransport.js';
import { createCloudInboxReader } from './customerServiceCloudInbox.js';
import { createExistingAppStaffAuth } from './customerServiceStaffAuth.js';
import { resolveStaffLogin } from './customerServiceStaffDirectory.js';
import { cloudCustomerContext } from './customerServiceCloudDirectory.js';
import * as reqs from './customerServiceRequests.js';
import Staff from '../models/ServiceStaffProfile.js';
import User from '../models/User.js';
import {
  manageTicketType,
  ticketTypeCatalog
} from './customerServiceTicketTypes.js';
import {
  workspaceTickets,
  workspaceOperations,
  verifiedWorkspaceAccount
} from './customerServiceWorkspaceReads.js';
import { requestWorkflowTopic } from '../config/customerServiceTopicTags.js';
import { workspaceEnabled } from '../routes/customerService.js';
const { ObjectId } = mongoose.Types;

test('staff workspace defaults on in production and honors explicit settings', () => {
  const req = { app: { get: () => false } };
  assert.equal(workspaceEnabled(req, { NODE_ENV: 'production' }), true);
  assert.equal(workspaceEnabled(req, {
    NODE_ENV: 'production',
    CUSTOMER_SERVICE_SUPPORT_WORKSPACE: 'false'
  }), false);
  assert.equal(workspaceEnabled(req, { NODE_ENV: 'test' }), false);
  assert.equal(workspaceEnabled(req, {
    NODE_ENV: 'test',
    CUSTOMER_SERVICE_SUPPORT_WORKSPACE: 'true'
  }), true);
  assert.equal(workspaceEnabled({ app: { get: () => true } }, {}), true);
});

test('isolated staff workspace with canonical PostgreSQL records', async (t) => {
  const db = new PGlite();
  await db.waitReady;
  const previousSecret = process.env.JWT_SECRET;
  t.after(async () => {
    configureCloudInbox(null);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    await db.close();
  });
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  for (const name of [
    'server/migrations/20261107_gallabox_inbox.sql',
    'supabase/migrations/20261107204719_gallabox_hosted_capture.sql',
    'supabase/migrations/20261107221358_gallabox_cloud_workflow.sql',
    'supabase/migrations/20261107231821_gallabox_staff_login_links.sql',
    'supabase/migrations/20261107233132_gallabox_message_time_index.sql',
    'supabase/migrations/20261109032038_gallabox_request_workflow.sql',
    'supabase/migrations/20261109120000_gallabox_request_issue_keys.sql'
  ]) {
    await db.exec(
      fs
        .readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
        .replace(/^CREATE EXTENSION.*\n/gm, '')
    );
  }
  await db.exec(
    "INSERT INTO gallabox_private.inbox_head(singleton,origin) VALUES(true,'fictional-workspace'); INSERT INTO gallabox_private.worker_control(singleton,enabled,writer_mode,workflow_mode,token_hash) VALUES(true,false,'cloud','cloud','fictional');"
  );
  // Serialize independent connections, just as a one-client pg.Pool would.
  let tail = Promise.resolve();
  const pool = {
    async connect() {
      let free;
      const prior = tail;
      tail = new Promise((r) => (free = r));
      await prior;
      return { query: (sql) => db.exec(sql), release: free };
    }
  };
  const store = createCloudStore({
    transport: createCloudTransportFromPool(async () => pool)
  });
  const reader = createCloudInboxReader(store);
  configureCloudInbox({ store, workflow: true, reader, hosted: true });
  const staffId = String(new ObjectId()),
    cid = new ObjectId(),
    mid = new ObjectId(),
    other = new ObjectId();
  const subject = {
    _id: staffId,
    isActive: true,
    role: 'viewer',
    permissionsConfigured: true,
    permissions: { customer_service: true }
  };
  await db.query(
    "INSERT INTO gallabox_private.staff_directory VALUES($1,'fictional','owner','Support lead','lead@fixture.invalid',true,now())",
    [staffId]
  );
  await db.query(
    "INSERT INTO gallabox_private.staff_login(provider,subject,staff_id,evidence) VALUES('matter',$1,$1,'fictional')",
    [staffId]
  );
  const profile = await Staff.create({
    userId: staffId,
    enabled: true,
    mode: 'supervisor',
    displayName: 'Support lead'
  });
  // Supply only the isolated staff account lookup. The existing JWT verification and subject mapping run.
  t.mock.method(User, 'findById', (id) => ({
    select: () => (String(id) === staffId ? subject : null)
  }));
  process.env.JWT_SECRET = randomUUID();
  const jwt = jwtTokens.sign({ id: staffId }, process.env.JWT_SECRET, {
    expiresIn: '10m'
  });
  const auth = createExistingAppStaffAuth({ resolve: resolveStaffLogin });
  const { user: actor } = await auth.authenticate('Bearer ' + jwt);
  await assert.rejects(auth.authenticate('Bearer invalid'));
  async function seed(kind, body) {
    const r = encodeCloudRecord(kind, body);
    await db.query(
      'INSERT INTO gallabox_private.inbox_record(kind,id,body,payload,sha256,revision) VALUES($1,$2,$3,$4,$5,1)',
      [kind, r.id, r.body, r.payload, r.sha256]
    );
  }
  const source = { source: 'gallabox', scope: 'fictional:channel' };
  await seed('servicecustomerdirectorystates', {
    _id: new ObjectId(),
    key: 'matter_customer_directory',
    activeGeneration: 'isolated',
    status: 'ready'
  });
  await seed('servicecustomers', {
    _id: new ObjectId(),
    name: 'Preview account',
    active: true,
    generation: 'isolated',
    customerId: 'matter:0007',
    matterCustomerId: '0007',
    sourceStates: { nutritionDatabase: { state: 'available' } },
    subscriptions: [{ id: 'sub-A' }, { id: 'sub-B' }]
  });
  await seed('serviceconversations', {
    ...source,
    _id: cid,
    customerName: 'Preview account',
    customerId: 'matter:0007',
    lastMessageAt: new Date(),
    externalConversationId: 'fixture-thread',
    sourceMetadata: {
      externalContactId: 'contact-A',
      identityMatch: { kind: 'current_contact', method: 'exact_email' },
      providerInbox: { status: 'open' }
    }
  });
  await seed('servicesourcecontacts', {
    _id: new ObjectId(),
    ...source,
    customerId: 'matter:0007',
    externalContactId: 'contact-A',
    matchState: 'matched'
  });
  for (const [i, id] of [mid, other].entries())
    await seed('servicemessages', {
      ...source,
      _id: id,
      conversationId: cid,
      externalMessageId: 'fixture-' + i,
      authorType: 'customer',
      sentAt: new Date(),
      type: 'text',
      text: 'Fictional support question ' + i
    });
  const detail = () =>
    reader.detail({ actor, profile, conversationId: String(cid) });
  const conversation = (await detail()).conversation;
  assert.equal(conversation.sourceAccountMatched, true);
  const account = await cloudCustomerContext({
    store,
    actor,
    profile,
    customerId: conversation.customerId
  });
  assert.equal(account.customer.user_id, '0007');
  assert.equal(account.subscriptions.length, 2);
  const create = (id, extra = {}) =>
    reqs.commandRequest({
      actor,
      operation: 'create',
      messageId: String(id),
      title: 'Preview ticket',
      ownerId: staffId,
      classification: {
        kind: 'inquiry',
        topic: 'tag_delivery',
        subtopic: 'late_delivery'
      },
      dueAt: new Date(Date.now() + 600000).toISOString(),
      nextAction: 'Check source',
      requestId: randomUUID(),
      ...extra
    });
  const sibling = await create(other),
    created = await create(mid),
    ticketId = String(created._id);
  const command = {
    actor,
    requestId: randomUUID(),
    operation: 'progress',
    id: ticketId,
    version: created.version,
    reason: 'Checked fixture evidence',
    action: 'Verify next update',
    dueAt: new Date().toISOString()
  };
  await reqs.commandRequest(command);
  await reqs.commandRequest(command);
  await assert.rejects(
    reqs.commandRequest({ ...command, requestId: randomUUID() }),
    (e) => e.statusCode === 409
  );
  const reload = await reqs.workspaceTicket({ actor, requestId: ticketId });
  assert.equal(reload.history.filter((x) => x.event === 'progress').length, 1);
  assert.equal(String(reload.originMessageId), String(mid));
  assert.deepEqual(
    (await reqs.workspaceTicket({ actor, requestId: String(sibling._id) }))
      .history,
    sibling.history
  );
  assert.deepEqual(
    (await detail()).conversation.providerInbox,
    conversation.providerInbox
  );
  t.diagnostic(
    'existing JWT verification, linked staff, captured conversation, exact upstream user_id, two subscriptions, source-linked creation, progress, retry, stale version, reload, sibling and provider preservation'
  );

  const classified = await reqs.commandRequest({
    actor,
    id: ticketId,
    requestId: randomUUID(),
    operation: 'classify',
    version: reload.version,
    classification: {
      kind: 'complaint',
      topic: 'tag_delivery',
      subtopic: 'late_delivery'
    }
  });
  assert.equal(classified.classification.kind, 'complaint');
  assert.equal(classified.history.at(-1).event, 'classify');
  assert.equal(
    (await reqs.workspaceTicket({ actor, requestId: String(sibling._id) }))
      .classification.kind,
    'inquiry'
  );
  const catalog = await ticketTypeCatalog();
  assert.equal(catalog.types.length, 50);
  const def = {
    name: 'Preview delay',
    topic: 'tag_delivery',
    template: 'late_delivery',
    active: true
  };
  const manage = (version, type, requestId = randomUUID()) =>
    manageTicketType({ actor, version, type, requestId });
  const { type } = await manage(0, def);
  assert.equal(
    (await reqs.requestDefinitions()).topics
      .find((x) => x.id === 'tag_delivery')
      .includes.at(-1).id,
    type.id
  );
  await assert.rejects(
    manage(0, { ...type, name: 'Concurrent edit' }),
    (e) => e.statusCode === 409
  );
  const nid = new ObjectId();
  await seed('servicemessages', {
    ...source,
    _id: nid,
    conversationId: cid,
    externalMessageId: 'type-test',
    authorType: 'customer',
    type: 'text',
    sentAt: new Date(),
    text: 'Synthetic delayed delivery'
  });
  const custom = await create(nid, {
    user_id: '0007',
    classification: {
      kind: 'complaint',
      topic: type.topic,
      subtopic: type.id,
      workflowTopic: 'refund'
    }
  });
  assert.equal(requestWorkflowTopic(custom.classification), 'delivery_missed');
  assert.equal(custom.user_id, '0007');
  assert.equal(custom.priority, undefined);
  const change = (version, operation, extra) =>
    reqs.commandRequest({
      actor,
      requestId: randomUUID(),
      id: String(custom._id),
      version,
      operation,
      ...extra
    });
  await assert.rejects(
    change(custom.version, 'priority', { priority: 'urgent' }),
    (e) => e.statusCode === 400
  );
  const prioritized = await change(custom.version, 'priority', {
    priority: 'high'
  });
  assert.equal(prioritized.history.at(-1).event, 'priority');
  const edits = await Promise.allSettled([
    change(prioritized.version, 'priority', { priority: 'low' }),
    change(prioritized.version, 'priority', { priority: 'medium' })
  ]);
  assert.equal(edits.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(
    edits.find((x) => x.status === 'rejected').reason.statusCode,
    409
  );
  const saveKey = randomUUID();
  await manage(1, { ...type, name: 'Revised delay' }, saveKey);
  await manage(1, { ...type, name: 'Revised delay' }, saveKey);
  await manage(2, { ...type, name: 'Revised delay', active: false });
  const definitions = await reqs.requestDefinitions();
  assert.equal(definitions.ticketTypes.version, 3);
  assert.equal(definitions.topics.length, 10);
  assert.equal(
    definitions.topics.reduce((n, t) => n + t.includes.length, 0),
    50
  );
  const before = await reqs.workspaceTicket({
    actor,
    requestId: String(custom._id)
  });
  assert.equal(before.classification.typeSnapshot.name, 'Preview delay');
  assert.equal(requestWorkflowTopic(before.classification), 'delivery_missed');
  await assert.rejects(
    change(before.version, 'classify', {
      classification: { kind: 'inquiry', topic: type.topic, subtopic: type.id }
    }),
    (e) => e.statusCode === 400
  );
  assert.equal(
    (
      await workspaceTickets({
        actor,
        profile,
        filters: { type: type.id, user_id: '0007' }
      })
    ).counts.open,
    1
  );
  await assert.rejects(
    workspaceOperations({ actor, profile, ticket: custom, kind: 'bag' }),
    (e) => e.statusCode === 403
  );
  const otherStaff = String(new ObjectId());
  await db.query(
    "INSERT INTO gallabox_private.staff_directory VALUES($1,'fictional','reviewer','Reviewer','reviewer@fixture.invalid',true,now())",
    [otherStaff]
  );
  await db.query(
    "INSERT INTO gallabox_private.staff_login(provider,subject,staff_id,evidence) VALUES('matter',$1,$1,'fixture')",
    [otherStaff]
  );
  await Staff.create({ userId: otherStaff, enabled: true, mode: 'reviewer' });
  const reviewer = (
    await createExistingAppStaffAuth({
      resolve: resolveStaffLogin,
      authenticate: async () => ({ ...subject, _id: otherStaff })
    }).authenticate('Bearer fictional')
  ).user;
  await assert.rejects(
    manageTicketType({
      actor: reviewer,
      requestId: randomUUID(),
      version: 3,
      type: def
    }),
    (e) => e.statusCode === 403
  );
  await assert.rejects(
    reqs.workspaceTicket({ actor: reviewer, requestId: String(custom._id) }),
    (e) => e.statusCode === 404
  );
  const unlinked = new ObjectId();
  await seed('serviceconversations', {
    _id: unlinked,
    ...source,
    externalConversationId: 'unknown-account',
    sourceMetadata: { externalContactId: 'unknown' }
  });
  assert.equal(
    await verifiedWorkspaceAccount({
      actor,
      profile,
      conversationId: String(unlinked)
    }),
    null
  );
  t.diagnostic(
    '10 topics and 50 builtin details, definition lifecycle and snapshot, supervised access, denied ticket and ops reads, concurrent priority writes, opaque identity, unresolved contact'
  );

  const catalogFilters = await reader.list({
    actor,
    profile,
    filters: { identity: 'unlinked' }
  });
  assert.deepEqual(
    catalogFilters.conversations.map((c) => c._id),
    [String(unlinked)]
  );
  const authorized = (
    await createExistingAppStaffAuth({
      resolve: resolveStaffLogin,
      authenticate: async () => ({
        ...subject,
        role: 'dispatcher',
        permissions: { ...subject.permissions, bags: true, deliveries: true }
      })
    }).authenticate('Bearer synthetic')
  ).user;
  const targetId = String(new ObjectId()),
    different = String(new ObjectId());
  const queries = [];
  t.mock.method(mongoose.Query.prototype, 'exec', async function () {
    const filter = this.getFilter();
    queries.push([this.model.modelName, this.op, filter]);
    if (this.op === 'distinct') {
      assert.equal(this.model.modelName, 'Customer');
      assert.deepEqual(filter, { matterCustomerId: '0007' });
      return ['local-A', 'local-B'];
    }
    assert.equal(this.op, 'find');
    if (this.model.modelName === 'Bag') {
      assert.deepEqual(filter, {
        location: 'customer',
        'assignedTo.customer.customerId': { $in: ['local-A', 'local-B'] }
      });
      return [];
    }
    assert.equal(this.model.modelName, 'Delivery');
    assert.deepEqual(filter.$or, [
      { matterCustomerId: '0007' },
      {
        matterCustomerId: { $in: [null, ''] },
        customerId: { $in: ['local-A', 'local-B'] }
      }
    ]);
    assert.ok(['Delivery', 'Collection'].includes(filter.type));
    return String(filter._id) === targetId
      ? [{ _id: targetId, type: filter.type, status: 'pending' }]
      : [];
  });
  await workspaceOperations({
    actor: authorized,
    profile,
    ticket: custom,
    kind: 'bag'
  });
  await workspaceOperations({
    actor: authorized,
    profile,
    ticket: custom,
    kind: 'collection',
    targetId
  });
  const link = {
    actor: authorized,
    id: String(custom._id),
    operation: 'link_operation',
    requestId: randomUUID(),
    version: before.version,
    kind: 'delivery',
    targetId,
    messageId: String(nid)
  };
  await assert.rejects(
    reqs.commandRequest({
      ...link,
      targetId: different,
      requestId: randomUUID()
    }),
    (err) => err.statusCode === 404
  );
  await assert.rejects(
    reqs.commandRequest({
      ...link,
      messageId: String(mid),
      requestId: randomUUID()
    }),
    (err) => err.statusCode === 400
  );
  await reqs.commandRequest(link);
  await reqs.commandRequest(link);
  const after = await reqs.workspaceTicket({
    actor,
    requestId: String(custom._id)
  });
  assert.equal(after.operationLinks.length, 1);
  assert.equal(after.operationLinks[0].user_id, '0007');
  assert.equal(after.operationLinks[0].targetId, targetId);
  assert.equal(
    after.history.filter((h) => h.event === 'link_operation').length,
    1
  );
  assert.ok(
    queries.some(
      ([model, op, filter]) =>
        model === 'Delivery' && filter.type === 'Collection'
    )
  );
  t.diagnostic(
    'exact Mongo projections and evidence-linked command with a simulated read-only Mongo boundary'
  );
});
