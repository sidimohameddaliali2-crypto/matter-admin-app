import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import DeliveryDetailModal from './DeliveryDetailModal';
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
  const legacy = { ...row, proof: { photoUrl: '/uploads/old-photo.jpg' } };
  const original = JSON.parse(JSON.stringify(legacy));
  api.get.mockRejectedValueOnce({ response: { status: 404 } }).mockResolvedValueOnce(response(row._id, {
    events: [completed], pageInfo: { total: 1, nextCursor: null },
    currentEvidence: { delivery: legacy, proof: legacy.proof, updatedAt: legacy.updatedAt },
  }));
  await render(legacy);
  expect(node.textContent).toContain('History unavailable for this delivery.');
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
      currentEvidence: { updatedAt: dates.updatedAt, proof: { photoUrl: '/uploads/from-reader.jpg' } },
    })).mockRejectedValueOnce(new Error('Temporary outage'))
      .mockRejectedValueOnce({ response: { status: 403 } });
    await render();
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(node.textContent).toContain('Showing last saved evidence.');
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
  const newer = { ...row, proof: { photoUrl: '/uploads/newer.jpg' } };
  api.get.mockResolvedValue(response(row._id, {
    currentEvidence: { updatedAt, delivery: { ...row, customerName: 'Earlier name' }, proof: { photoUrl: '/uploads/earlier.jpg' } },
  }));
  await render(newer);
  expect(node.querySelector('.delivery-header h2').textContent).toBe(newer.customerName);
  expect(node.querySelector('.delivery-gallery img').src).toContain('/uploads/newer.jpg');
});

test.each([
  ['2026-12-31T22:29:59.999', 'Early by', '22:29:59.999'],
  ['2026-12-31T22:30:00', 'On time', '22:30'],
  ['2027-01-01T01:30:00', 'On time', '01:30'],
  ['2027-01-01T01:30:00.001', 'Late by', '01:30:00.001'],
])('the overnight deadline classifies the recorded Dubai clock %s', async (completedAt, result, displayedClock) => {
  api.get.mockResolvedValue(response(row._id));
  await render({ ...row, scheduledTime: '2027-01-01T01:30:00', completedAt });
  const timing = node.querySelector('.delivery-timing');
  expect(timing.textContent).toContain('22:30–01:30');
  expect(timing.textContent).toContain('31 Dec 2026 to 1 Jan 2027');
  expect(timing.textContent).toContain(result);
  expect(timing.querySelectorAll('strong')[1].textContent).toBe(displayedClock);
  if (result !== 'On time') expect(timing.textContent).toContain('Less than 1 min');
});

test('dismissal returns focus from the photo to its thumbnail and from the popup to the list opener', async () => {
  const opener = document.createElement('button');
  document.body.appendChild(opener);
  try {
    opener.focus();
    api.get.mockResolvedValue(response(row._id, {
      currentEvidence: { updatedAt: dates.updatedAt, proof: { photoUrl: '/uploads/fixture.jpg' } },
    }));
    await render();
    expect(document.activeElement.getAttribute('aria-label')).toBe('Close delivery details');
    const thumbnail = node.querySelector('[aria-label="Enlarge delivery photo 1"]');
    thumbnail.focus();
    await act(async () => thumbnail.click());
    expect(document.activeElement.textContent).toBe('Close photo');
    await act(async () => node.querySelector('.delivery-lightbox').dispatchEvent(new Event('cancel', { cancelable: true })));
    expect(node.querySelector('.delivery-lightbox')).toBeNull();
    expect(document.activeElement).toBe(thumbnail);
    await act(async () => node.querySelector('.delivery-detail').dispatchEvent(new Event('cancel', { cancelable: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
    await render(null);
    expect(document.activeElement).toBe(opener);
  } finally {
    opener.remove();
  }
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

test('the popup never asks an obsolete worker for cached staff history and can retry after activation', async () => {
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
    await render();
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
    expect(node.querySelectorAll('.delivery-history-event')).toHaveLength(1);
    expect(api.get).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
    global.MessageChannel = originalChannel;
    if (originalWorker) Object.defineProperty(navigator, 'serviceWorker', originalWorker);
    else delete navigator.serviceWorker;
  }
});
