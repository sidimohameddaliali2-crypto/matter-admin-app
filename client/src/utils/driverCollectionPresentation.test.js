import { driverScheduleLabel, driverHistoryInstant, driverCompletionInstant, driverOutcomeLabel, formatDriverTime, formatDriverDateOnly, driverHistoryStart, isDriverStopTerminal } from './driverCollectionPresentation';
test('date-only collection buckets show the Dubai date without a midnight appointment', () => {
  const collection = { type: 'Collection', scheduledTime: '2026-12-03T20:00:00Z' };
  expect(driverScheduleLabel(collection)).toBe('Dec 4, 2026 · Dubai · No fixed time');
  expect(formatDriverDateOnly(collection.scheduledTime)).toBe('Dec 4, 2026');
  expect(formatDriverTime('2026-12-04T02:15:00Z')).toBe('6:15 AM');
  expect(driverScheduleLabel({ ...collection, type: 'Delivery' })).toBe('12:00 AM');
});
test('history uses actual collection outcome and attempt clock', () => {
  const collection = { type: 'Collection', scheduledTime: '2026-12-03T20:00:00Z', completedAt: '2026-12-05T03:00:00Z', collectionDetails: { noBagsAvailable: true, attemptedAt: '2026-12-05T03:00:00Z' } };
  expect(driverHistoryInstant(collection)).toBe(collection.collectionDetails.attemptedAt);
  expect(driverOutcomeLabel(collection)).toBe('No bag outside');
  expect(driverOutcomeLabel({ ...collection, collectionDetails: { noBagsAvailable: false } })).toBe('Collected');
  expect(driverOutcomeLabel({ type: 'Delivery' })).toBe('Delivered');
  expect(driverCompletionInstant({ type: 'Collection', scheduledTime: collection.scheduledTime })).toBeNull();
});
test('collected and cancelled stops do not re-enter the pending route', () => {
  expect(isDriverStopTerminal('collected')).toBe(true);
  expect(isDriverStopTerminal('cancelled')).toBe(true);
  expect(isDriverStopTerminal('assigned')).toBe(false);
  expect(driverHistoryStart('today', new Date('2026-12-03T21:00:00Z')).toISOString()).toBe('2026-12-03T20:00:00.000Z');
});
