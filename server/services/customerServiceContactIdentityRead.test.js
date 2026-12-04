import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { canonicalContactIdentityCtes } from './customerServiceContactIdentityRead.js';
import { verifiedSourceAccount } from './customerServiceAccountIdentity.js';
import { verifiedTicketUserId } from './customerServiceCloudDirectory.js';
import { createCloudInboxReader } from './customerServiceCloudInbox.js';

const at = '2026-12-04T07:00:00.000Z';
const cid = '000000000000000000000011';
const contactId = '000000000000000000000012';
const uid = '000000000000000000000099';
const customerId = 'matter:0099';
const source = { source: 'gallabox', scope: 'fixture:channel' };
const conversation = { _id: cid, ...source, externalConversationId: 'native-chat', customerName: 'Untrusted display name',
  lastMessageAt: at, sourceMetadata: { externalContactId: 'native-contact', providerInbox: { status: 'open' } } };
const contact = { _id: contactId, scope: source.scope, externalContactId: 'native-contact', origin: 'gallabox_api',
  observedAt: at, phone: '+971 (50) 111-2299', email: 'person@fixture.invalid', matchState: 'unmatched' };
const customer = { _id: uid, customerId, matterCustomerId: '0099', active: true, generation: 'current',
  name: 'Verified source name', email: 'person@fixture.invalid', phone: '0501112299', accountStatus: 'expired',
  subscriptions: [], sourceStates: { nutritionDatabase: { state: 'available' } } };
const manifest = { _id: '000000000000000000000010', key: 'matter_customer_directory', activeGeneration: 'current',
  status: 'ready', sourceObservedAt: at, lastSuccessfulAt: at,
  report: { uniqueCustomers: 1, nutritionDatabaseRead: { sourceCustomerTotal: 1, fullCustomerDirectory: true,
    reconciled: true, sourcePagesExhausted: true } } };

test('canonical contact recovery uses complete published account evidence without writing source records', async t => {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec('CREATE SCHEMA gallabox_private; CREATE TABLE gallabox_private.inbox_record(kind text,id text,body jsonb,PRIMARY KEY(kind,id));');
  const put = (kind, body) => db.query('INSERT INTO gallabox_private.inbox_record VALUES($1,$2,$3) ON CONFLICT(kind,id) DO UPDATE SET body=excluded.body', [kind, String(body._id), body]);
  const query = async sql => {
    const result = (await db.exec(sql)).at(-1);
    return result?.rows?.length ? Object.values(result.rows[0])[0] : null;
  };
  const store = { query, record: async (kind, id) => (await db.query('SELECT body FROM gallabox_private.inbox_record WHERE kind=$1 AND id=$2', [kind, id])).rows[0]?.body || null };
  const reset = async () => {
    await db.exec('TRUNCATE gallabox_private.inbox_record');
    for (const [kind, body] of [['servicecustomerdirectorystates', manifest], ['servicecustomers', customer],
      ['servicesourcecontacts', contact], ['serviceconversations', conversation]]) await put(kind, body);
  };
  const identity = () => verifiedSourceAccount({ store, conversation });
  const matches = async () => (await db.query(`WITH ${canonicalContactIdentityCtes()} SELECT * FROM canonical_contact_matches`)).rows;
  const actor = { _id: '000000000000000000000001', isActive: true, role: 'viewer' };
  const profile = { userId: actor._id, enabled: true, mode: 'supervisor' };
  const reader = createCloudInboxReader(store);

  await t.test('a saved unmatched contact recovers the exact zero-prefixed user_id and leaves the source unchanged', async () => {
    await reset();
    const before = (await db.query('SELECT kind,id,body FROM gallabox_private.inbox_record ORDER BY kind,id')).rows;
    const result = await identity();
    assert.equal(result.customerId, customerId);
    assert.equal(result.identityBasis, 'published_directory_contact');
    assert.equal(result.directoryGeneration, 'current');
    assert.equal(result.directoryObservedAt, at);
    assert.equal(result.contactObservedAt, at);
    assert.equal(await verifiedTicketUserId({ store, conversation }), '0099');
    assert.deepEqual((await db.query('SELECT kind,id,body FROM gallabox_private.inbox_record ORDER BY kind,id')).rows, before);
  });

  await t.test('a wide publication report does not multiply roster row width or alter verified account evidence', async () => {
    await reset();
    const widths = () => query(`WITH ${canonicalContactIdentityCtes()} SELECT jsonb_build_object(
      'roster',(SELECT max(pg_column_size(r)) FROM account_roster r),
      'matching',(SELECT max(pg_column_size(r)) FROM account_matching_roster r))`);
    const narrowWidths = await widths();
    const expected = await matches();
    const subscriptionCustomerLinks = Array.from({ length: 3000 }, (_, index) => ({
      subscriptionId: String(index + 1).padStart(6, '0'), matterCustomerId: '0099'
    }));
    await put('servicecustomerdirectorystates', { ...manifest, report: { ...manifest.report,
      nutritionDatabaseRead: { ...manifest.report.nutritionDatabaseRead, subscriptionCustomerLinks } } });
    assert.ok(await query("SELECT octet_length(body::text)>150000 FROM gallabox_private.inbox_record WHERE kind='servicecustomerdirectorystates'"));
    const before = (await db.query('SELECT kind,id,body FROM gallabox_private.inbox_record ORDER BY kind,id')).rows;
    assert.deepEqual(await widths(), narrowWidths, 'global publication evidence must not be copied into each customer row');
    assert.deepEqual(await matches(), expected);
    assert.equal(await verifiedTicketUserId({ store, conversation }), '0099');
    assert.deepEqual((await db.query('SELECT kind,id,body FROM gallabox_private.inbox_record ORDER BY kind,id')).rows, before);
  });

  await t.test('recovery happens before inbox counts, unlinked filtering and pagination', async () => {
    await reset();
    await put('serviceconversations', { ...conversation, _id: '000000000000000000000022',
      externalConversationId: 'missing-contact', lastMessageAt: '2026-12-04T06:00:00.000Z', sourceMetadata: { externalContactId: 'missing', providerInbox: { status: 'open' } } });
    const all = await reader.list({ actor, profile, filters: { limit: 1 } });
    assert.equal(all.matchedCount, 2);
    assert.equal(all.conversations[0].customerId, customerId);
    assert.equal(all.hasMore, true);
    const unlinked = await reader.list({ actor, profile, filters: { identity: 'unlinked', limit: 1 } });
    assert.equal(unlinked.matchedCount, 1);
    assert.equal(unlinked.conversations[0].externalConversationId, 'missing-contact');
    assert.equal(unlinked.hasMore, false);
  });

  await t.test('subscription status does not remove the verified account from support', async () => {
    for (const accountStatus of ['active', 'paused', 'expired', 'cancelled', 'not_deleted_or_anonymized']) {
      await reset();
      await put('servicecustomers', { ...customer, accountStatus, subscriptions: [] });
      assert.equal(await verifiedTicketUserId({ store, conversation }), '0099', accountStatus);
    }
  });

  await t.test('current telephone and WhatsApp numbers can match, historical aliases cannot authorize a new link', async () => {
    await reset();
    await put('servicesourcecontacts', { ...contact, email: '' });
    for (const field of ['telephone', 'whatsappNumber']) {
      await put('servicecustomers', { ...customer, phone: '', email: '', [field]: '00971501112299' });
      assert.equal((await identity()).customerId, customerId);
    }
    await put('servicecustomers', { ...customer, phone: '', email: '', profileObservations: [{ phone: customer.phone, email: customer.email }] });
    assert.equal(await identity(), null);
    await put('servicecustomers', { ...customer, phone: '', email: '', deliveryProfiles: [{ phone: customer.phone }] });
    assert.equal(await identity(), null);
  });

  await t.test('another account or historical alias with the same identifier blocks a new match', async () => {
    for (const extra of [{ phone: customer.phone }, { profileObservations: [{ phone: customer.phone }] }, { deliveryProfiles: [{ email: customer.email }] }]) {
      await reset();
      await put('servicecustomers', { ...customer, _id: '000000000000000000000098', customerId: 'matter:0098', matterCustomerId: '0098', phone: '', email: '', ...extra });
      await put('servicecustomerdirectorystates', { ...manifest, report: { ...manifest.report, uniqueCustomers: 2,
        nutritionDatabaseRead: { ...manifest.report.nutritionDatabaseRead, sourceCustomerTotal: 2 } } });
      assert.equal(await identity(), null);
    }
  });

  await t.test('repeated current and historical identifiers for one account retain its exact identity', async () => {
    await reset();
    await put('servicecustomers', { ...customer, telephone: customer.phone, whatsappNumber: contact.phone,
      profileObservations: Array.from({ length: 50 }, () => ({ phone: customer.phone, email: customer.email })),
      deliveryProfiles: Array.from({ length: 50 }, () => ({ phone: contact.phone, email: customer.email })) });
    const result = await identity();
    assert.equal(result.customerId, customerId);
    assert.equal(result.matchedBy, 'email_and_phone');
    assert.equal(await verifiedTicketUserId({ store, conversation }), '0099');
  });

  await t.test('shared current or historical identifiers still veto a match when the other owner is ineligible', async () => {
    for (const field of ['phone', 'email']) {
      for (const extra of [{ [field]: customer[field] }, { profileObservations: [{ [field]: customer[field] }] },
        { deliveryProfiles: [{ [field]: customer[field] }] }]) {
        await reset();
        await put('servicecustomers', { ...customer, _id: '000000000000000000000098',
          customerId: 'matter:0098', matterCustomerId: '0098', phone: '', email: '',
          eligibleForAutomaticMatching: false, ...extra });
        await put('servicecustomerdirectorystates', { ...manifest, report: { ...manifest.report, uniqueCustomers: 2,
          nutritionDatabaseRead: { ...manifest.report.nutritionDatabaseRead, sourceCustomerTotal: 1 } } });
        assert.equal(await identity(), null, field + ': ' + JSON.stringify(extra));
      }
    }
  });

  await t.test('an identifier without a canonical owner cannot establish identity or replace a verified owner', async () => {
    await reset();
    await put('servicecustomers', { ...customer, email: '' });
    await put('servicecustomers', { ...customer, _id: '000000000000000000000098',
      customerId: null, matterCustomerId: null, phone: '' });
    await put('servicecustomerdirectorystates', { ...manifest, report: { ...manifest.report, uniqueCustomers: 2,
      nutritionDatabaseRead: { ...manifest.report.nutritionDatabaseRead, sourceCustomerTotal: 1 } } });
    const result = await identity();
    assert.equal(result.customerId, customerId, 'the current phone retains its sole canonical owner');
    assert.equal(result.matchedBy, 'email_and_phone', 'an observed zero-owner identifier retains its evidence without authorizing an account');
    await put('servicesourcecontacts', { ...contact, phone: '' });
    assert.equal(await identity(), null, 'an email with no canonical owner cannot supply an account');
  });

  await t.test('disagreeing phone and email cannot select either account', async () => {
    await reset();
    await put('servicecustomers', { ...customer, email: '' });
    await put('servicecustomers', { ...customer, _id: '000000000000000000000098', customerId: 'matter:0098', matterCustomerId: '0098', phone: '' });
    await put('servicecustomerdirectorystates', { ...manifest, report: { ...manifest.report, uniqueCustomers: 2,
      nutritionDatabaseRead: { ...manifest.report.nutritionDatabaseRead, sourceCustomerTotal: 2 } } });
    assert.equal(await identity(), null);
  });

  await t.test('provider provenance, observation time, ambiguity, conflicts and scoped reviews remain required', async () => {
    for (const patch of [
      { origin: 'gallabox_conversation_export' }, { origin: null }, { observedAt: null }, { observedAt: 'invalid' },
      { matchState: 'conflict' }, { matchState: 'ambiguous' }, { matchState: 'reviewed_scoped' },
      { multiplePhones: true }, { multipleEmails: true }, { reviewedPhoneProof: { state: 'reviewed' } },
      { reviewedNativeSenderProof: { state: 'reviewed' } }, { customerId: 'matter:different' }, { scope: '' }
    ]) {
      await reset(); await put('servicesourcecontacts', { ...contact, ...patch });
      assert.equal(await identity(), null, JSON.stringify(patch));
    }
  });

  await t.test('missing or duplicate contacts, repeated canonical rows and names alone do not establish identity', async () => {
    await reset();
    await db.query('DELETE FROM gallabox_private.inbox_record WHERE kind=$1', ['servicesourcecontacts']);
    assert.equal(await identity(), null);
    await reset();
    await put('servicesourcecontacts', { ...contact, _id: '000000000000000000000032' });
    assert.equal(await identity(), null);
    await reset();
    await put('servicecustomers', { ...customer, _id: '000000000000000000000033' });
    await put('servicecustomerdirectorystates', { ...manifest, report: { ...manifest.report, uniqueCustomers: 2,
      nutritionDatabaseRead: { ...manifest.report.nutritionDatabaseRead, sourceCustomerTotal: 2 } } });
    assert.equal(await identity(), null);
    await put('servicecustomers', { ...customer, _id: '000000000000000000000033',
      sourceStates: { nutritionDatabase: { state: 'unavailable' } } });
    await put('servicecustomerdirectorystates', { ...manifest, report: { ...manifest.report, uniqueCustomers: 2,
      nutritionDatabaseRead: { ...manifest.report.nutritionDatabaseRead, sourceCustomerTotal: 1 } } });
    assert.equal(await identity(), null);
    await reset();
    await put('servicesourcecontacts', { ...contact, phone: '', email: '', name: customer.name });
    assert.equal(await identity(), null);
  });

  await t.test('numeric, noncanonical, excluded or unavailable upstream identity never becomes a user_id', async () => {
    for (const patch of [{ matterCustomerId: 99 }, { customerId: 'matter:99' }, { eligibleForAutomaticMatching: false },
      { sourceStates: { nutritionDatabase: { state: 'retained' } } },
      { sourceStates: { nutritionDatabase: { state: 'available', eligibleForAutomaticMatching: false } } },
      { active: false }, { generation: 'previous' }]) {
      await reset(); await put('servicecustomers', { ...customer, ...patch });
      assert.equal(await identity(), null, JSON.stringify(patch));
    }
  });

  await t.test('a stale, incomplete, count-mismatched or duplicate roster manifest cannot manufacture uniqueness', async () => {
    for (const patch of [{ status: 'partial' }, { activeGeneration: 'previous' }, { lastSuccessfulAt: null },
      { report: {} }, { report: { ...manifest.report, uniqueCustomers: 2 } },
      { report: { ...manifest.report, nutritionDatabaseRead: { ...manifest.report.nutritionDatabaseRead, sourceCustomerTotal: 2 } } },
      { report: { ...manifest.report, nutritionDatabaseRead: { ...manifest.report.nutritionDatabaseRead, fullCustomerDirectory: false } } }]) {
      await reset(); await put('servicecustomerdirectorystates', { ...manifest, ...patch });
      assert.equal(await identity(), null, JSON.stringify(patch));
    }
    await reset(); await put('servicecustomerdirectorystates', { ...manifest, _id: '000000000000000000000044' });
    assert.equal(await identity(), null);
  });

  await t.test('incomplete populations skip identifier processing and restoring completeness retains the same proof', async () => {
    await reset();
    const before = (await db.query('SELECT kind,id,body FROM gallabox_private.inbox_record ORDER BY kind,id')).rows;
    const expected = await matches();
    assert.equal(expected.length, 1);
    for (const report of [{}, { ...manifest.report, uniqueCustomers: 2 },
      { ...manifest.report, nutritionDatabaseRead: { ...manifest.report.nutritionDatabaseRead, sourceCustomerTotal: 2 } }]) {
      await put('servicecustomerdirectorystates', { ...manifest, report });
      const explained = (await db.query(`EXPLAIN (ANALYZE, FORMAT JSON) WITH ${canonicalContactIdentityCtes()}
        SELECT count(*) FROM canonical_contact_matches`)).rows[0]['QUERY PLAN'][0].Plan;
      const plans = new Map();
      const visit = node => {
        if (node['Subplan Name']) plans.set(node['Subplan Name'], node);
        for (const child of node.Plans || []) visit(child);
      };
      visit(explained);
      for (const name of ['account_profiles', 'account_identifiers', 'account_identifier_owners']) {
        const plan = plans.get('CTE ' + name);
        assert.ok(plan, name + ' must be present in the actual execution plan');
        assert.equal(plan['Actual Rows'] * plan['Actual Loops'], 0, name + ' must process no rows before population completeness is established');
      }
      if (!report.nutritionDatabaseRead) {
        assert.equal(plans.get('CTE account_roster')['Actual Loops'], 0, 'a missing completeness report does not need a roster scan');
      }
      assert.deepEqual(await matches(), []);
    }
    await put('servicecustomerdirectorystates', manifest);
    assert.deepEqual(await matches(), expected);
    assert.deepEqual((await db.query('SELECT kind,id,body FROM gallabox_private.inbox_record ORDER BY kind,id')).rows, before);
  });

  await t.test('explicit link or unlink decisions block recovery, a recorded revert restores eligibility', async () => {
    await reset();
    const command = { _id: '000000000000000000000041', kind: 'contact.link', result: { contactId, version: 1 } };
    for (const operation of ['link', 'unlink', 'unknown', null, undefined]) {
      await put('servicecommands', { ...command, result: { ...command.result, operation, customerId } });
      assert.equal(await identity(), null);
      assert.equal((await reader.list({ actor, profile, filters: { identity: 'unlinked' } })).matchedCount, 1);
    }
    await put('servicecommands', { ...command, result: { ...command.result, operation: 'revert', customerId } });
    assert.equal((await identity()).customerId, customerId);
  });

  await t.test('only the latest decision for the exact contact affects recovery, and a missing decision differs from a missing operation', async () => {
    await reset();
    for (const [index, result] of [null, { contactId: null, version: 9, operation: 'unlink' },
      { contactId: 'different-contact', version: 9, operation: 'unlink' }].entries()) {
      await put('servicecommands', { _id: 'unrelated-decision-' + index, kind: 'contact.link', result });
    }
    assert.equal((await identity()).customerId, customerId);
    const command = { kind: 'contact.link', result: { contactId, customerId } };
    await put('servicecommands', { ...command, _id: 'newer-revert', result: { ...command.result, version: 2, operation: 'revert' } });
    await put('servicecommands', { ...command, _id: 'older-unlink', result: { ...command.result, version: 1, operation: 'unlink' } });
    assert.equal((await identity()).customerId, customerId, 'the later revert takes precedence over an older unlink');
    await put('servicecommands', { ...command, _id: 'newest-no-operation', result: { ...command.result, version: 3 } });
    assert.equal(await identity(), null, 'an existing decision without an operation still blocks automatic recovery');
    await put('servicecommands', { ...command, _id: 'last-revert', result: { ...command.result, version: 4, operation: 'revert' } });
    assert.equal((await identity()).customerId, customerId);
  });

  await t.test('captured current-contact proof works without directory recovery and keeps null or unknown decisions blocked', async () => {
    for (const operation of ['absent', 'revert', 'link', 'unlink', 'unknown', null, undefined]) {
      await reset();
      await put('servicecustomerdirectorystates', { ...manifest, report: {} });
      await put('servicesourcecontacts', { ...contact, matchState: 'matched', customerId });
      await put('serviceconversations', { ...conversation, customerId,
        sourceMetadata: { ...conversation.sourceMetadata, identityMatch: { kind: 'current_contact' } } });
      if (operation !== 'absent') await put('servicecommands', { _id: 'captured-decision', kind: 'contact.link',
        result: { contactId, version: 1, operation, customerId } });
      const all = await reader.list({ actor, profile });
      const permitted = operation === 'absent' || operation === 'revert';
      assert.equal(all.conversations[0].customerId, permitted ? customerId : null, String(operation));
      assert.equal((await reader.list({ actor, profile, filters: { identity: 'unlinked' } })).matchedCount, permitted ? 0 : 1);
    }
  });

  await t.test('captured contacts never match empty or null source tuple parts', async () => {
    for (const field of ['scope', 'externalContactId']) {
      for (const value of [null, '']) {
        await reset();
        await put('servicecustomerdirectorystates', { ...manifest, report: {} });
        await put('servicesourcecontacts', { ...contact, matchState: 'matched', customerId, [field]: value });
        const thread = { ...conversation, customerId,
          sourceMetadata: { ...conversation.sourceMetadata, identityMatch: { kind: 'current_contact' } } };
        if (field === 'scope') thread.scope = value;
        else thread.sourceMetadata.externalContactId = value;
        await put('serviceconversations', thread);
        const result = await reader.list({ actor, profile });
        assert.equal(result.conversations[0].customerId, null, field + ': ' + String(value));
        assert.equal((await reader.list({ actor, profile, filters: { identity: 'unlinked' } })).matchedCount, 1);
      }
    }
  });

  await t.test('every thread in the native contact group must be free of contradictions', async () => {
    for (const patch of [{ customerId: 'matter:other' }, { sourceMetadata: { externalContactId: 'native-contact', identityMatch: { state: 'needs_revalidation' } } },
      { sourceMetadata: { externalContactId: 'native-contact', captureIdentityConflict: { reason: 'fixture' } } }]) {
      await reset(); await put('serviceconversations', { ...conversation, _id: '000000000000000000000051', ...patch });
      assert.equal(await identity(), null);
      assert.equal((await matches()).length, 0);
    }
  });

  await t.test('a generation change between contact resolution and account lookup requires retry', async () => {
    await reset();
    let switched = false;
    const racing = { ...store, query: async sql => {
      const result = await query(sql);
      if (!switched && sql.includes("'identityBasis','published_directory_contact'")) {
        switched = true;
        await put('servicecustomerdirectorystates', { ...manifest, activeGeneration: 'new' });
        await put('servicecustomers', { ...customer, generation: 'new' });
      }
      return result;
    } };
    await assert.rejects(verifiedTicketUserId({ store: racing, conversation }), error => error.statusCode === 409);
    assert.equal(switched, true);
  });
});
