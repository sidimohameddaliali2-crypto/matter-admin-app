import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import test from 'node:test';
import User from '../models/User.js';
import Customer from '../models/Customer.js';
import Delivery from '../models/Delivery.js';
import Bag from '../models/Bag.js';
import { cloudInbox, configureCloudInbox } from '../services/customerServiceCloudStore.js';
import { listRequestReport } from '../services/customerServiceRequests.js';
import { startSupportWorkspaceLocalPreview } from '../scripts/supportWorkspaceLocalPreview.js';

function isolated(t) {
  const previous = process.env.CUSTOMER_SERVICE_TEST_ISOLATED;
  process.env.CUSTOMER_SERVICE_TEST_ISOLATED = 'true';
  t.after(() => {
    if (previous === undefined) delete process.env.CUSTOMER_SERVICE_TEST_ISOLATED;
    else process.env.CUSTOMER_SERVICE_TEST_ISOLATED = previous;
  });
}
const boundaries = () => ({
  findUser: User.findById,
  customerIds: Customer.distinct,
  deliveries: Delivery.find,
  bags: Bag.find
});

test('the fixture refuses an existing runtime without replacing its boundaries', async t => {
  isolated(t);
  assert.equal(cloudInbox(), null);
  const before = boundaries();
  const previousSecret = process.env.JWT_SECRET;
  const existing = { fixtureSentinel: true };
  configureCloudInbox(existing);
  try {
    await assert.rejects(startSupportWorkspaceLocalPreview({ port: 0 }), /separate process with no existing database runtime/);
    assert.equal(cloudInbox(), existing);
    assert.deepEqual(boundaries(), before);
    assert.equal(process.env.JWT_SECRET === previousSecret, true, 'The existing auth secret is unchanged.');
  } finally {
    configureCloudInbox(null);
  }
});

test('failed startup restores models and auth, and a subsequent fixture closes idempotently', async t => {
  isolated(t);
  const before = boundaries();
  const previousSecret = process.env.JWT_SECRET;
  const occupied = http.createServer().listen(0, '127.0.0.1');
  await once(occupied, 'listening');
  try {
    await assert.rejects(startSupportWorkspaceLocalPreview({ port: occupied.address().port }), error => error.code === 'EADDRINUSE');
    assert.equal(cloudInbox(), null);
    assert.deepEqual(boundaries(), before);
    assert.equal(process.env.JWT_SECRET === previousSecret, true, 'Failed startup restores the previous auth secret.');
  } finally {
    await new Promise(done => occupied.close(done));
  }
  const preview = await startSupportWorkspaceLocalPreview({ port: 0 });
  try {
    assert.equal(preview.server.address().address, '127.0.0.1');
    assert.equal(cloudInbox().store, preview.store);
    const closing = preview.stop();
    assert.equal(preview.stop(), closing);
    await closing;
    assert.equal(cloudInbox(), null);
    assert.deepEqual(boundaries(), before);
    assert.equal(process.env.JWT_SECRET === previousSecret, true, 'Stopping restores the previous auth secret.');
  } finally {
    await preview.stop();
  }
});

test('the dense fixture exposes its saved requests through the staff report', async t => {
  isolated(t);
  const previous = process.env.SUPPORT_PREVIEW_SCENARIO;
  process.env.SUPPORT_PREVIEW_SCENARIO = 'dense';
  t.after(() => {
    if (previous === undefined) delete process.env.SUPPORT_PREVIEW_SCENARIO;
    else process.env.SUPPORT_PREVIEW_SCENARIO = previous;
  });
  const preview = await startSupportWorkspaceLocalPreview({port:0});
  try {
    const session = await fetch(preview.url + '/__preview/session').then(res => res.json());
    const authorization = 'Bearer ' + session.token;
    const {user} = await preview.app.get('customerServiceAuth').authenticate(authorization);
    const report = await listRequestReport({actor:user,filters:{period:'all'}});
    assert.ok(report.requests.some(row => row.requestId === session.ticketId));
    const response = await fetch(preview.url + '/api/customer-service/request-report?outcomeGroup=pending',{headers:{Authorization:authorization}});
    assert.equal(response.status,200);
    const {data} = await response.json();
    assert.ok(data.requests.some(row => row.conversationId === session.conversationId));
  } finally {
    await preview.stop();
  }
});
