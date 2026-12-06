import test from 'node:test';
import assert from 'node:assert/strict';
import { listStoredActivity } from './activityStore.js';

const fakeEvents = (rows) => ({
  find(filter, options = {}) {
    let found = rows;
    if (filter.operationId) found = rows.filter((row) => filter.operationId.$in.includes(row.operationId) && row.stage === 'record_saved');
    const cursor = filter.$and?.find((part) => part.$or && part.$or[0].occurredAt)?.$or;
    if (cursor) {
      const { occurredAt, eventId } = cursor[1];
      found = found.filter((row) => row.occurredAt < occurredAt || (row.occurredAt === occurredAt && row.eventId < eventId.$lt));
    }
    if (options.limit) found = found.slice(0, options.limit);
    return { toArray: async () => found };
  },
});

test('a page made only of finished provisional entries still says where to continue', async () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({
    eventId: `e${String(99 - index).padStart(3, '0')}`,
    occurredAt: new Date(Date.UTC(2026, 11, 6, 12, 0, 59 - index)).toISOString(),
    stage: 'record_change_started',
    operationId: 'done',
  }));
  const page = await listStoredActivity(fakeEvents(rows), { limit: 5, completedOperations: ['done'] });
  assert.deepEqual([...page], []);
  assert.deepEqual(page.resume, { occurredAt: rows[24].occurredAt, eventId: rows[24].eventId });
});

test('a short final page has no continuation', async () => {
  const rows = [{ eventId: 'a', occurredAt: '2026-12-06T12:00:00.000Z', stage: 'record_saved' }];
  const page = await listStoredActivity(fakeEvents(rows), { limit: 5 });
  assert.equal(page.length, 1);
  assert.equal(page.resume, undefined);
});

test('the journal keeps the visible entry at the resume point and continues after it', async (t) => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createActivityJournal } = await import('./activityJournal.js');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'activity-resume-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const boundary = { eventId: 'b', occurredAt: '2026-12-06T12:00:00.000Z', stage: 'record_saved', summary: 'Saved' };
  const journal = createActivityJournal({
    directory,
    connected: () => true,
    persist: async () => {},
    resolveOperations: async () => [],
    list: async () => Object.assign([boundary], { resume: { occurredAt: boundary.occurredAt, eventId: boundary.eventId } }),
  });
  const result = await journal.read({ limit: 5 });
  assert.deepEqual(result.events.map((event) => event.eventId), ['b']);
  assert.equal(result.hasMore, true);
  assert.deepEqual(result.resume, { occurredAt: boundary.occurredAt, eventId: 'b' });
});
