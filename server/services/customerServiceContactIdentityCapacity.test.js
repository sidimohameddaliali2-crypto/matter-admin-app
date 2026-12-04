import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createCloudInboxReader } from './customerServiceCloudInbox.js';
import { cloudCustomerDirectory } from './customerServiceCloudDirectory.js';
import { configureCloudInbox, createCloudStore } from './customerServiceCloudStore.js';

const customers = 10000;
const contacts = customers + 10;
const conversations = contacts * 2;
const messages = 160000;
const totalRecords = 1 + customers + contacts + conversations + messages;
const id = value => String(value).padStart(24, '0');
const userId = value => String(value).padStart(5, '0');
const actor = { _id: id(900001), isActive: true, role: 'viewer' };
const profile = { userId: actor._id, enabled: true, mode: 'supervisor' };

function examinedRows(plan) {
  return (Number(plan['Actual Rows'] || 0) +
    Number(plan['Rows Removed by Filter'] || 0) +
    Number(plan['Rows Removed by Join Filter'] || 0)) * Number(plan['Actual Loops'] || 0) +
    (plan.Plans || []).reduce((sum, child) => sum + examinedRows(child), 0);
}

test('large saved inbox and customer reads retain exact identities without quadratic roster work', { timeout: 240000 }, async t => {
  const db = new PGlite();
  await db.waitReady;
  t.after(async () => { configureCloudInbox(null); await db.close(); });
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  for (const path of [
    '../migrations/20261107_gallabox_inbox.sql',
    '../../supabase/migrations/20261107204719_gallabox_hosted_capture.sql',
    '../../supabase/migrations/20261107222405_gallabox_workflow_lookup_indexes.sql'
  ]) {
    const sql = (await readFile(new URL(path, import.meta.url), 'utf8'))
      .replace(/^CREATE EXTENSION.*\n/gm, '');
    await db.exec(sql);
  }
  await db.exec(`
    INSERT INTO gallabox_private.inbox_record(kind,id,body,payload,sha256,revision)
    SELECT kind,body->>'_id',body,body::text,repeat('a',64),1 FROM (
      SELECT 'servicecustomerdirectorystates' kind,jsonb_build_object(
        '_id','manifest','key','matter_customer_directory','activeGeneration','current',
        'status','ready','lastSuccessfulAt','2026-12-04T07:00:00Z',
        'report',jsonb_build_object('uniqueCustomers',${customers},'nutritionDatabaseRead',
          jsonb_build_object('sourceCustomerTotal',${customers},'fullCustomerDirectory',true,
            'reconciled',true,'sourcePagesExhausted',true))) body
      UNION ALL SELECT 'servicecustomers',jsonb_build_object(
        '_id','customer:'||i,'customerId','matter:'||lpad(i::text,5,'0'),
        'matterCustomerId',lpad(i::text,5,'0'),'name','Customer '||lpad(i::text,5,'0'),
        'active',true,'generation','current','phone','97150'||lpad(i::text,7,'0'),
        'email','p'||i||'@fixture.invalid','sourceStates',
          jsonb_build_object('nutritionDatabase',jsonb_build_object('state','available')),
        'profileObservations',jsonb_build_array(jsonb_build_object('phone','97151'||lpad(i::text,7,'0'))),
        'deliveryProfiles',jsonb_build_array(jsonb_build_object('phone','97152'||lpad(i::text,7,'0'))))
        FROM generate_series(1,${customers}) i
      UNION ALL SELECT 'servicesourcecontacts',jsonb_build_object(
        '_id','contact:'||i,'scope','fixture:channel','externalContactId','native-'||i,
        'origin','gallabox_api','observedAt','2026-12-04T07:00:00Z',
        'phone','97150'||lpad(i::text,7,'0'),'email','p'||i||'@fixture.invalid','matchState','unmatched')
        FROM generate_series(1,${contacts}) i
      UNION ALL SELECT 'serviceconversations',jsonb_build_object(
        '_id',lpad(i::text,24,'0'),'source','gallabox','scope','fixture:channel',
        'externalConversationId','thread:'||i,'customerName','Fictional contact '||i,
        'lastMessageAt','2026-12-04T07:00:00Z','sourceMetadata',jsonb_build_object(
          'externalContactId','native-'||(1+(i-1)%${contacts}),
          'providerInbox',jsonb_build_object('status','open')))
        FROM generate_series(1,${conversations}) i
      UNION ALL SELECT 'servicemessages',jsonb_build_object(
        '_id','message:'||i,'conversationId',lpad((1+(i-1)%${conversations})::text,24,'0'),
        'authorType','customer','sentAt','2026-12-04T07:00:00Z','text','Fictional message')
        FROM generate_series(1,${messages}) i
    ) fixture;
    ANALYZE gallabox_private.inbox_record;
  `);

  const reads = [];
  const store = createCloudStore({ transport: async ({ sql, readOnly }) => {
    assert.equal(readOnly, true, 'staff list reads must not mutate source records');
    reads.push(sql);
    const results = await db.exec(`BEGIN READ ONLY; SET LOCAL statement_timeout=60000; ${sql}; COMMIT;`);
    const row = results.findLast(result => result.rows?.length)?.rows[0];
    return row ? JSON.stringify(Object.values(row)[0]) : '';
  } });
  configureCloudInbox({ store, workflow: true });
  const fingerprint = async () => (await db.query(`SELECT count(*)::integer n,
    md5(string_agg(md5(body::text),'' ORDER BY kind,id)) fingerprint
    FROM gallabox_private.inbox_record`)).rows[0];
  const before = await fingerprint();
  assert.equal(before.n, totalRecords);
  const reader = createCloudInboxReader(store);
  const assertReadBudget = async (sql, name, storedRecords = totalRecords) => {
    const explained = sql.replace(/^(\s*(?:SET LOCAL [^;]+;\s*)*)/i,
      '$1 EXPLAIN (ANALYZE, FORMAT JSON) ');
    const plan = (await db.exec(`BEGIN READ ONLY; ${explained}; COMMIT;`))
      .find(result => result.rows?.[0]?.['QUERY PLAN'])?.rows[0]['QUERY PLAN'][0].Plan;
    assert.ok(plan, `${name} must produce an execution plan`);
    assert.ok(examinedRows(plan) < storedRecords * 20,
      `${name} examined ${examinedRows(plan)} rows for ${storedRecords} stored records; repeated whole-population scans exceed the read-work budget`);
  };

  const normal = await reader.list({ actor, profile, filters: { source: 'native', status: 'open', limit: 50 } });
  const inboxSql = reads.at(-1);
  assert.equal(normal.matchedCount, contacts);
  assert.equal(normal.hasMore, true);
  assert.deepEqual(normal.conversations.map(row => [row._id, row.customerId, row.threadCount]),
    Array.from({ length: 50 }, (_, offset) => {
      const contact = contacts - offset;
      return [id(contact), contact <= customers ? 'matter:' + userId(contact) : null, 2];
    }));

  await assertReadBudget(inboxSql, 'inbox');

  const unlinked = await reader.list({ actor, profile, filters: { identity: 'unlinked', limit: 50 } });
  assert.equal(unlinked.matchedCount, 10);
  assert.equal(unlinked.hasMore, false);
  assert.deepEqual(unlinked.conversations.map(row => [row._id, row.customerId]),
    Array.from({ length: 10 }, (_, offset) => [id(contacts - offset), null]));

  const directoryStart = reads.length;
  const directory = await cloudCustomerDirectory({ store, actor, profile, rosterOnly: true,
    subscriptionSource: { index: async () => ({ source: { state: 'available' }, byUser: new Map() }) } });
  assert.equal(directory.total, customers);
  assert.deepEqual(directory.records.map(row => row.user_id),
    Array.from({ length: 50 }, (_, index) => userId(index + 1)));
  assert.deepEqual(directory.counts, { directoryCustomers: customers, linkedCustomers: customers,
    unmatchedContacts: 10, unmatchedConversations: 20 });
  for (const [index, sql] of reads.slice(directoryStart).entries())
    await assertReadBudget(sql, `customer directory read ${index + 1}`);
  assert.deepEqual(await fingerprint(), before, 'all source JSON records remain unchanged');

  const collisionCustomers = 2000;
  await db.exec(`
    UPDATE gallabox_private.inbox_record
      SET body=body || jsonb_build_object('phone','971509999999','email','shared@fixture.invalid')
      WHERE kind='servicecustomers' AND id IN (SELECT 'customer:'||i FROM generate_series(1,${collisionCustomers}) i);
    UPDATE gallabox_private.inbox_record
      SET body=body || jsonb_build_object('phone','971509999999','email','shared@fixture.invalid')
      WHERE kind='servicesourcecontacts' AND id IN (SELECT 'contact:'||i FROM generate_series(1,${collisionCustomers}) i);
    UPDATE gallabox_private.inbox_record
      SET body=body || jsonb_build_object('customerName','Shared identifier contact '||(body#>>'{sourceMetadata,externalContactId}'))
      WHERE kind='serviceconversations' AND body#>>'{sourceMetadata,externalContactId}' IN
        (SELECT 'native-'||i FROM generate_series(1,${collisionCustomers}) i);
    UPDATE gallabox_private.inbox_record SET payload=body::text;
    ANALYZE gallabox_private.inbox_record;
  `);
  const collisionBefore = await fingerprint();
  assert.equal(collisionBefore.n, totalRecords);
  for (const identity of [undefined, 'unlinked']) {
    const result = await reader.list({ actor, profile,
      filters: { source: 'native', status: 'open', q: 'Shared identifier contact', identity, limit: 50 } });
    const sql = reads.at(-1);
    assert.equal(result.matchedCount, collisionCustomers);
    assert.equal(result.hasMore, true);
    assert.deepEqual(result.conversations.map(row => [row._id, row.customerId, row.threadCount]),
      Array.from({ length: 50 }, (_, offset) => [id(collisionCustomers - offset), null, 2]));
    await assertReadBudget(sql, identity ? 'shared-identifier unlinked inbox' : 'shared-identifier inbox');
  }
  const collisionDirectoryStart = reads.length;
  const collisionDirectory = await cloudCustomerDirectory({ store, actor, profile, rosterOnly: true,
    subscriptionSource: { index: async () => ({ source: { state: 'available' }, byUser: new Map() }) } });
  assert.equal(collisionDirectory.total, customers);
  assert.deepEqual(collisionDirectory.records.map(row => [row.user_id, row.matchState]),
    Array.from({ length: 50 }, (_, index) => [userId(index + 1), 'no_linked_conversations']));
  assert.deepEqual(collisionDirectory.counts, { directoryCustomers: customers, linkedCustomers: customers - collisionCustomers,
    unmatchedContacts: collisionCustomers + 10, unmatchedConversations: (collisionCustomers + 10) * 2 });
  for (const [index, sql] of reads.slice(collisionDirectoryStart).entries())
    await assertReadBudget(sql, `shared-identifier customer directory read ${index + 1}`);
  assert.deepEqual(await fingerprint(), collisionBefore, 'shared-identifier reads leave all source JSON unchanged');

  await db.exec(`
    DELETE FROM gallabox_private.inbox_record WHERE kind='servicemessages';
    UPDATE gallabox_private.inbox_record r
      SET body=r.body || jsonb_build_object('phone','97150'||lpad(i::text,7,'0'),'email','p'||i||'@fixture.invalid')
      FROM generate_series(1,${customers}) i WHERE r.kind='servicecustomers' AND r.id='customer:'||i;
    UPDATE gallabox_private.inbox_record r
      SET body=r.body || jsonb_build_object('phone','97150'||lpad(i::text,7,'0'),'email','p'||i||'@fixture.invalid',
        'matchState','matched','customerId','matter:'||lpad(i::text,5,'0'))
      FROM generate_series(1,${customers}) i WHERE r.kind='servicesourcecontacts' AND r.id='contact:'||i;
    UPDATE gallabox_private.inbox_record r
      SET body=r.body || jsonb_build_object('customerId','matter:'||lpad(i::text,5,'0'),
        'sourceMetadata',r.body->'sourceMetadata' || jsonb_build_object('identityMatch',jsonb_build_object('kind','current_contact')))
      FROM generate_series(1,${customers}) i WHERE r.kind='serviceconversations' AND r.id=lpad(i::text,24,'0');
    INSERT INTO gallabox_private.inbox_record(kind,id,body,payload,sha256,revision)
      SELECT 'servicecommands','decision:'||i,jsonb_build_object('_id','decision:'||i,'kind','contact.link',
        'result',jsonb_build_object('contactId','contact:'||i,'scope','fixture:channel','externalContactId','native-'||i,
          'version',1,'operation','revert','customerId','matter:'||lpad(i::text,5,'0'))),'{}',repeat('a',64),1
      FROM generate_series(1,${customers}) i;
    UPDATE gallabox_private.inbox_record SET payload=body::text WHERE payload IS DISTINCT FROM body::text;
    ANALYZE gallabox_private.inbox_record;
  `);
  const capturedBefore = await fingerprint();
  assert.equal(capturedBefore.n, totalRecords - messages + customers);
  for (const identity of [undefined, 'unlinked']) {
    const result = await reader.list({ actor, profile,
      filters: { source: 'native', status: 'open', identity, limit: 50 } });
    const sql = reads.at(-1);
    assert.equal(result.matchedCount, identity ? 10 : contacts);
    assert.equal(result.hasMore, !identity);
    assert.deepEqual(result.conversations.map(row => [row._id, row.customerId, row.threadCount]),
      Array.from({ length: identity ? 10 : 50 }, (_, offset) => {
        const contact = contacts - offset;
        return [id(contact), contact <= customers ? 'matter:' + userId(contact) : null, 2];
      }));
    await assertReadBudget(sql, identity ? 'captured-sibling unlinked inbox' : 'captured-sibling inbox', capturedBefore.n);
  }
  const capturedDirectoryStart = reads.length;
  const capturedDirectory = await cloudCustomerDirectory({ store, actor, profile, rosterOnly: true,
    subscriptionSource: { index: async () => ({ source: { state: 'available' }, byUser: new Map() }) } });
  assert.equal(capturedDirectory.total, customers);
  assert.deepEqual(capturedDirectory.records.map(row => [row.user_id, row.matchState]),
    Array.from({ length: 50 }, (_, index) => [userId(index + 1), 'linked_identity_unverified']));
  assert.deepEqual(capturedDirectory.counts, { directoryCustomers: customers, linkedCustomers: customers,
    unmatchedContacts: 10, unmatchedConversations: 20 });
  for (const [index, sql] of reads.slice(capturedDirectoryStart).entries())
    await assertReadBudget(sql, `captured-sibling customer directory read ${index + 1}`, capturedBefore.n);
  assert.deepEqual(await fingerprint(), capturedBefore, 'captured and explicit-link evidence remains unchanged');
});
