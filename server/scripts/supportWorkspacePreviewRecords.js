// Only the existing-login preview and isolated tests import this fixture.
import mongoose from 'mongoose';
import { encodeCloudRecord } from '../services/customerServiceCloudStore.js';

export async function seedSupportWorkspacePreview(connection) {
  const scope = 'fixture:staff-workspace';
  const existing = await connection.query(
    "SELECT id FROM gallabox_private.inbox_record WHERE kind='serviceconversations' AND body->>'scope'=$1",
    [scope]
  );
  if (existing.rows.length) return;
  const database = await connection.query('SELECT current_database() AS name');
  if (!/^gallabox_app_review_[a-f0-9]{32}$/.test(database.rows[0].name))
    throw Error('Expected a fictional existing-login preview copy.');
  const save = async (kind, body) => {
    const row = encodeCloudRecord(kind, {
      _id: new mongoose.Types.ObjectId(),
      ...body
    });
    await connection.query(
      'INSERT INTO gallabox_private.inbox_record(kind,id,body,payload,sha256,revision) VALUES($1,$2,$3,$4,$5,1)',
      [kind, row.id, row.body, row.payload, row.sha256]
    );
  };
  const directory = await connection.query(
    "SELECT body FROM gallabox_private.inbox_record WHERE kind='servicecustomerdirectorystates' AND body->>'key'='matter_customer_directory'"
  );
  const manifest = directory.rows[0]?.body;
  if (manifest && (!manifest.activeGeneration || manifest.status !== 'ready'))
    throw Error('Preview directory is not ready.');
  const generation = manifest?.activeGeneration || 'fictional-staff-workspace';
  const customerId = 'matter:fixture-0007',
    cid = new mongoose.Types.ObjectId(),
    now = new Date();
  if (!manifest)
    await save('servicecustomerdirectorystates', {
      key: 'matter_customer_directory',
      activeGeneration: generation,
      status: 'ready'
    });
  await save('servicecustomers', {
    customerId,
    matterCustomerId: 'fixture-0007',
    name: 'Fictional workspace account',
    active: true,
    generation,
    sourceStates: { nutritionDatabase: { state: 'available' } },
    subscriptions: [{ id: 'fictional-sub-A' }, { id: 'fictional-sub-B' }]
  });
  const contact = {
    source: 'gallabox',
    scope,
    externalContactId: 'fictional-contact'
  };
  await save('servicesourcecontacts', {
    ...contact,
    customerId,
    matchState: 'matched'
  });
  await save('serviceconversations', {
    _id: cid,
    source: 'gallabox',
    scope,
    customerId,
    customerName: 'Fictional workspace account',
    lastMessageAt: now,
    externalConversationId: 'fictional-workspace-thread',
    sourceMetadata: {
      externalContactId: contact.externalContactId,
      synthetic: true,
      identityMatch: { kind: 'current_contact', method: 'exact_email' },
      providerInbox: { status: 'open' }
    }
  });
  for (const [i, text] of [
    'Please check my delivery.',
    'I have a separate menu question.'
  ].entries())
    await save('servicemessages', {
      source: 'gallabox',
      scope,
      conversationId: cid,
      externalMessageId: 'workspace-' + i,
      authorType: 'customer',
      sentAt: now,
      type: 'text',
      text
    });
}
