import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { EJSON, ObjectId } from 'bson';
import { createHostedCapture } from './customerServiceHostedCapture.js';
import { encodeCloudRecord } from './customerServiceCloudStore.js';
import { verifiedSourceAccount } from './customerServiceAccountIdentity.js';

const at = '2026-12-04T07:00:00.000Z';
const scope = 'fixture-account:fixture-channel';
const phone = '971501112299';
const externalContactId = 'fixture-contact';
const env = {
  CUSTOMER_SERVICE_GALLABOX_ACCOUNT_ID: 'fixture-account',
  CUSTOMER_SERVICE_GALLABOX_CHANNEL_ID: 'fixture-channel',
  CUSTOMER_SERVICE_GALLABOX_API_KEY: 'fictional',
  CUSTOMER_SERVICE_GALLABOX_API_SECRET: 'fictional'
};
const sourceConversation = {
  id: 'fixture-conversation', accountId: 'fixture-account', channelId: 'fixture-channel',
  contactId: externalContactId, contact: { name: 'Fictional provider label' },
  status: 'OPEN', updatedAt: at
};
const sourceMessage = {
  id: 'fixture-message', accountId: 'fixture-account', channelId: 'fixture-channel',
  contactId: externalContactId, conversationId: sourceConversation.id, sender: externalContactId,
  whatsapp: { time: at, type: 'text', text: { body: 'Fictional bag collection request' }, from: phone }
};
const customer = {
  _id: new ObjectId('000000000000000000000001'), customerId: 'matter:0007', matterCustomerId: '0007',
  active: true, generation: 'fixture-generation', phone, email: 'person@fixture.invalid',
  sourceStates: { nutritionDatabase: { state: 'available' } }
};
const manifest = {
  _id: new ObjectId('000000000000000000000002'), key: 'matter_customer_directory',
  activeGeneration: 'fixture-generation', status: 'ready', lastSuccessfulAt: at, sourceObservedAt: at,
  report: { uniqueCustomers: 1, nutritionDatabaseRead: { sourceCustomerTotal: 1,
    fullCustomerDirectory: true, reconciled: true, sourcePagesExhausted: true } }
};

test('hosted capture retains native contact observations without manufacturing account links', async t => {
  const pg = new PGlite();
  await pg.waitReady;
  t.after(() => pg.close());
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  for (const path of [
    '../migrations/20261107_gallabox_inbox.sql',
    '../../supabase/migrations/20261107204719_gallabox_hosted_capture.sql',
    '../../supabase/migrations/20261107205504_gallabox_worker_ownership.sql',
    '../../supabase/migrations/20261107221358_gallabox_cloud_workflow.sql',
    '../../supabase/migrations/20261107231821_gallabox_staff_login_links.sql'
  ]) await pg.exec((await readFile(new URL(path, import.meta.url), 'utf8')).replace(/^CREATE EXTENSION.*\n/gm, ''));
  const db = {
    query: async (sql, args) => (await pg.query(sql, args)).rows,
    transaction: fn => pg.transaction(tx => fn(async (sql, args) => (await tx.query(sql, args)).rows))
  };
  const store = {
    record: async (kind, id) => {
      const row = (await db.query('SELECT payload FROM gallabox_private.inbox_record WHERE kind=$1 AND id=$2', [kind, id]))[0];
      return row ? EJSON.parse(row.payload) : null;
    },
    query: async sql => {
      const result = (await pg.exec(sql)).at(-1);
      return result?.rows.length ? Object.values(result.rows[0])[0] : null;
    }
  };
  const put = (kind, body) => db.transaction(async tx => {
    await tx("SELECT set_config('gallabox.capture_writer','hosted',true),set_config('gallabox.workflow_writer','cloud',true)");
    const encoded = encodeCloudRecord(kind, body);
    await tx(`INSERT INTO gallabox_private.inbox_record(kind,id,body,payload,sha256,revision)
      VALUES($1,$2,$3::jsonb,$4,$5,0) ON CONFLICT(kind,id) DO UPDATE
      SET body=excluded.body,payload=excluded.payload,sha256=excluded.sha256`,
    [kind, encoded.id, JSON.stringify(encoded.body), encoded.payload, encoded.sha256]);
  });
  const records = async kind => (await db.query('SELECT payload FROM gallabox_private.inbox_record WHERE kind=$1 ORDER BY id', [kind])).map(r => EJSON.parse(r.payload));
  const sourceSnapshot = () => db.query("SELECT kind,id,payload,sha256 FROM gallabox_private.inbox_record WHERE kind IN ('serviceconversations','servicemessages','serviceissues','servicereviews','servicecommands') ORDER BY kind,id");
  let conversations, messages, currentContact, contactFailure, pageFailure, contactReads, messageReads;
  const reset = async () => {
    await pg.exec(`TRUNCATE gallabox_private.inbox_record,gallabox_private.inbox_record_history,
      gallabox_private.inbox_commit,gallabox_private.inbox_head,gallabox_private.worker_control,
      gallabox_private.worker_scope,gallabox_private.worker_job,gallabox_private.worker_run,
      gallabox_private.provider_message,gallabox_private.staff_directory,gallabox_private.staff_login CASCADE;
      INSERT INTO gallabox_private.inbox_head(singleton,origin) VALUES(true,'fictional-contact-observation');
      INSERT INTO gallabox_private.worker_control(singleton,enabled,writer_mode,workflow_mode,token_hash)
      VALUES(true,true,'cloud','cloud','fictional');
      INSERT INTO gallabox_private.worker_scope(scope,channel_id,next_discovery_at)
      VALUES('fixture-account:fixture-channel','fixture-channel','1970-01-01');`);
    await put('servicecustomers', customer);
    await put('servicecustomerdirectorystates', manifest);
    conversations = [structuredClone(sourceConversation)];
    messages = [structuredClone(sourceMessage)];
    currentContact = { id: externalContactId, accountId: 'fixture-account', name: 'Current native contact',
      phone: [phone], email: [' Person@Fixture.Invalid '] };
    contactFailure = false;
    pageFailure = false;
    contactReads = 0;
    messageReads = 0;
  };
  const fetchImpl = async (input, options) => {
    assert.equal(options.method, 'GET');
    const url = new URL(input);
    if (url.pathname.endsWith('/conversations')) return Response.json(conversations);
    if (url.pathname.endsWith('/users')) return Response.json([]);
    if (url.pathname.endsWith('/contacts/' + externalContactId)) {
      contactReads++;
      if (contactFailure) throw new Error('Fictional contact endpoint outage');
      return Response.json(currentContact);
    }
    if (!url.pathname.endsWith('/messages')) throw new Error('Unexpected fictional provider resource');
    messageReads++;
    if (pageFailure) throw new Error('Fictional provider outage');
    return Response.json(Number(url.searchParams.get('page')) === 1 ? messages : []);
  };
  const worker = createHostedCapture({ db, envs: [env], fetchImpl, clock: () => new Date(at) });
  const run = () => worker.run();
  const retryPage = () => pg.exec("UPDATE gallabox_private.worker_scope SET next_discovery_at='2099-01-01'; UPDATE gallabox_private.worker_job SET page=1,pending=true,page_hashes='[]',retry_at='1970-01-01',error=NULL;");
  const identity = async () => verifiedSourceAccount({ store, conversation: (await records('serviceconversations'))[0] });

  await t.test('the current contact GET supplies identity independently of discovery fields or message history', async () => {
    await reset();
    conversations[0].contact = { name: 'Old fictional label', formattedPhone: '+971 (50) 111-2288', email: 'old@fixture.invalid' };
    messages = [];
    const result = await run();
    assert.equal(result.error, null);
    const contacts = await records('servicesourcecontacts');
    assert.equal(contacts.length, 1);
    assert.equal(contacts[0].scope, scope);
    assert.equal(contacts[0].externalContactId, externalContactId);
    assert.equal(contacts[0].phone, phone);
    assert.equal(contacts[0].email, 'person@fixture.invalid');
    assert.equal(contacts[0].name, 'Current native contact');
    assert.equal(contacts[0].origin, 'gallabox_api');
    assert.equal(+contacts[0].observedAt, Date.parse(at));
    assert.equal(contacts[0].matchState, 'pending');
    assert.equal(contacts[0].customerId, '');
    const conversation = (await records('serviceconversations'))[0];
    assert.equal(conversation.customerId, null);
    assert.equal(conversation.sourceMetadata.identityMatch, undefined);
    assert.equal((await identity()).customerId, 'matter:0007');
    assert.equal(contactReads, 1, 'live and history jobs share one exact scoped contact GET per run');
  });

  await t.test('an ordinary duplicate-message page restores a missing contact and preserves saved source work', async () => {
    await reset();
    const first = await run();
    assert.equal(first.inserted, 1);
    await pg.exec("DELETE FROM gallabox_private.inbox_record WHERE kind='servicesourcecontacts';");
    assert.equal(await identity(), null);
    const before = await sourceSnapshot();
    await retryPage();
    const recovered = await run();
    assert.equal(recovered.error, null);
    assert.equal(recovered.inserted, 0);
    assert.ok(recovered.duplicates > 0);
    const contacts = await records('servicesourcecontacts');
    assert.equal(contacts.length, 1);
    assert.equal(contacts[0].phone, phone);
    assert.equal(contacts[0].customerId, '');
    assert.equal((await identity()).customerId, 'matter:0007');
    assert.deepEqual(await sourceSnapshot(), before);
    await retryPage();
    await run();
    assert.deepEqual(await records('servicesourcecontacts'), contacts);
    assert.deepEqual(await sourceSnapshot(), before);
  });

  await t.test('new provider observations retain review proofs, saved account IDs and explicit unlink decisions', async () => {
    await reset();
    await run();
    const original = (await records('servicesourcecontacts'))[0];
    const reviewed = { ...original, phone: '971501112288', customerId: 'matter:0007',
      matchState: 'matched', matchedBy: 'exact_phone', candidateCustomerIds: ['matter:0007'],
      reviewedPhoneProof: { state: 'reviewed', evidence: 'fictional-preserved-proof' },
      reviewedNativeSenderProof: { state: 'reviewed', evidence: 'fictional-preserved-scope' } };
    await put('servicesourcecontacts', reviewed);
    const command = { _id: new ObjectId('000000000000000000000003'), kind: 'contact.link',
      result: { contactId: String(reviewed._id), version: 1, operation: 'unlink', customerId: null,
        reason: 'Fictional reviewed decision' } };
    await put('servicecommands', command);
    const before = await sourceSnapshot();
    await retryPage();
    assert.equal((await run()).error, null);
    const saved = (await records('servicesourcecontacts'))[0];
    assert.equal(String(saved._id), String(reviewed._id));
    assert.equal(saved.customerId, reviewed.customerId);
    assert.equal(saved.phone, phone);
    assert.equal(saved.matchState, 'pending');
    assert.equal(saved.matchedBy, '');
    assert.deepEqual(saved.candidateCustomerIds, reviewed.candidateCustomerIds);
    assert.deepEqual(saved.reviewedPhoneProof, reviewed.reviewedPhoneProof);
    assert.deepEqual(saved.reviewedNativeSenderProof, reviewed.reviewedNativeSenderProof);
    assert.deepEqual(await sourceSnapshot(), before);
    assert.equal(await identity(), null);
    const { reviewedPhoneProof, reviewedNativeSenderProof, ...withoutProofs } = saved;
    await put('servicesourcecontacts', withoutProofs);
    assert.equal(await identity(), null, 'the saved unlink decision independently prevents automatic linking');
    await pg.exec("DELETE FROM gallabox_private.inbox_record WHERE kind='servicecommands';");
    assert.equal((await identity()).customerId, 'matter:0007');
  });

  await t.test('a historical sender phone never overwrites the current verified contact phone', async () => {
    await reset();
    const oldPhone = '971501112288';
    messages[0].whatsapp.from = oldPhone;
    await put('servicecustomers', { ...customer, _id: new ObjectId('000000000000000000000004'),
      customerId: 'matter:0008', matterCustomerId: '0008', phone: oldPhone, email: 'old-owner@fixture.invalid' });
    await put('servicecustomerdirectorystates', { ...manifest, report: { ...manifest.report, uniqueCustomers: 2,
      nutritionDatabaseRead: { ...manifest.report.nutritionDatabaseRead, sourceCustomerTotal: 2 } } });
    assert.equal((await run()).error, null);
    assert.equal((await records('servicesourcecontacts'))[0].phone, phone);
    assert.equal((await identity()).customerId, 'matter:0007');
    assert.equal((await db.query('SELECT payload FROM gallabox_private.provider_message'))[0].payload.whatsapp.from, oldPhone);
    assert.equal(contactReads, 1);
  });

  await t.test('partial discovery cannot promote historical fields when the current contact GET fails', async () => {
    for (const retained of [{ phone, email: '' }, { phone: '', email: customer.email }]) {
      await reset();
      const prior = { _id: new ObjectId('000000000000000000000007'), scope, externalContactId,
        origin: 'gallabox_conversation_export', observedAt: new Date('2026-11-01T00:00:00.000Z'),
        ...retained, customerId: '', matchState: 'unmatched' };
      await put('servicesourcecontacts', prior);
      conversations[0].contact = retained.phone
        ? { email: 'current@fixture.invalid' }
        : { formattedPhone: '+971501112288' };
      contactFailure = true;
      assert.ok((await run()).error);
      assert.deepEqual(await records('servicesourcecontacts'), [prior]);
      assert.equal(await identity(), null);
      assert.equal(contactReads, 1, 'a rejected contact lookup is also shared within the run');
      assert.equal(messageReads, 0);
      assert.ok((await db.query('SELECT page,pending FROM gallabox_private.worker_job')).every(j => j.page === 1 && j.pending));
    }
  });

  await t.test('a full current observation clears removed identifiers and preserves multiplicity as a veto', async () => {
    for (const phones of [[], [phone, '971501112288']]) {
      await reset();
      await put('servicesourcecontacts', { _id: new ObjectId('000000000000000000000007'), scope,
        externalContactId, origin: 'gallabox_conversation_export', observedAt: new Date('2026-11-01T00:00:00.000Z'),
        phone, email: customer.email, customerId: '', matchState: 'unmatched' });
      currentContact.phone = phones;
      currentContact.email = [];
      assert.equal((await run()).error, null);
      const saved = (await records('servicesourcecontacts'))[0];
      assert.equal(saved.phone, '');
      assert.equal(saved.email, '');
      assert.equal(saved.multiplePhones, phones.length > 1);
      assert.equal(saved.origin, 'gallabox_api');
      assert.equal(await identity(), null);
      assert.equal((await records('servicemessages')).length, 1, 'message capture remains available without account identity');
    }
  });

  await t.test('the captured contact cannot link across a complete roster collision', async () => {
    await reset();
    await put('servicecustomers', { ...customer, _id: new ObjectId('000000000000000000000004'),
      customerId: 'matter:0008', matterCustomerId: '0008', email: 'second@fixture.invalid' });
    await put('servicecustomerdirectorystates', { ...manifest, report: { ...manifest.report, uniqueCustomers: 2,
      nutritionDatabaseRead: { ...manifest.report.nutritionDatabaseRead, sourceCustomerTotal: 2 } } });
    assert.equal((await run()).error, null);
    assert.equal((await records('servicesourcecontacts'))[0].phone, phone);
    assert.equal(await identity(), null);
    assert.equal((await records('serviceconversations'))[0].customerId, null);
  });

  await t.test('ambiguous saved contacts and provider failures never select or replace a contact', async () => {
    await reset();
    const base = { scope, externalContactId, origin: 'gallabox_api', observedAt: new Date(at), phone,
      customerId: '', matchState: 'unmatched' };
    for (const id of ['000000000000000000000005', '000000000000000000000006']) {
      await put('servicesourcecontacts', { ...base, _id: new ObjectId(id) });
    }
    const before = await records('servicesourcecontacts');
    assert.ok((await run()).error);
    assert.deepEqual(await records('servicesourcecontacts'), before);
    assert.deepEqual(await records('servicemessages'), []);
    await reset();
    await run();
    const contacts = await records('servicesourcecontacts');
    const sources = await sourceSnapshot();
    await retryPage();
    pageFailure = true;
    assert.ok((await run()).error);
    assert.deepEqual(await records('servicesourcecontacts'), contacts);
    assert.deepEqual(await sourceSnapshot(), sources);
    await retryPage();
    pageFailure = false;
    currentContact.accountId = 'different-account';
    assert.ok((await run()).error);
    assert.deepEqual(await records('servicesourcecontacts'), contacts);
    assert.deepEqual(await sourceSnapshot(), sources);
    assert.ok((await db.query('SELECT page,pending FROM gallabox_private.worker_job')).every(j => j.page === 1 && j.pending));
    await retryPage();
    currentContact.accountId = 'fixture-account';
    await pg.exec("UPDATE gallabox_private.worker_job SET conversation=jsonb_set(conversation,'{contactId}','\"different-contact\"');");
    const readsBefore = contactReads;
    assert.ok((await run()).error);
    assert.equal(contactReads, readsBefore, 'a mismatched job contact is rejected before any provider lookup');
    assert.deepEqual(await records('servicesourcecontacts'), contacts);
    assert.deepEqual(await sourceSnapshot(), sources);
  });
});
