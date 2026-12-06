import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { listStoredActivity } from './activityStore.js';

const binary =
  process.env.TEST_MONGOD_BIN ||
  path.join(os.homedir(), '.cache/mongodb-binaries/mongod-arm64-darwin-7.0.14');

const minute = (index) => new Date(Date.parse('2026-12-01T00:00:00Z') + index * 60000).toISOString();

test(
  'lists a large history page by page within the index, hiding only completed provisional entries',
  { skip: !existsSync(binary), timeout: 120000 },
  async (t) => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'matter-activity-list-'));
    const probe = net.createServer();
    await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    const mongo = spawn(binary, ['--dbpath', directory, '--port', String(port), '--bind_ip', '127.0.0.1', '--quiet', '--logpath', path.join(directory, 'mongo.log')], { stdio: 'ignore' });
    let client;
    t.after(async () => {
      await client?.close();
      if (mongo.exitCode === null) {
        mongo.kill('SIGTERM');
        await new Promise((resolve) => mongo.once('exit', resolve));
      }
      await rm(directory, { recursive: true, force: true });
    });
    for (let attempt = 0; attempt < 100 && !client; attempt++) {
      try {
        client = await mongoose.mongo.MongoClient.connect(`mongodb://127.0.0.1:${port}/?directConnection=true`, { serverSelectionTimeoutMS: 100 });
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    const events = client.db('activity_list').collection('activity_audit_events');
    await events.createIndex({ occurredAt: -1, eventId: -1 });
    await events.createIndex({ operationId: 1, stage: 1 });
    await events.createIndex({ occurredAt: -1, eventId: -1 }, { name: 'issues_by_time', partialFilterExpression: { issue: { $type: 'string' } } });

    const total = 60000;
    for (let start = 0; start < total; start += 10000) {
      const batch = [];
      for (let index = start; index < start + 10000; index++) {
        const id = randomUUID();
        batch.push({
          _id: id,
          eventId: id,
          occurredAt: minute(index),
          stage: index % 3 ? 'action_response' : 'record_saved',
          ...(index % 3 ? {} : { operationId: id }),
          actor: { name: index % 2 ? 'Mariam' : 'Osman' },
          summary: 'Updated a delivery',
          ...(index % 500 === 0 ? { issue: 'Some required information was missing.' } : {}),
          ...(index % 700 === 0 ? { issue: '' } : {}),
        });
      }
      await events.insertMany(batch);
    }
    const finished = randomUUID();
    const open = randomUUID();
    await events.insertMany([
      { _id: randomUUID(), eventId: randomUUID(), occurredAt: minute(total + 3), stage: 'record_change_started', operationId: finished, summary: 'Started' },
      { _id: randomUUID(), eventId: randomUUID(), occurredAt: minute(total + 2), stage: 'record_saved', operationId: finished, summary: 'Saved' },
      { _id: randomUUID(), eventId: randomUUID(), occurredAt: minute(total + 1), stage: 'record_waiting_for_commit', operationId: open, summary: 'Waiting' },
    ]);

    const latest = await listStoredActivity(events, { limit: 101 });
    assert.equal(latest.length, 101);
    assert.deepEqual(latest.slice(0, 2).map((event) => event.summary), ['Saved', 'Waiting']);
    assert.ok(latest.every((event, index) => !index || latest[index - 1].occurredAt > event.occurredAt));
    assert.equal(latest[0]._id, undefined);

    const issues = await listStoredActivity(events, { limit: 50, issues: true });
    assert.equal(issues.length, 50);
    assert.ok(issues.every((event) => event.issue));
    const plan = await events
      .find({ $and: [{ issue: { $type: 'string', $ne: '' } }] }, { sort: { occurredAt: -1, eventId: -1 }, limit: 50 })
      .explain('executionStats');
    assert.ok(plan.executionStats.totalDocsExamined < 200, `examined ${plan.executionStats.totalDocsExamined}`);

    const last = issues.at(-1);
    const older = await listStoredActivity(events, { limit: 50, issues: true, before: { occurredAt: last.occurredAt, eventId: last.eventId } });
    assert.ok(older.length > 0);
    assert.ok(older.every((event) => event.occurredAt < last.occurredAt));

    const searched = await listStoredActivity(events, { limit: 20, q: 'mariam' });
    assert.ok(searched.length === 20 && searched.every((event) => event.actor.name === 'Mariam'));
    assert.deepEqual(await listStoredActivity(events, { limit: 20, q: 'nobody' }), []);

    const recent = await listStoredActivity(events, { limit: 500, since: minute(total - 10) });
    assert.ok(recent.length >= 10 && recent.every((event) => event.occurredAt >= minute(total - 10)));
    const osman = await listStoredActivity(events, { limit: 30, person: 'Osman' });
    assert.ok(osman.length === 30 && osman.every((event) => event.actor.name === 'Osman'));

    const withDiskResult = await listStoredActivity(events, { limit: 2, completedOperations: [open] });
    assert.deepEqual(withDiskResult.map((event) => event.summary), ['Saved', 'Updated a delivery']);
  },
);
