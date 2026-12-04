import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import DeliveryDetailModal from './DeliveryDetailModal';
import DeliveryHistory from './DeliveryHistory';
import NoBagsTable from '../bags/NoBagsTable';
import useDeliveryHistory from './useDeliveryHistory';
import api from '../../utils/api';

jest.mock('../../utils/api', () => ({ get: jest.fn(), defaults: {} }));
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
}), { virtual: true });

const dates = {
  updatedAt: '2026-12-02T02:00:00Z',
  scheduledTime: '2026-12-01T02:00:00Z',
  completedAt: '2026-11-30T20:28:37Z',
};
const row = {
  _id: 'fixture-row', customerName: 'Sample Customer', customerId: 'TEST001',
  company: 'Matter', type: 'Delivery', status: 'delivered', ...dates,
  zone: 'Abu Dhabi', address: 'Sample Building, Dubai', gpsLocation: { lat: 25.0001, lng: 55.0001 },
  driver: { profile: { firstName: 'Driver', lastName: 'Example' } },
};
const completed = { id: 'timeline:done', kind: 'delivered', notes: 'Status updated to delivered',
  recordedAt: dates.completedAt };
const assigned = { id: 'timeline:assign', kind: 'driver_assigned', actor: { name: 'Dispatcher Example' },
  newValues: { driver: { id: 'fixture-driver', name: 'Driver Example' } }, recordedAt: '2026-11-30T14:15:00Z',
  notes: 'Keep the insulated bag' };
const addressEdit = { id: 'deliveryChange:address', kind: 'delivery_edited',
  newValues: { address: 'Sample Building, Dubai' }, recordedAt: '2026-11-30T13:15:00Z' };

function response(deliveryId, overrides = {}) {
  return { data: { success: true, data: {
    deliveryId,
    revision: 'fixture-revision',
    events: [],
    currentEvidence: { updatedAt: dates.updatedAt, proof: null, trackerVisit: null },
    coverage: { timeline: 'complete', deliveryChanges: 'complete' },
    pageInfo: { total: 0, nextCursor: null },
    ...overrides,
  } } };
}

const showModal = HTMLDialogElement.prototype.showModal;
const close = HTMLDialogElement.prototype.close;
let root;
let node;
let onClose;
beforeAll(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
afterAll(() => {
  HTMLDialogElement.prototype.showModal = showModal;
  HTMLDialogElement.prototype.close = close;
});
beforeEach(() => {
  api.get.mockReset();
  delete api.defaults.baseURL;
  node = document.createElement('div');
  document.body.appendChild(node);
  root = createRoot(node);
  onClose = jest.fn();
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
});

function render(delivery = row) {
  return act(async () => root.render(<DeliveryDetailModal delivery={delivery} onClose={onClose} />));
}

async function renderEvidence(evidence, delivery = row) {
  api.get.mockResolvedValue(response(delivery._id, {
    currentEvidence: { delivery, updatedAt: delivery.updatedAt, ...evidence },
  }));
  await render(delivery);
}

test('shows phone distance and reported accuracy together with a separate exact handset clock', async () => {
  const proof = {
    photoUrl: '/uploads/fixture-clock.jpg', photoSource: 'camera', location: { lat: 25.00044, lng: 55.0001 },
    photoCapturedAt: '2026-11-30T20:00:07Z', receivedAt: '2026-11-30T20:00:15Z',
  };
  await renderEvidence({ proof, phoneGpsFix: { observedAt: '2026-11-30T19:59:52.125Z', accuracyMetres: 7.856 } });
  const facts = node.querySelector('[aria-label="Address and driver"]');
  expect(facts.textContent).toContain('37.8 m from address pin · Reported accuracy 7.9 m');
  expect(facts.querySelector('a').href).toBe('https://www.google.com/maps?q=25.00044,55.0001');
  const details = node.querySelector('.delivery-details');
  expect(details.textContent).toContain('Phone GPS fix time30 Nov 2026 · 23:59:52.125');
  expect(details.textContent).toContain('Camera capture1 Dec 2026 · 00:00:07');
  expect(details.textContent).toContain('Server receipt1 Dec 2026 · 00:00:15');
});

test.each([
  ['missing receipt', null],
  ['invalid zero accuracy', { observedAt: dates.completedAt, accuracyMetres: 0 }],
  ['missing fix clock', { accuracyMetres: 17 }],
])('a phone location with %s still maps a zero distance without claiming accuracy', async (_, phoneGpsFix) => {
  await renderEvidence({ proof: { location: row.gpsLocation }, phoneGpsFix });
  expect(node.querySelector('[aria-label="Address and driver"]').textContent).toContain('0 m from address pin · Accuracy unavailable');
  expect(node.querySelector('.delivery-details').textContent).toContain('Phone GPS fix timeNot recorded');
});

test('missing phone coordinates cannot produce a distance, accuracy, map link or fix clock', async () => {
  await renderEvidence({ proof: { location: { lat: null, lng: 55 } }, phoneGpsFix: { observedAt: dates.completedAt, accuracyMetres: 9 } });
  const facts = node.querySelector('[aria-label="Address and driver"]');
  expect(facts.textContent).toContain('Phone GPSNot recorded');
  expect(facts.querySelector('a')).toBeNull();
  expect(node.textContent).not.toMatch(/Reported accuracy|Phone GPS fix time/);
});

test('without an address pin the saved phone fix still has a map, time and reported accuracy', async () => {
  const delivery = { ...row, gpsLocation: null };
  await renderEvidence({ proof: { location: row.gpsLocation }, phoneGpsFix: { observedAt: dates.completedAt, accuracyMetres: .06 } }, delivery);
  const facts = node.querySelector('[aria-label="Address and driver"]');
  expect(facts.textContent).toContain('Address pin unavailable · Reported accuracy <0.1 m');
  expect(facts.querySelector('a')).not.toBeNull();
  expect(node.querySelector('.delivery-details').textContent).toContain('Phone GPS fix time1 Dec 2026 · 00:28:37');
});

const nightVisit = { arrivedAt: '2026-11-30T19:55:07Z', departedAt: '2026-11-30T20:04:12Z' };
test.each([
  ['inside_window', 'truckoom_alerts', 'Truckoom alerts', 'Arrival', 'Departure'],
  ['outside_window', 'truckoom_alerts', 'Truckoom alerts', 'Arrival', 'Departure'],
  ['gps_visit_observed', 'truckoom_gps_samples', 'Truckoom GPS samples', 'Estimated arrival', 'Estimated departure'],
])('shows the saved %s visit across Dubai midnight with its precision and source', async (status, evidenceSource, sourceLabel, arrival, departure) => {
  await renderEvidence({ trackerVisit: { status, evidenceSource, ...nightVisit } });
  const summary = node.querySelector('[aria-label="Vehicle GPS"]');
  expect(summary.querySelector('h3').textContent).toBe('Vehicle GPS');
  expect(summary.textContent).toContain(arrival + '30 Nov 2026 · 23:55:07');
  expect(summary.textContent).toContain(departure + '1 Dec 2026 · 00:04:12');
  expect(summary.textContent).not.toContain('Truckoom');
  expect(node.querySelector('.delivery-details').textContent).toContain(sourceLabel);
});

test.each([
  ['pending_exit', 'truckoom_alerts', 'Waiting for tracker departure', true],
  ['incomplete_events', 'truckoom_alerts', 'Tracker evidence incomplete or conflicting', false],
  ['tracker_error', 'truckoom_alerts', 'Tracker data unavailable', false],
  ['assignment_unverified', 'truckoom_alerts', 'Historical vehicle assignment unconfirmed', false],
  ['no_tracker', 'truckoom_alerts', 'Tracker not linked to this delivery', false],
  ['uploaded_photo', 'truckoom_alerts', 'File upload has no verified capture time', false],
  ['missing_photo_time', 'truckoom_alerts', 'Camera capture time unverified', false],
  ['gps_window_review', 'truckoom_gps_samples', 'Vehicle outside the saved radius at photo capture', false],
])('retained visit timestamps cannot turn %s into a completed vehicle visit', async (status, evidenceSource, verdict, expectArrival) => {
  await renderEvidence({ trackerVisit: { ...nightVisit, status, evidenceSource, gpsMethod: 'gps-observations-v2' } });
  const summary = node.querySelector('[aria-label="Vehicle GPS"]');
  expect(summary.textContent).toContain(verdict);
  expect(summary.textContent.includes('23:55:07')).toBe(expectArrival);
  expect(summary.textContent).not.toMatch(/00:04:12|Departure|Estimated departure/);
});

test('an observed sampled arrival can stand alone when a departure has not been observed', async () => {
  await renderEvidence({ trackerVisit: { status: 'gps_visit_observed', evidenceSource: 'truckoom_gps_samples', arrivedAt: dates.completedAt } });
  const summary = node.querySelector('[aria-label="Vehicle GPS"]');
  expect(summary.textContent).toContain('Estimated arrival00:28:37');
  expect(summary.textContent).not.toMatch(/departure/i);
});

test.each([
  ['inside_window', undefined, ['Arrival', 'Departure']],
  ['gps_visit_observed', undefined, ['Estimated arrival', 'Estimated departure']],
  ['inside_window', 'truckoom_gps_samples', []],
  ['gps_visit_observed', 'truckoom_alerts', []],
])('a saved %s verdict with source %s displays only supported clocks', async (status, evidenceSource, labels) => {
  await renderEvidence({ trackerVisit: { ...nightVisit, status, evidenceSource } });
  const summary = node.querySelector('[aria-label="Vehicle GPS"]');
  expect([...summary.querySelectorAll('dt')].map(label => label.textContent)).toEqual(labels);
  if (!evidenceSource) expect(node.querySelector('.delivery-details').textContent).not.toContain('Truckoom');
});

test('uses read-only evidence and compact Dubai time, preserving photos, map, conflict and notes', async () => {
  api.get.mockResolvedValue(response(row._id, {
    events: [completed, assigned], pageInfo: { total: 2, nextCursor: null },
    currentEvidence: { updatedAt: dates.updatedAt,
      proof: { photoUrl: 'https://example.invalid/one.jpg', images: ['https://example.invalid/two.jpg'],
        photoCapturedAt: dates.completedAt, receivedAt: '2026-11-30T20:28:40Z', photoSource: 'camera',
        location: { lat: 25.001, lng: 55.0001 } },
      trackerVisit: { status: 'no_tracker' },
    },
  }));
  await render();
  expect(api.get).toHaveBeenCalledTimes(1);
  expect(api.get).toHaveBeenCalledWith('/deliveries/fixture-row/history', expect.objectContaining({
    signal: expect.any(Object),
  }));
  expect(node.querySelector('.delivery-header').textContent).not.toMatch(/Matter|Dubai|^Delivery$/);
  const timing = node.querySelector('.delivery-timing').textContent;
  expect(timing).toMatch(/03:00–06:00.*00:28.*2 h 31 min/);
  expect(node.querySelector('.delivery-photo-times').textContent).toBe('Primary photo taken00:28:37Received00:28:40');
  expect(node.querySelector('.delivery-history-panel').textContent).toMatch(/2 events.*1 Dec.*Marked delivered.*30 Nov.*Assigned to Driver Example/);
  expect(node.textContent).toContain('By Dispatcher Example');
  expect(node.textContent).toContain('Keep the insulated bag');
  expect(node.textContent).not.toContain('Status updated to delivered');
  expect(node.textContent).toContain('Saved area: Abu Dhabi · Address says Dubai');
  expect(node.textContent).toContain('Tracker not linked to this delivery');
  expect(node.querySelector('a[href="/deliveries/fixture-row"]').textContent).toBe('Open full page');
  expect(node.querySelector('a[href="https://www.google.com/maps?q=25.001,55.0001"]').textContent).toBe('View map');
  await act(async () => node.querySelector('[aria-label="Enlarge delivery photo 2"]').click());
  expect(node.querySelector('dialog.delivery-lightbox img').src).toBe('https://example.invalid/two.jpg');
  expect(node.querySelector('dialog.delivery-lightbox a').href).toBe('https://example.invalid/two.jpg');
  await act(async () => node.querySelector('dialog.delivery-lightbox button').click());
  expect(node.querySelector('dialog.delivery-lightbox')).toBeNull();
});

test('loads older pages and does not suppress distinct same-minute events', async () => {
  api.get.mockResolvedValueOnce(response(row._id, {
    events: [completed, assigned], pageInfo: { total: 4, nextCursor: 'page-2' },
  })).mockResolvedValueOnce(response(row._id, {
    events: [{ ...assigned, id: 'timeline:assign-again' }, addressEdit], pageInfo: { total: 4, nextCursor: null },
  }));
  await render();
  const button = Array.from(node.querySelectorAll('button')).find(control => control.textContent === 'Load more history');
  await act(async () => button.click());
  expect(api.get.mock.calls[1][1].params.cursor).toBe('page-2');
  expect(node.querySelector('.delivery-history-panel').textContent).toContain('4 events');
  expect(node.querySelectorAll('.delivery-history-event')).toHaveLength(4);
  expect(node.textContent.match(/Assigned to Driver Example/g)).toHaveLength(2);
  expect(node.textContent).toContain('Delivery edited');
  expect(node.textContent).not.toContain('Load more history');
});

test('keeps the previous history page when the next page has a different revision', async () => {
  api.get.mockResolvedValueOnce(response(row._id, {
    events: [completed, assigned], pageInfo: { total: 3, nextCursor: 'page-2' },
  })).mockResolvedValueOnce(response(row._id, {
    revision: 'changed-revision', events: [addressEdit], pageInfo: { total: 3, nextCursor: null },
  }));
  await render();
  const button = Array.from(node.querySelectorAll('button')).find(control => control.textContent === 'Load more history');
  await act(async () => button.click());
  expect(node.querySelectorAll('.delivery-history-event')).toHaveLength(2);
  expect(node.textContent).not.toContain('Delivery edited');
  expect(node.textContent).toContain('More history could not be retrieved');
});

test('distinguishes read errors, incomplete reads and empty history', async () => {
  api.get.mockRejectedValueOnce(new Error('Network'))
    .mockResolvedValueOnce(response(row._id, { coverage: { timeline: 'complete', deliveryChanges: 'error' },
      pageInfo: { total: null, nextCursor: null } }))
    .mockResolvedValueOnce(response(row._id));
  await render();
  expect(node.textContent).toContain('History could not be retrieved');
  expect(node.textContent).not.toContain('No history recorded');
  const retry = () => Array.from(node.querySelectorAll('button')).find(button => button.textContent === 'Retry').click();
  await act(async () => retry());
  expect(node.textContent).toContain('Some history could not be retrieved');
  expect(node.textContent).not.toContain('No history recorded');
  await act(async () => retry());
  expect(node.textContent).toContain('No history recorded');
});

test('aborts obsolete reads and never presents another delivery’s evidence', async () => {
  let resolveOld;
  api.get.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
    .mockResolvedValueOnce(response('different-record', {
      events: [{ ...assigned, notes: 'Wrong-delivery note' }],
      currentEvidence: { proof: { photoUrl: 'https://example.invalid/wrong.jpg' } },
    }));
  await render();
  const oldSignal = api.get.mock.calls[0][1].signal;
  await render({ ...row, _id: 'new-row', customerName: 'Second Sample' });
  expect(oldSignal.aborted).toBe(true);
  await act(async () => resolveOld(response(row._id, { events: [assigned] })));
  expect(node.textContent).toContain('Second Sample');
  expect(node.textContent).toContain('History could not be retrieved');
  expect(node.textContent).not.toMatch(/Wrong-delivery note|Keep the insulated bag|Sample Customer/);
  expect(node.querySelector('.delivery-gallery')).toBeNull();
});

test('newer saved evidence can withdraw an old photo and qualify a trackerless vehicle', async () => {
  const oldRow = { ...row, updatedAt: '2026-12-01T03:00:00Z', proof: { photoUrl: 'https://example.invalid/old.jpg' } };
  api.get.mockResolvedValue(response(row._id, {
    currentEvidence: { updatedAt: dates.updatedAt, proof: null,
      trackerVisit: { status: 'no_tracker', assignmentEvidence: 'dated_untracked', checkedAt: dates.updatedAt } },
  }));
  await render(oldRow);
  expect(node.textContent).toContain('Vehicle confirmed without a tracker');
  expect(node.querySelector('.delivery-gallery')).toBeNull();
  expect(node.querySelector('details').textContent).toMatch(/Last tracker check2 Dec 2026 · 06:00:00/);
});

test('quietly refreshes read-only evidence without discarding same-revision history pages', async () => {
  jest.useFakeTimers();
  try {
    const firstPage = { events: [completed, assigned], pageInfo: { total: 3, nextCursor: 'page-2' } };
    api.get.mockResolvedValueOnce(response(row._id, firstPage))
      .mockResolvedValueOnce(response(row._id, {
        events: [addressEdit], pageInfo: { total: 3, nextCursor: null },
      })).mockResolvedValueOnce(response(row._id, {
        ...firstPage,
        currentEvidence: { updatedAt: '2026-12-03T02:00:00Z', proof: null,
          trackerVisit: { status: 'assignment_unverified' },
          delivery: { ...row, address: 'New sample address, Dubai', scheduledTime: '2026-12-01T05:30:00Z' },
        },
      }));
    await render();
    const more = [...node.querySelectorAll('button')].find(button => button.textContent === 'Load more history');
    await act(async () => more.click());
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(api.get).toHaveBeenCalledTimes(3);
    expect(node.querySelectorAll('.delivery-history-event')).toHaveLength(3);
    expect(node.textContent).toContain('New sample address, Dubai');
    expect(node.textContent).toContain('06:30–09:30');
    expect(node.textContent).toContain('Historical vehicle assignment unconfirmed');
    expect(node.textContent).not.toContain('Load more history');
  } finally {
    jest.useRealTimers();
  }
});

test('preserves proof notes while leaving a collection photo without a capture clock', async () => {
  const collection = {
    ...row, type: 'Collection', status: 'collected',
    collectionDetails: { collectedPhotoUrl: 'https://example.invalid/collection.jpg' },
  };
  api.get.mockResolvedValue(response(row._id, {
    currentEvidence: { updatedAt: dates.updatedAt, delivery: collection,
      proof: { notes: 'Returned an insulated bag', photoCapturedAt: dates.completedAt },
    },
  }));
  await render(collection);
  expect(node.querySelector('.delivery-photos img').src).toBe('https://example.invalid/collection.jpg');
  expect(node.querySelector('.delivery-photos').textContent).toContain('Returned an insulated bag');
  expect(node.querySelector('.delivery-photo-times').textContent).toBe('CaptureNot recorded');
});

test('keeps absolute originals and resolves relative photos against a prefixed API mount', async () => {
  api.defaults.baseURL = '/proxy/api';
  const externalPhoto = 'https://example.invalid/primary.jpg?receipt=example';
  api.get.mockResolvedValue(response(row._id, {
    currentEvidence: { updatedAt: dates.updatedAt, proof: { photoUrl: externalPhoto, images: ['uploads/other.jpg'] } },
  }));
  await render();
  const images = Array.from(node.querySelectorAll('.delivery-gallery img'));
  expect(images.map(image => image.src)).toEqual([externalPhoto, window.location.origin + '/proxy/uploads/other.jpg']);
  await act(async () => node.querySelector('[aria-label="Enlarge delivery photo 1"]').click());
  expect(node.querySelector('dialog.delivery-lightbox a').href).toBe(externalPhoto);
});

test('opens a legacy multipart filename from the API uploads mount', async () => {
  api.defaults.baseURL = 'https://fixture-api.example/api';
  api.get.mockResolvedValue(response(row._id, {
    currentEvidence: { updatedAt: dates.updatedAt, proof: { photoUrl: 'proofImages-fixture.jpg' } },
  }));
  await render();
  expect(node.querySelector('.delivery-gallery img').src).toBe('https://fixture-api.example/uploads/proofImages-fixture.jpg');
});

test('separates an independent collection photo from primary proof clocks and upload evidence', async () => {
  const collection = {
    ...row, type: 'Collection', status: 'collected',
    collectionDetails: { collectedPhotoUrl: 'https://example.invalid/collection.jpg' },
  };
  api.get.mockResolvedValue(response(row._id, {
    currentEvidence: { updatedAt: dates.updatedAt, delivery: collection,
      proof: { photoUrl: 'https://example.invalid/primary.jpg', photoSource: 'upload',
        photoCapturedAt: dates.completedAt, receivedAt: '2026-11-30T20:28:40Z' } },
  }));
  await render(collection);
  expect(node.querySelectorAll('.delivery-gallery img')).toHaveLength(2);
  expect(node.querySelector('.delivery-photo-times').textContent).toBe('Primary photo capture reported00:28:37Received00:28:40');
  expect(node.querySelector('details').textContent).toMatch(/Capture reported1 Dec 2026 · 00:28:37Server receipt1 Dec 2026 · 00:28:40Photo sourceFile upload/);
  expect(node.querySelector('details').textContent).not.toContain('Camera capture');
});

test('labels an emirate supplied only by the structured address city', async () => {
  api.get.mockResolvedValue(response(row._id));
  await render({ ...row, address: 'Sample Building', addressDetails: { city: 'Dubai' } });
  expect(node.querySelector('.delivery-main-facts').textContent).toContain('Saved area: Abu Dhabi · Address city: Dubai');
  expect(node.querySelector('.delivery-main-facts').textContent).not.toContain('Address says Dubai');
});

test('an older API without the history endpoint leaves row evidence available and retries only the history read', async () => {
  const legacy = { ...row, proof: { photoUrl: '/uploads/old-photo.jpg', location: row.gpsLocation },
    phoneGpsFix: { observedAt: dates.completedAt, accuracyMetres: 15 } };
  const original = JSON.parse(JSON.stringify(legacy));
  api.get.mockRejectedValueOnce({ response: { status: 404 } }).mockResolvedValueOnce(response(row._id, {
    events: [completed], pageInfo: { total: 1, nextCursor: null },
    currentEvidence: { delivery: legacy, proof: legacy.proof, updatedAt: legacy.updatedAt },
  }));
  await render(legacy);
  expect(node.textContent).toContain('History unavailable for this delivery.');
  expect(node.textContent).toContain('Accuracy unavailable');
  expect(node.textContent).not.toContain('No history recorded');
  expect(node.querySelector('.delivery-gallery img').src).toBe(window.location.origin + '/uploads/old-photo.jpg');
  const retry = [...node.querySelectorAll('button')].find(button => button.textContent === 'Retry');
  await act(async () => retry.click());
  expect(node.querySelectorAll('.delivery-history-event')).toHaveLength(1);
  expect(node.textContent).not.toContain('History unavailable');
  expect(api.get.mock.calls.map(([url]) => url)).toEqual(['/deliveries/fixture-row/history', '/deliveries/fixture-row/history']);
  expect(legacy).toEqual(original);
});

test('a legacy HTML response is a retrieval error rather than an empty event set', async () => {
  api.get.mockResolvedValue({ data: '<html>Fixture app</html>' });
  await render();
  expect(node.textContent).toContain('History could not be retrieved.');
  expect(node.textContent).not.toContain('No history recorded.');
  expect(node.querySelector('.delivery-header').textContent).toContain(row.customerName);
});

test('a temporary refresh failure retains saved evidence, but loss of access clears previously retrieved history', async () => {
  jest.useFakeTimers();
  try {
    api.get.mockResolvedValueOnce(response(row._id, {
      events: [assigned], pageInfo: { total: 1, nextCursor: null },
      currentEvidence: { delivery: row, updatedAt: dates.updatedAt, proof: { photoUrl: '/uploads/from-reader.jpg', location: row.gpsLocation },
        phoneGpsFix: { observedAt: dates.completedAt, accuracyMetres: 12 } },
    })).mockRejectedValueOnce(new Error('Temporary outage'))
      .mockRejectedValueOnce({ response: { status: 403 } });
    await render();
    expect(node.textContent).toContain('Reported accuracy 12 m');
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(node.textContent).toContain('Showing last saved evidence.');
    expect(node.textContent).toContain('Accuracy unavailable');
    expect(node.textContent).toContain('Keep the insulated bag');
    expect(node.querySelector('.delivery-gallery img').src).toContain('/uploads/from-reader.jpg');
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(node.textContent).toContain('History unavailable for this delivery.');
    expect(node.textContent).not.toContain('Keep the insulated bag');
    expect(node.querySelector('.delivery-gallery img')).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

test.each(['2026-12-01T01:00:00Z', null])('a history snapshot at %s cannot replace a row with a known later revision', async updatedAt => {
  const newer = { ...row, proof: { photoUrl: '/uploads/newer.jpg', location: row.gpsLocation } };
  api.get.mockResolvedValue(response(row._id, {
    currentEvidence: { updatedAt, delivery: { ...row, customerName: 'Earlier name' }, proof: { photoUrl: '/uploads/earlier.jpg' },
      phoneGpsFix: { observedAt: dates.completedAt, accuracyMetres: 12 } },
  }));
  await render(newer);
  expect(node.querySelector('.delivery-header h2').textContent).toBe(newer.customerName);
  expect(node.querySelector('.delivery-gallery img').src).toContain('/uploads/newer.jpg');
  expect(node.textContent).toContain('Accuracy unavailable');
});

test('a new page without a current snapshot retains previously read proof and withdraws its fix metadata', async () => {
  api.get.mockResolvedValueOnce(response(row._id, {
    events: [completed], pageInfo: { total: 2, nextCursor: 'earlier' },
    currentEvidence: { delivery: row, updatedAt: dates.updatedAt,
      proof: { location: row.gpsLocation, photoUrl: '/uploads/retained.jpg' }, phoneGpsFix: { observedAt: dates.completedAt, accuracyMetres: 16.7 } },
  })).mockResolvedValueOnce(response(row._id, {
    events: [assigned], pageInfo: { total: 2, nextCursor: null }, currentEvidence: null,
  }));
  await render();
  expect(node.textContent).toContain('Reported accuracy 16.7 m');
  const more = [...node.querySelectorAll('button')].find(button => button.textContent === 'Load more history');
  await act(async () => more.click());
  expect(node.querySelector('.delivery-gallery img').src).toContain('/uploads/retained.jpg');
  expect(node.textContent).toContain('0 m from address pin · Accuracy unavailable');
  expect(node.querySelector('.delivery-details').textContent).toContain('Phone GPS fix timeNot recorded');
});

test('missing saved timeline coverage does not masquerade as an empty or failed read', async () => {
  api.get.mockResolvedValue(response(row._id, {
    events: [addressEdit], coverage: { timeline: 'unavailable', deliveryChanges: 'complete' },
    pageInfo: { total: null, nextCursor: null },
  }));
  await render();
  expect(node.textContent).toContain('No saved delivery timeline is available.');
  expect(node.textContent).toContain('Delivery edited');
  expect(node.textContent).not.toMatch(/No history recorded|could not be retrieved/);
});

test.each(['desktop', 'mobile'])('the %s full-page history distinguishes an unavailable timeline from an empty one', async variant => {
  const history = { status: 'ready', events: [], coverage: { timeline: 'unavailable' }, pageInfo: { total: null } };
  await act(async () => root.render(<DeliveryHistory variant={variant} history={history} />));
  expect(node.textContent).toContain('No saved delivery timeline is available.');
  expect(node.textContent).not.toContain('No history recorded.');

  await act(async () => root.render(<DeliveryHistory variant={variant}
    history={{ ...history, coverage: { timeline: 'complete' }, pageInfo: { total: 0 } }} />));
  expect(node.textContent).toContain('No history recorded.');
  expect(node.textContent).not.toContain('No saved delivery timeline is available.');
});

function FullPageHistoryPanel() {
  const history = useDeliveryHistory(row);
  return <><DeliveryHistory history={history} /><output>{history.proof?.photoUrl}</output></>;
}

test.each(['popup', 'full page'])('the %s refuses obsolete workers and can retry after activation', async surface => {
  const originalWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
  const originalChannel = global.MessageChannel;
  jest.useFakeTimers();
  global.MessageChannel = class {
    constructor() {
      this.port1 = { close: () => {} };
      this.port2 = { postMessage: data => this.port1.onmessage({ data }), close: () => {} };
    }
  };
  const worker = { controller: { postMessage: jest.fn() } };
  Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true });
  try {
    if (surface === 'popup') await render();
    else await act(async () => root.render(<FullPageHistoryPanel />));
    await act(async () => jest.advanceTimersByTime(1200));
    expect(api.get).not.toHaveBeenCalled();
    expect(node.textContent).toContain('History is waiting for this tab’s service worker to update.');
    worker.controller = { postMessage: (message, [port]) => {
      expect(message.type).toBe('DELIVERY_HISTORY_NETWORK_ONLY');
      port.postMessage('delivery-history-v1');
      port.close();
    } };
    api.get.mockResolvedValue(response(row._id, { events: [completed], pageInfo: { total: 1, nextCursor: null } }));
    const retry = [...node.querySelectorAll('button')].find(button => button.textContent === 'Retry');
    await act(async () => retry.click());
    expect(node.textContent).toContain('Marked delivered');
    if (surface === 'full page') await act(async () => jest.advanceTimersByTime(65_000));
    expect(api.get).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
    global.MessageChannel = originalChannel;
    if (originalWorker) Object.defineProperty(navigator, 'serviceWorker', originalWorker);
    else delete navigator.serviceWorker;
  }
});

test('the popup discards in-flight history if the controlling worker changes', async () => {
  const originalWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
  const worker = { controller: null, getRegistration: async () => undefined };
  Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true });
  try {
    let finishRequest;
    api.get.mockImplementation(() => new Promise(resolve => { finishRequest = resolve; }));
    await render();
    expect(api.get).toHaveBeenCalledTimes(1);
    worker.controller = {};
    await act(async () => finishRequest(response(row._id, { events: [assigned] })));
    expect(node.textContent).toContain('History is waiting for this tab’s service worker to update.');
    expect(node.textContent).not.toContain('Keep the insulated bag');
  } finally {
    if (originalWorker) Object.defineProperty(navigator, 'serviceWorker', originalWorker);
    else delete navigator.serviceWorker;
  }
});

function FullPageHistory({ delivery }) {
  const history = useDeliveryHistory(delivery);
  return <span>{history.status} {history.currentDelivery?.customerName}</span>;
}

test('shared history waits for the full-page delivery and clears evidence when it is removed', async () => {
  await act(async () => root.render(<FullPageHistory delivery={null} />));
  expect(api.get).not.toHaveBeenCalled();
  expect(node.textContent).toBe('loading ');

  api.get.mockResolvedValue(response(row._id));
  await act(async () => root.render(<FullPageHistory delivery={row} />));
  expect(node.textContent).toBe('ready Sample Customer');

  await act(async () => root.render(<FullPageHistory delivery={null} />));
  expect(node.textContent).toBe('loading ');
  expect(api.get).toHaveBeenCalledTimes(1);
});

test.each([401, 403, 404])('full-page pagination clears prior evidence and events after HTTP %i', async status => {
  api.get.mockResolvedValueOnce(response(row._id, {
    events: [assigned], pageInfo: { total: 2, nextCursor: 'earlier' },
    currentEvidence: { updatedAt: row.updatedAt, delivery: row, proof: { photoUrl: '/uploads/fixture-private.jpg' } },
  })).mockRejectedValueOnce({ response: { status } });
  await act(async () => root.render(<FullPageHistoryPanel />));
  expect(node.textContent).toContain('Keep the insulated bag');
  expect(node.textContent).toContain('/uploads/fixture-private.jpg');
  expect(node.textContent).toContain('2 events');
  const more = [...node.querySelectorAll('button')].find(button => button.textContent === 'Load more history');
  await act(async () => more.click());
  expect(node.textContent).toContain('History unavailable for this delivery.');
  expect(node.textContent).not.toMatch(/Keep the insulated bag|fixture-private|2 events|Load more history/);
});


test.each([
  ['camera', '/uploads/attempt.jpg', 'Driver device camera', 'Taken'],
  ['upload', '/uploads/attempt.jpg', 'File upload', 'Capture reported'],
  ['camera', '/uploads/other.jpg', 'Not recorded', 'Capture'],
])('no-bag queue opens the original door photo with only its own %s clocks (%s)', async (photoSource, primary, sourceLabel, captureLabel) => {
  const photoUrl = '/uploads/attempt.jpg';
  const visit = {
    ...row, attemptDate: '2026-12-01', collectionDetails: { collectedPhotoUrl: photoUrl },
    proof: { images: [primary, photoUrl], photoSource,
      photoCapturedAt: '2026-11-30T20:00:07Z', receivedAt: '2026-12-01T03:18:21Z' },
  };
  await act(async () => root.render(<NoBagsTable rows={[visit]} />));
  await act(async () => node.querySelector('[aria-label="View door photo for Sample Customer"]').click());
  const facts = node.querySelector('.delivery-photo-times');
  expect(facts.textContent).toContain('Photo source' + sourceLabel);
  if (primary === photoUrl) {
    expect(facts.textContent).toContain(captureLabel + '1 Dec 2026 · 00:00:07');
    expect(facts.textContent).toContain('Received1 Dec 2026 · 07:18:21');
  } else {
    expect(facts.textContent).toContain('CaptureNot recorded');
    expect(facts.textContent).not.toContain('07:18:21');
    expect(facts.textContent).not.toContain('00:00:07');
  }
});
