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
import { cloudCustomerContext, cloudCustomerDirectory, upstreamUserId } from './customerServiceCloudDirectory.js';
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

test('upstream IDs require eligible database evidence and preserve exact strings', () => {
  const customer = { customerId: 'matter:0007', matterCustomerId: '0007', sourceStates: { nutritionDatabase: { state: 'available' } } };
  assert.equal(upstreamUserId(customer), '0007');
  for (const changed of [
    { ...customer, matterCustomerId: '7' },
    { ...customer, matterCustomerId: 7 },
    { ...customer, eligibleForAutomaticMatching: false },
    { ...customer, sourceStates: { api: { state: 'available' } } },
    { ...customer, sourceStates: { nutritionDatabase: { state: 'retained' } } },
    { ...customer, sourceStates: { nutritionDatabase: { state: 'available', eligibleForAutomaticMatching: false } } }
  ]) assert.equal(upstreamUserId(changed), null);
});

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
    const insert = target => target.query(
      'INSERT INTO gallabox_private.inbox_record(kind,id,body,payload,sha256,revision) VALUES($1,$2,$3,$4,$5,1)',
      [kind, r.id, r.body, r.payload, r.sha256]
    );
    if (['servicerequests', 'servicecommands'].includes(kind)) {
      await db.transaction(async tx => {
        await tx.exec("SELECT set_config('gallabox.workflow_writer','cloud',true)");
        await insert(tx);
      });
    } else await insert(db);
  }
  const source = { source: 'gallabox', scope: 'fictional:channel' };
  await seed('servicecustomerdirectorystates', {
    _id: new ObjectId(),
    key: 'matter_customer_directory',
    activeGeneration: 'isolated',
    status: 'ready',
    lastSuccessfulAt: '2026-12-04T07:00:00.000Z',
    report: { uniqueCustomers: 1, nutritionDatabaseRead: { sourceCustomerTotal: 1,
      fullCustomerDirectory: true, reconciled: true, sourcePagesExhausted: true } }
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
    customerId: conversation.customerId,
    subscriptionSource: {account: async id => {
      assert.equal(id, '0007');
      return {subscriptions:[{subscriptionId:'live-A'}, {subscriptionId:'live-B'}], subscriptionSource:{state:'available'}};
    }}
  });
  assert.equal(account.customer.user_id, '0007');
  assert.deepEqual(account.subscriptions.map(s=>s.subscriptionId), ['live-A','live-B']);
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
  assert.equal(created.user_id, '0007', 'the server derives the verified upstream ID when the existing staff flow omits it');
  assert.equal(sibling.user_id, '0007');
  assert.equal((await workspaceTickets({ actor, profile, filters: { user_id: '0007' } })).counts.open, 2);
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

  await t.test('an older grouped thread reuses the same verified native contact, while conflicts and overrides still block', async () => {
    const anchor = new ObjectId('000000000000000000000001');
    await seed('serviceconversations', {
      _id: anchor, ...source, externalConversationId: 'older-same-contact',
      customerName: 'Older captured label', sourceMetadata: { externalContactId: 'contact-A' }
    });
    const isUnlinked = async () => (await reader.list({ actor, profile, filters: { identity: 'unlinked' } }))
      .conversations.some(row => row._id === String(anchor) && row.customerId === null);
    const resolved = await verifiedWorkspaceAccount({ actor, profile, conversationId: String(anchor) });
    assert.equal(resolved.user_id, '0007');
    const groupedDetail = (await reader.detail({ actor, profile, conversationId: String(anchor) })).conversation;
    assert.equal(groupedDetail.customerId, 'matter:0007');
    assert.equal(groupedDetail.sourceAccountMatched, true);
    assert.equal((await store.record('serviceconversations', String(anchor))).customerId, undefined, 'resolving the view does not rewrite source history');
    const groupedList = await reader.list({ actor, profile });
    assert.equal(groupedList.conversations.find(c => c._id === String(anchor)).customerId, 'matter:0007');
    assert.equal((await reader.list({ actor, profile, filters: { identity: 'unlinked' } })).conversations.some(c => c._id === String(anchor)), false);

    const ownedAnchorTicket = new ObjectId();
    await seed('servicerequests', {
      _id: ownedAnchorTicket, conversationId: anchor, ownerId: otherStaff,
      user_id: '0007', title: 'Assigned older-thread issue', status: 'open'
    });
    try {
      const ownerProfile = await Staff.findOne({ userId: otherStaff }).lean();
      assert.equal((await verifiedWorkspaceAccount({ actor: reviewer, profile: ownerProfile, conversationId: String(anchor) })).user_id, '0007',
        'the accountable owner of the older source-linked ticket can read its proven account without being assigned to the newer thread');
      const ownedContext = await cloudCustomerContext({ store, actor: reviewer, profile: ownerProfile, customerId: 'matter:0007' });
      assert.deepEqual(ownedContext.conversations.map(c => c.id), [String(anchor)], 'recovering an account does not add an unassigned sibling to account history');
      assert.equal(ownedContext.conversationCount, 1);
      const ownedDirectory = await cloudCustomerDirectory({ store, actor: reviewer, profile: ownerProfile, q: '0007' });
      assert.equal(ownedDirectory.total, 1, 'the owner can discover the recovered account in Users before opening Profile');
      assert.equal(ownedDirectory.records[0].user_id, '0007');
      assert.equal(ownedDirectory.records[0].matchState, 'linked_identity_unverified');
      assert.deepEqual(ownedDirectory.counts, { directoryCustomers: 1, linkedCustomers: 1, unmatchedContacts: 0, unmatchedConversations: 0 });
      assert.equal((await cloudCustomerDirectory({ store, actor: reviewer, profile: ownerProfile, view: 'unmatched' })).total, 0);
      await assert.rejects(cloudCustomerContext({ store, actor: reviewer, profile: ownerProfile, customerId: 'matter:7' }), e => e.statusCode === 403);
      const staleThread = new ObjectId();
      await seed('serviceconversations', { _id: staleThread, ...source, customerId: 'matter:0007', sourceMetadata: { externalContactId: 'contact-A', identityMatch: { kind: 'current_contact', state: 'needs_revalidation' } } });
      try {
        await assert.rejects(cloudCustomerContext({ store, actor: reviewer, profile: ownerProfile, customerId: 'matter:0007' }), e => e.statusCode === 403,
          'a current-source contradiction cannot be used to recover permission from an older anchor');
        const deniedDirectory = await cloudCustomerDirectory({ store, actor: reviewer, profile: ownerProfile });
        assert.equal(deniedDirectory.total, 0);
        assert.deepEqual(deniedDirectory.counts, { directoryCustomers: 0, linkedCustomers: 0, unmatchedContacts: 1, unmatchedConversations: 1 });
        const unmatched = await cloudCustomerDirectory({ store, actor: reviewer, profile: ownerProfile, view: 'unmatched' });
        assert.equal(unmatched.total, 1);
        assert.equal(unmatched.records[0].matchState, 'linked_identity_unverified');
      } finally {
        await db.query("DELETE FROM gallabox_private.inbox_record WHERE kind='serviceconversations' AND id=$1", [String(staleThread)]);
      }
      const [nativeContact] = await store.query("SELECT json_agg(body) FROM gallabox_private.inbox_record WHERE kind='servicesourcecontacts' AND body->>'externalContactId'='contact-A'");
      await db.query("DELETE FROM gallabox_private.inbox_record WHERE kind='servicesourcecontacts' AND id=$1", [String(nativeContact._id)]);
      await seed('servicesourcecontacts', { ...nativeContact, matchState: 'unmatched' });
      try {
        assert.equal((await cloudCustomerDirectory({ store, actor: reviewer, profile: ownerProfile })).total, 0, 'an unverified native contact cannot recover a customer in Users');
        await assert.rejects(cloudCustomerContext({ store, actor: reviewer, profile: ownerProfile, customerId: 'matter:0007' }), e => e.statusCode === 403);
        assert.equal((await cloudCustomerDirectory({ store, actor: reviewer, profile: ownerProfile, view: 'unmatched' })).records[0].matchState, 'unmatched');
      } finally {
        await db.query("DELETE FROM gallabox_private.inbox_record WHERE kind='servicesourcecontacts' AND id=$1", [String(nativeContact._id)]);
        await seed('servicesourcecontacts', nativeContact);
      }
      const duplicateContact = new ObjectId();
      await seed('servicesourcecontacts', { ...nativeContact, _id: duplicateContact });
      try {
        assert.equal((await cloudCustomerDirectory({ store, actor: reviewer, profile: ownerProfile })).total, 0);
        await assert.rejects(cloudCustomerContext({ store, actor: reviewer, profile: ownerProfile, customerId: 'matter:0007' }), e => e.statusCode === 403);
        const ambiguous = await cloudCustomerDirectory({ store, actor: reviewer, profile: ownerProfile, view: 'unmatched' });
        assert.equal(await isUnlinked(), true);
        assert.equal(ambiguous.total, 1, 'one captured contact group remains one unmatched row despite ambiguous source records');
        assert.equal(ambiguous.counts.unmatchedContacts, 1);
        assert.equal(ambiguous.records[0].matchState, 'ambiguous');
        assert.equal(ambiguous.records[0].sourceContactId, null);
      } finally {
        await db.query("DELETE FROM gallabox_private.inbox_record WHERE kind='servicesourcecontacts' AND id=$1", [String(duplicateContact)]);
      }
    } finally {
      await db.query("DELETE FROM gallabox_private.inbox_record WHERE kind='servicerequests' AND id=$1", [String(ownedAnchorTicket)]);
    }

    for (const changed of [
      { customerId: 'matter:0008', identityMatch: { kind: 'current_contact' } },
      { customerId: 'matter:0007', identityMatch: { kind: 'current_contact', state: 'needs_revalidation' } },
      { customerId: 'matter:0007', identityMatch: { kind: 'current_contact' }, captureIdentityConflict: { reason: 'synthetic conflict' } }
    ]) {
      const conflictId = new ObjectId();
      const { customerId, ...metadata } = changed;
      await seed('serviceconversations', { _id: conflictId, ...source, customerId, sourceMetadata: { externalContactId: 'contact-A', ...metadata } });
      assert.equal(await verifiedWorkspaceAccount({ actor, profile, conversationId: String(anchor) }), null);
      assert.equal((await reader.detail({ actor, profile, conversationId: String(anchor) })).conversation.sourceAccountMatched, false);
      assert.equal(await isUnlinked(), true);
      await db.query("DELETE FROM gallabox_private.inbox_record WHERE kind='serviceconversations' AND id=$1", [String(conflictId)]);
    }
    const contacts = await store.query("SELECT json_agg(body) FROM gallabox_private.inbox_record WHERE kind='servicesourcecontacts' AND body->>'externalContactId'='contact-A'");
    const overrideId = new ObjectId();
    await seed('servicecommands', { _id: overrideId, kind: 'contact.link', result: { contactId: String(contacts[0]._id), version: 1, operation: 'link', customerId: 'matter:0007' } });
    assert.equal(await isUnlinked(), true);
    assert.equal(await verifiedWorkspaceAccount({ actor, profile, conversationId: String(anchor) }), null, 'even a same-account navigation override is not operational proof');
    await db.query("DELETE FROM gallabox_private.inbox_record WHERE kind='servicecommands' AND id=$1", [String(overrideId)]);
    await db.query("DELETE FROM gallabox_private.inbox_record WHERE kind='serviceconversations' AND id=$1", [String(anchor)]);
  });

  await t.test('a browser cannot replace the proven user_id and omitted IDs remain discoverable after reload', async () => {
    const id = new ObjectId();
    await seed('servicemessages', { _id: id, ...source, conversationId: cid, externalMessageId: 'identity-assertion', authorType: 'customer', type: 'text', text: 'Synthetic identity regression', sentAt: new Date() });
    await assert.rejects(create(id, { user_id: '7' }), e => e.statusCode === 409 && /Account linkage changed/.test(e.message));
    const request = await create(id);
    assert.equal(request.user_id, '0007');
    assert.equal((await reqs.workspaceTicket({ actor, requestId: String(request._id) })).user_id, '0007');
    assert.ok((await workspaceTickets({ actor, profile, filters: { user_id: '0007', view: 'all' } })).tickets.some(r => r.id === String(request._id)));
    assert.equal((await workspaceTickets({ actor, profile, filters: { user_id: '7', view: 'all' } })).tickets.length, 0);
  });

  await t.test('a delegated assigner can attach source-proven identity when assigning to someone else', async () => {
    const delegateId = String(new ObjectId());
    await db.query("INSERT INTO gallabox_private.staff_directory VALUES($1,'fictional','delegate','Assigner','delegate@fixture.invalid',true,now())", [delegateId]);
    await db.query("INSERT INTO gallabox_private.staff_login(provider,subject,staff_id,evidence) VALUES('matter',$1,$1,'fixture')", [delegateId]);
    const delegateProfile = await Staff.create({ userId: delegateId, enabled: true, mode: 'reviewer', grants: ['assignRequests'] });
    const { user: delegate } = await createExistingAppStaffAuth({
      resolve: resolveStaffLogin, authenticate: async () => ({ ...subject, _id: delegateId })
    }).authenticate('Bearer fictional');
    const readCustomer = () => cloudCustomerContext({ store, actor: delegate, profile: delegateProfile, customerId: 'matter:0007' });
    await assert.rejects(readCustomer(), e => e.statusCode === 403);
    const id = new ObjectId();
    await seed('servicemessages', { _id: id, ...source, conversationId: cid, externalMessageId: 'delegated-handoff',
      authorType: 'customer', type: 'text', text: 'Synthetic delegated handoff', sentAt: new Date() });
    await assert.rejects(create(id, { actor: reviewer }), e => e.statusCode === 403);
    await assert.rejects(create(id, { actor: delegate, user_id: '7' }), e => e.statusCode === 409);
    const ticket = await create(id, { actor: delegate, ownerId: staffId });
    assert.equal(ticket.user_id, '0007');
    assert.equal(String(ticket.ownerId), staffId);
    await assert.rejects(readCustomer(), e => e.statusCode === 403);
    const history = await workspaceTickets({ actor, profile, filters: { user_id: '0007', view: 'all' } });
    assert.ok(history.tickets.some(row => row.id === String(ticket._id)));

    const unverified = new ObjectId(), unverifiedMessage = new ObjectId();
    await seed('serviceconversations', { ...source, _id: unverified, customerId: 'matter:0008',
      externalConversationId: 'unverified-handoff', sourceMetadata: { externalContactId: 'unmatched-delegated-contact' } });
    await seed('servicemessages', { _id: unverifiedMessage, ...source, conversationId: unverified, externalMessageId: 'unverified-handoff-message',
      authorType: 'customer', type: 'text', text: 'Synthetic unverified handoff', sentAt: new Date() });
    await assert.rejects(create(unverifiedMessage, { actor: delegate, user_id: '0008' }), e => e.statusCode === 409);
    const sourceOnly = await create(unverifiedMessage, { actor: delegate });
    assert.ok(!sourceOnly.user_id);
    assert.equal(String(sourceOnly.originMessageId), String(unverifiedMessage));
  });

  await t.test('a previously unmatched bag-return chat uses the published user_id without rewriting contact history or widening assigned access', async () => {
    const freshUser = new ObjectId(), freshContact = new ObjectId(), freshConversation = new ObjectId(),
      siblingConversation = new ObjectId(), freshMessage = new ObjectId();
    const savedManifest = await store.query("SELECT body FROM gallabox_private.inbox_record WHERE kind='servicecustomerdirectorystates'");
    const observedAt = '2026-12-04T07:00:00.000Z';
    const updateManifest = body => db.query("UPDATE gallabox_private.inbox_record SET body=$1 WHERE kind='servicecustomerdirectorystates'", [body]);
    await updateManifest({ ...savedManifest, lastSuccessfulAt: observedAt, sourceObservedAt: observedAt,
      report: { uniqueCustomers: 2, nutritionDatabaseRead: { sourceCustomerTotal: 2, fullCustomerDirectory: true, reconciled: true, sourcePagesExhausted: true } } });
    await seed('servicecustomers', { _id: freshUser, customerId: 'matter:0099', matterCustomerId: '0099',
      active: true, generation: 'isolated', name: 'Fictional return customer', phone: '0501112299', subscriptions: [],
      accountStatus: 'expired', sourceStates: { nutritionDatabase: { state: 'available' } } });
    const sourceContact = { _id: freshContact, scope: source.scope, externalContactId: 'fresh-return-contact',
      origin: 'gallabox_api', observedAt, phone: '+971 50 111 2299', matchState: 'unmatched', customerId: '' };
    await seed('servicesourcecontacts', sourceContact);
    const originalConversation = { ...source, _id: freshConversation, customerName: 'Captured display label',
      externalConversationId: 'new-return-chat', sourceMetadata: { externalContactId: sourceContact.externalContactId, providerInbox: { status: 'open' } } };
    await seed('serviceconversations', originalConversation);
    await seed('serviceconversations', { ...originalConversation, _id: siblingConversation, externalConversationId: 'unassigned-return-sibling' });
    await seed('servicemessages', { ...source, _id: freshMessage, conversationId: freshConversation,
      externalMessageId: 'return-request', authorType: 'customer', type: 'text', text: 'Please collect my bag.', sentAt: observedAt });
    let ticket;
    try {
      const restrictedProfile = await Staff.findOne({ userId: otherStaff }).lean();
      await assert.rejects(cloudCustomerContext({ store, actor: reviewer, profile: restrictedProfile, customerId: 'matter:0099' }), e => e.statusCode === 403);
      const resolved = await verifiedWorkspaceAccount({ actor, profile, conversationId: String(freshConversation) });
      assert.equal(resolved.user_id, '0099');
      assert.equal((await reader.detail({ actor, profile, conversationId: String(freshConversation) })).conversation.sourceAccountMatched, true);
      ticket = await create(freshMessage, { ownerId: otherStaff, title: 'Fictional bag return',
        classification: { kind: 'inquiry', topic: 'tag_bags', subtopic: 'bag_return_deposit' } });
      assert.equal(ticket.user_id, '0099');
      assert.equal((await reqs.workspaceTicket({ actor, requestId: String(ticket._id) })).user_id, '0099');
      const context = await cloudCustomerContext({ store, actor: reviewer, profile: restrictedProfile, customerId: 'matter:0099' });
      assert.deepEqual(context.conversations.map(c => c.id), [String(freshConversation)]);
      const directory = await cloudCustomerDirectory({ store, actor: reviewer, profile: restrictedProfile, q: '0099' });
      assert.equal(directory.records.length, 1);
      assert.equal(directory.records[0].user_id, '0099');
      assert.equal((await cloudCustomerDirectory({ store, actor: reviewer, profile: restrictedProfile, view: 'unmatched', q: 'Captured display label' })).total, 0);
      assert.deepEqual(await store.record('servicesourcecontacts', String(freshContact)), JSON.parse(JSON.stringify(sourceContact)));
      assert.deepEqual(await store.record('serviceconversations', String(freshConversation)), JSON.parse(JSON.stringify(originalConversation)));
      const currentManifest = await store.query("SELECT body FROM gallabox_private.inbox_record WHERE kind='servicecustomerdirectorystates'");
      let interleaved = false;
      const racingStore = { ...store, query: async sql => {
        const result = await store.query(sql);
        if (!interleaved && sql.includes('SELECT EXISTS(SELECT 1 FROM customer_scoped)')) {
          interleaved = true;
          await updateManifest({ ...currentManifest, activeGeneration: 'interleaved-generation' });
        }
        return result;
      } };
      try {
        await assert.rejects(cloudCustomerContext({ store: racingStore, actor: reviewer, profile: restrictedProfile, customerId: 'matter:0099' }), error => error.statusCode === 409);
        assert.equal(interleaved, true);
      } finally { await updateManifest(currentManifest); }
      await updateManifest({ ...currentManifest, status: 'partial' });
      await assert.rejects(verifiedWorkspaceAccount({ actor, profile, conversationId: String(freshConversation) }), error => error.statusCode === 503);
      for (const report of [{}, { ...currentManifest.report, uniqueCustomers: 3 },
        { ...currentManifest.report, nutritionDatabaseRead: { ...currentManifest.report.nutritionDatabaseRead, sourceCustomerTotal: 3 } }]) {
        await updateManifest({ ...currentManifest, report });
        await assert.rejects(verifiedWorkspaceAccount({ actor, profile, conversationId: String(freshConversation) }),
          error => error.statusCode === 503 && /directory is incomplete/.test(error.message));
        assert.equal((await verifiedWorkspaceAccount({ actor, profile, conversationId: String(cid) })).user_id, '0007',
          'the existing verified source-contact path does not depend on new automatic matching');
      }
      await updateManifest(currentManifest);
    } finally {
      if (ticket) await db.query("DELETE FROM gallabox_private.inbox_record WHERE kind='servicerequests' AND id=$1", [String(ticket._id)]);
      await db.query('DELETE FROM gallabox_private.inbox_record WHERE id=ANY($1::text[])', [[freshUser, freshContact, freshConversation, siblingConversation, freshMessage].map(String)]);
      await updateManifest(savedManifest);
    }
  });

  await t.test('customer history includes resolved tickets and bounded source conversations without widening staff access', async () => {
    const existing = await workspaceTickets({ actor, profile, filters: { user_id: '0007', view: 'all' } });
    for (let i = 0; i < 51; i++) await seed('servicerequests', {
      _id: new ObjectId(), conversationId: cid, user_id: '0007', ownerId: staffId,
      title: 'Synthetic history ' + i, status: i % 2 ? 'resolved' : 'open', receivedAt: new Date(2026, 10, 1, 0, i)
    });
    const first = await workspaceTickets({ actor, profile, filters: { user_id: '0007', view: 'all' } });
    assert.equal(first.tickets.length, 50);
    assert.equal(first.counts.all, existing.counts.all + 51);
    assert.equal(first.hasMore, true);
    assert.equal(first.nextOffset, 50);
    const last = await workspaceTickets({ actor, profile, filters: { user_id: '0007', view: 'all', offset: first.nextOffset } });
    assert.equal(last.hasMore, false);
    assert.equal(last.nextOffset, null);
    assert.equal(new Set([...first.tickets, ...last.tickets].map(r => r.id)).size, first.counts.all);
    assert.ok([...first.tickets, ...last.tickets].some(r => r.status === 'resolved'));
    assert.ok((await workspaceTickets({ actor, profile, filters: { user_id: '0007', view: 'open' } })).tickets.every(r => r.status !== 'resolved'));

    let newest;
    for (let i = 0; i < 26; i++) {
      newest = new ObjectId();
      await seed('serviceconversations', { _id: newest, ...source, customerId: 'matter:0007', externalConversationId: 'history-' + i, customerName: 'Synthetic history', lastMessageAt: new Date(Date.UTC(2027, 0, 1, 0, Math.floor(i / 2))), sourceMetadata: { externalContactId: 'history-contact-' + i, providerInbox: { status: 'resolved' }, identityMatch: { kind: 'current_contact' } } });
    }
    await seed('serviceconversations', { _id: new ObjectId(), ...source, customerId: 'matter:7', externalConversationId: 'different-account', lastMessageAt: new Date(Date.UTC(2028, 0, 1)) });
    const context = await cloudCustomerContext({ store, actor, profile, customerId: 'matter:0007' });
    assert.equal(context.conversations.length, 25);
    assert.equal(context.conversationsHasMore, true);
    assert.equal(context.conversationsNextOffset, 25);
    assert.equal(context.conversationOffset, 0);
    assert.equal(context.conversationCount, 27);
    assert.equal(context.conversations[0].id, String(newest));
    assert.equal(context.conversations[0].providerStatus, 'resolved');
    assert.equal(context.conversations[0].identityState, 'current_contact_recorded');
    assert.equal(context.conversations[0].navigationOverride, false);
    assert.equal(context.conversations.some(c => c.externalConversationId === 'different-account'), false);
    const olderContext = await cloudCustomerContext({ store, actor, profile, customerId: 'matter:0007', conversationOffset: context.conversationsNextOffset });
    assert.equal(olderContext.conversationsHasMore, false);
    assert.equal(olderContext.conversationsNextOffset, null);
    assert.equal(olderContext.conversationOffset, 25);
    assert.equal(olderContext.conversations.length, 2);
    const allConversations = [...context.conversations, ...olderContext.conversations];
    assert.equal(new Set(allConversations.map(c => c.id)).size, context.conversationCount);
    assert.equal(allConversations.some(c => c.externalConversationId === 'different-account'), false);
    assert.ok(olderContext.conversations.some(c => c.providerStatus === 'resolved'), 'closed conversation history stays available after page one');
    for (const conversationOffset of [-1, 1.5, 'invalid', ['25'], 1000001]) {
      await assert.rejects(cloudCustomerContext({ store, actor, profile, customerId: 'matter:0007', conversationOffset }), e => e.statusCode === 400);
    }
    const restrictedProfile = await Staff.findOne({ userId: otherStaff }).lean();
    await assert.rejects(cloudCustomerContext({ store, actor: reviewer, profile: restrictedProfile, customerId: 'matter:0007' }), e => e.statusCode === 403);
    await assert.rejects(cloudCustomerContext({ store, actor: reviewer, profile: restrictedProfile, customerId: 'matter:0007', conversationOffset: 25 }), e => e.statusCode === 403);
    assert.equal((await workspaceTickets({ actor: reviewer, profile: restrictedProfile, filters: { user_id: '0007', view: 'all' } })).tickets.length, 0);
  });
});
