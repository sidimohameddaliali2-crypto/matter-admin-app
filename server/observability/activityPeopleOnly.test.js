import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createActivityPlugin, isPersonActor } from './activityDatabase.js';
import { inTraceContext } from './telemetry.js';

const staff = { request: { method: 'PATCH', activityActor: { id: 'staff-1', name: 'Sam Staff', role: 'admin', kind: 'staff' } } };
const anonymous = { request: { method: 'POST' } };
const job = { job: 'matter-import-worker', run_id: 'synthetic-run' };

function fixture() {
  const events = []; const pre = {}; const post = {};
  createActivityPlugin({ write: async event => { events.push(event); return event; } })({ options: {},
    pre(name, ...args) { pre[name] = args.at(-1); },
    post(name, ...args) { const hook = args.at(-1); if (hook.length !== 3) post[name] = hook; },
  });
  const query = { model: { modelName: 'Delivery', findOne: () => ({ session: () => ({ lean: async () => ({ _id: 'delivery-1', status: 'pending' }) }) }) },
    getUpdate: () => ({ $set: { status: 'delivered' } }), getFilter: () => ({ _id: 'delivery-1' }), getOptions: () => ({}) };
  return { events, pre, post, query };
}
const run = (context, f, result) => inTraceContext(context, async () => {
  await f.pre.updateOne.call(f.query);
  await f.post.updateOne.call(f.query, result);
});

test('a signed-in person changing a delivery leaves exactly one saved entry naming them', async () => {
  const f = fixture();
  await run(staff, f, { modifiedCount: 1 });
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0].stage, 'record_saved');
  assert.equal(f.events[0].actor.name, 'Sam Staff');
  assert.deepEqual(f.events[0].changes.map(c => [c.before, c.after]), [['pending', 'delivered']]);
  assert.equal(staff.request.activityContext, undefined);
});

test('timers, syncs, background jobs and anonymous calls record nothing', async () => {
  for (const context of [job, anonymous]) {
    const f = fixture();
    await run(context, f, { modifiedCount: 1 });
    assert.equal(f.events.length, 0);
  }
  const f = fixture();
  await f.pre.updateOne.call(f.query);
  await f.post.updateOne.call(f.query, { modifiedCount: 1 });
  assert.equal(f.events.length, 0);
});

test('a write that changed nothing records nothing', async () => {
  const f = fixture();
  await run(staff, f, { modifiedCount: 0 });
  assert.equal(f.events.length, 0);
});

test('only named, signed-in accounts count as people', () => {
  assert.equal(isPersonActor({ id: 'u1', kind: 'staff' }), true);
  assert.equal(isPersonActor({ id: 'p1', kind: 'partner' }), true);
  assert.equal(isPersonActor({ id: null, kind: 'system' }), false);
  assert.equal(isPersonActor({ id: null, kind: 'anonymous' }), false);
  assert.equal(isPersonActor(undefined), false);
});

test('a customer picking meals from a public link is kept; other anonymous saves are not', async () => {
  const f = fixture();
  f.query.model.modelName = 'MenuSelectionRecord';
  await run(anonymous, f, { modifiedCount: 1 });
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0].stage, 'record_saved');
});

test('a partner system using an API key is recorded as a named client', async () => {
  const f = fixture();
  await run({ request: { method: 'PATCH', apiClient: 'partner-a' } }, f, { modifiedCount: 1 });
  assert.equal(f.events.length, 1);
  assert.deepEqual([f.events[0].actor.kind, f.events[0].actor.id, f.events[0].actor.name], ['api_client', 'partner-a', 'Partner system partner-a']);
});

test('a change inside an unconfirmable transaction leaves the request entry to record it', async () => {
  const events = []; const pre = {}; const post = {};
  createActivityPlugin({ write: async event => { events.push(event); } })({ options: {},
    pre(name, ...args) { pre[name] = args.at(-1); }, post(name, ...args) { const hook = args.at(-1); if (hook.length !== 3) post[name] = hook; } });
  const session = { inTransaction: () => true };
  const context = { request: staff.request };
  const document = { isNew: true, constructor: { modelName: 'Delivery' }, $locals: {}, $session: () => session, toObject: () => ({ _id: 'd1' }) };
  await inTraceContext(context, async () => { await pre.save.call(document); await post.save.call(document, document); });
  assert.equal(events.length, 0);
  assert.equal(context.activityRecorded, undefined);
});

test('a change whose history entry could not be stored keeps the request entry', async () => {
  const pre = {}; const post = {};
  createActivityPlugin({ write: async () => null })({ options: {},
    pre(name, ...args) { pre[name] = args.at(-1); }, post(name, ...args) { const hook = args.at(-1); if (hook.length !== 3) post[name] = hook; } });
  const query = fixture().query;
  const context = { request: staff.request };
  await inTraceContext(context, async () => { await pre.updateOne.call(query); await post.updateOne.call(query, { modifiedCount: 1 }); });
  assert.equal(context.activityRecorded, undefined);
});
