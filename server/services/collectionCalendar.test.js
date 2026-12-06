import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarDays, calendarQuery, summarizeCalendar } from './collectionCalendar.js';

const at = (day, extra = {}) => ({ scheduledTime: new Date(`${day}T00:00:00+04:00`), ...extra });

test('calendar ranges are validated and capped', () => {
  assert.deepEqual(calendarDays({ from: '2026-12-01', to: '2026-12-03' }), ['2026-12-01', '2026-12-02', '2026-12-03']);
  for (const query of [{}, { from: '2026-12-01' }, { from: '2026-12-05', to: '2026-12-01' }, { from: '2026-13-01', to: '2026-13-02' }, { from: '2026-10-01', to: '2026-12-31' }]) {
    assert.throws(() => calendarDays(query), error => error.statusCode === 400);
  }
});

test('calendar query covers whole Dubai days and skips cancelled pickups', () => {
  const query = calendarQuery(['2026-12-01', '2026-12-02']);
  assert.equal(query.type, 'Collection');
  assert.deepEqual(query.status, { $ne: 'cancelled' });
  assert.equal(query.scheduledTime.$gte.toISOString(), '2026-11-30T20:00:00.000Z');
  assert.equal(query.scheduledTime.$lt.toISOString(), '2026-12-02T20:00:00.000Z');
});

test('each day counts pickups with the same outcomes the list uses, including extra days and no-bag visits already followed up or archived', async () => {
  const rows = [
    at('2026-12-01', { status: 'collected', driver: 'a' }),
    at('2026-12-01', { status: 'assigned', driver: 'a' }),
    at('2026-12-01', { status: 'pending', driver: null }),
    at('2026-12-01', { status: 'completed', collectionDetails: { noBagsAvailable: true } }),
    at('2026-12-01', { status: 'cancelled' }),
    at('2026-12-01', { status: 'pending', driver: null, collectionArchive: { archivedAt: new Date() } }),
    at('2026-12-05', { status: 'completed', collectionDetails: { noBagsAvailable: true }, collectionRequest: { followUpId: 'next' } }),
    at('2026-12-05', { status: 'completed', collectionDetails: { noBagsAvailable: true }, collectionArchive: { archivedAt: new Date() } }),
    at('2026-12-06', { status: 'assigned', driver: 'b' }),
    at('2026-12-09', { status: 'assigned', driver: 'b' }),
  ];
  const days = await summarizeCalendar(rows, ['2026-12-01', '2026-12-05', '2026-12-06']);
  assert.deepEqual(days, [
    { date: '2026-12-01', usual: true, booked: 4, completed: 1, inProgress: 1, needDriver: 1, followUp: 1, handled: 0 },
    { date: '2026-12-05', usual: true, booked: 2, completed: 0, inProgress: 0, needDriver: 0, followUp: 0, handled: 2 },
    { date: '2026-12-06', usual: false, booked: 1, completed: 0, inProgress: 1, needDriver: 0, followUp: 0, handled: 0 },
  ]);
});
