import { deliveryWindow, deliveryPhotoUrls, timingDuration } from './deliveryWindow';

describe.each([
  ['2026-12-01T09:00:00+04:00', '2026-12-01T06:00:00+04:00'],
  ['2026-12-01T18:00:00+04:00', '2026-12-01T15:00:00+04:00'],
  ['2027-01-01T01:00:00+04:00', '2026-12-31T22:00:00+04:00'],
])('delivery deadline %s', (scheduledTime, start) => {
  test.each([
    ['start', -1000, 'early'], ['start', 0, 'on-time'], ['start', 1000, 'on-time'],
    ['end', -1000, 'on-time'], ['end', 0, 'on-time'], ['end', 1000, 'late'],
  ])('%s boundary %i ms', (boundary, offset, expected) => {
    const completedAt = new Date(Date.parse(boundary === 'start' ? start : scheduledTime) + offset);
    const result = deliveryWindow({ scheduledTime, completedAt });
    expect(result.start).toBe(Date.parse(start));
    expect(result.status).toBe(expected);
    if (expected !== 'on-time') expect(timingDuration(result.difference)).toBe('Less than 1 min');
  });
});

test.each([{ scheduledTime: '2026-12-01T05:00:00Z' }, { completedAt: '2026-12-01T05:00:00Z' },
  { completedAt: 'invalid', scheduledTime: '2026-12-01T05:00:00Z' }, {}])('missing timing stays unknown', record => {
  expect(deliveryWindow({ ...record, deliveryType: 'on-time' }).status).toBe('unknown');
});

test('prefers completion, preserves the conflicting instant, ignores cached penalties', () => {
  const record = { completedAt: '2026-12-01T09:00:01+04:00', deliveredTime: '2026-12-01T04:59:59Z',
    scheduledTime: '2026-12-01T09:00:00', earlyMinutes: 16 };
  expect(deliveryWindow(record)).toMatchObject({ status: 'late', difference: 1000,
    completed: Date.parse(record.completedAt), alternate: Date.parse(record.deliveredTime) });
  expect(deliveryWindow({ ...record, deliveredTime: '2026-12-01T05:00:01Z' }).alternate).toBeNull();
});

test('falls back to valid older timestamps, including collections', () => {
  const deliveredTime = '2026-12-01T08:00:00+04:00';
  const base = { completedAt: 'bad', scheduledTime: '2026-12-01T09:00:00+04:00' };
  expect(deliveryWindow({ ...base, deliveredTime }).status).toBe('on-time');
  expect(deliveryWindow({ ...base, collectionDetails: { collectedAt: deliveredTime } }).status).toBe('on-time');
});

test('retains all distinct photo URLs, including a primary-only photo', () => {
  expect(deliveryPhotoUrls()).toEqual([]);
  expect(deliveryPhotoUrls({ photoUrl: '/one' })).toEqual(['/one']);
  expect(deliveryPhotoUrls({ photoUrl: '/one', images: [{ url: '/two' }, '/one', '/three'] })).toEqual(['/one', '/two', '/three']);
});


test('all 1,440 Dubai deadline minutes include both boundaries and exclude adjacent milliseconds', () => {
  const midnight = Date.parse('2027-01-01T00:00:00+04:00');
  for (let minute = 0; minute < 1440; minute++) {
    const end = midnight + minute * 60000;
    const start = end - 10800000;
    for (const [completedAt, expected] of [
      [start - 1, 'early'], [start, 'on-time'], [start + 1, 'on-time'],
      [end - 1, 'on-time'], [end, 'on-time'], [end + 1, 'late'],
    ]) {
      expect(deliveryWindow({ scheduledTime: end, completedAt }).status).toBe(expected);
    }
  }
});

test.each([null, '', false, true, [], {}])('malformed timestamps cannot supply a completion', value => {
  expect(deliveryWindow({ scheduledTime: '2026-12-01T09:00:00+04:00', deliveredTime: value }).status).toBe('unknown');
});

test('uses the preceding three hours for a fractional-hour deadline that crosses a month boundary', () => {
  const window = deliveryWindow({ scheduledTime: '2026-12-01T01:30', completedAt: '2026-11-30T22:29:59.999' });
  expect(window.start).toBe(Date.parse('2026-11-30T22:30:00+04:00'));
  expect(window.status).toBe('early');
  expect(window.difference).toBe(1);
});

test.each(['2026-02-29T03:00:00Z', '2026-12-01T24:00:00Z', '2026-04-31T03:00:00Z'])(
  'impossible calendar deadline %s is not rolled over', scheduledTime => {
    expect(deliveryWindow({ scheduledTime, completedAt: '2026-12-01T00:00:00Z' }).status).toBe('unknown');
  }
);

test('keeps alternate clocks and surfaces a one-millisecond conflict across an exact boundary', () => {
  const window = deliveryWindow({
    scheduledTime: '2026-12-01T09:30:00+04:00', completedAt: '2026-12-01T09:30:00+04:00',
    deliveredTime: '2026-12-01T09:30:00.001+04:00', collectionDetails: { collectedAt: '2026-12-01T09:22:00+04:00' },
  });
  expect(window.status).toBe('on-time');
  expect(window.significantConflict).toBe(true);
  expect(window.alternatives.map(clock => clock.source)).toEqual(['Delivered time', 'Collected time']);
});
