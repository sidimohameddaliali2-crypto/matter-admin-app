import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Collections from './Collections';
import api from '../utils/api';

jest.mock('../utils/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() } }));
jest.mock('react-router-dom', () => ({ Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock('date-fns/locale', () => jest.requireActual('date-fns/locale.cjs'));
jest.mock('react-day-picker/dist/style.css', () => ({}), { virtual: true });
const mockSocket = { connected: true, on: jest.fn(), off: jest.fn() };
jest.mock('../contexts/SocketContext', () => ({ useSocket: () => ({ socket: mockSocket }) }));
let container, root;
beforeEach(async () => {
  localStorage.setItem('user', JSON.stringify({ _id: '507f1f77bcf86cd799439099', role: 'dispatcher', permissions: { deliveries: true } }));
  jest.useFakeTimers('modern');
  jest.setSystemTime(new Date('2026-11-24T08:00:00Z'));
  global.IS_REACT_ACT_ENVIRONMENT = true;
  api.get.mockResolvedValue({ data: { data: [], total: 0, pages: 0 } });
  api.post.mockResolvedValue({ data: { success: true } });
  container = document.createElement('div'); document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root.render(<Collections />); });
  await click(button('Add pickup'));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); jest.clearAllMocks(); jest.useRealTimers(); });
const button = text => [...document.querySelectorAll('button')].find(element => element.textContent.trim() === text);
async function click(element) { await act(async () => { element.click(); }); }
async function change(selector, value) {
  await act(async () => {
    const element = document.querySelector(selector);
    const prototype = element.tagName === 'SELECT' ? HTMLSelectElement.prototype : element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
async function chooseFriday() {
  await click(document.querySelector('#collection-date'));
  await click(document.querySelector('[data-day="2026-11-27"] button'));
  expect(document.querySelector('#collection-time')).toBeNull();
}
async function pickSara(attributes = {}) {
  const customer = { customerId: 'C001', firstName: 'Sara', lastName: 'Ahmed', phone: '+971500000001', address: 'Al Quoz, Dubai', gpsLocation: { address: 'Al Quoz, Dubai', lat: 25, lng: 55 }, ...attributes };
  api.get.mockImplementation(url => Promise.resolve({ data: { data: url === '/customers' ? [customer] : [], total: 0, pages: 0 } }));
  await change('#collection-customer', 'Sara');
  await act(async () => { jest.advanceTimersByTime(300); });
  await click(document.querySelector('.collection-results button'));
}
test('selected directory customer and date create a pickup with the matching saved address and coordinates', async () => {
  await pickSara();
  expect(document.querySelector('[role="dialog"]').textContent).toContain('C001 · +971500000001 · Al Quoz, Dubai');
  await chooseFriday();
  await click(button('Save pickup'));
  expect(api.post).toHaveBeenCalledWith('/collections', expect.objectContaining({ customerSource: 'internal', customerId: 'C001', customerName: 'Sara Ahmed', address: 'Al Quoz, Dubai', phone: '+971500000001', latitude: 25, longitude: 55, collectionDate: '2026-11-27', expectedQuantity: null, refundRequestedAfterCollection: false }));
});
test('editing the query clears the selected customer before submission', async () => {
  await pickSara();
  await chooseFriday();
  await change('#collection-customer', 'Someone else');
  expect(document.querySelector('[role="dialog"]').textContent).not.toContain('Al Quoz, Dubai');
  expect(button('Save pickup').disabled).toBe(true);
});
test('a customer without a saved address cannot be scheduled', async () => {
  await pickSara({ address: '' });
  await chooseFriday();
  expect(document.querySelector('[role="dialog"]').textContent).toContain('Add an address');
  expect(button('Save pickup').disabled).toBe(true);
});
test('calendar shades Tuesday, Friday and Saturday and still allows other days from today', async () => {
  await click(document.querySelector('#collection-date'));
  expect(document.querySelector('[data-day="2026-11-23"] button').disabled).toBe(true);
  for (const date of ['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']) {
    expect(document.querySelector(`[data-day="${date}"] button`).disabled).toBe(false);
  }
  for (const date of ['2026-11-24', '2026-11-27', '2026-11-28']) expect(document.querySelector(`[data-day="${date}"]`).classList.contains('usual-day')).toBe(true);
  expect(document.querySelector('[data-day="2026-11-25"]').classList.contains('usual-day')).toBe(false);
});
test('an emergency pickup on a non-usual day needs a reason and goes straight to the chosen driver', async () => {
  await act(async () => root.unmount());
  api.get.mockImplementation(url => Promise.resolve({ data: url === '/collections/people' ? { drivers: [{ _id: 'driver-1', name: 'Driver One' }], owners: [] } : { data: [], total: 0, pages: 0 } }));
  root = createRoot(container);
  await act(async () => { root.render(<Collections />); });
  await click(button('Add pickup'));
  await pickSara();
  await click(document.querySelector('#collection-date'));
  await click(document.querySelector('[data-day="2026-11-25"] button'));
  expect(button('Save pickup').disabled).toBe(true);
  await change('#collection-off-schedule-reason', 'Bags piling up, customer called');
  await change('#collection-new-driver', 'driver-1');
  api.post.mockResolvedValueOnce({ data: { success: true, data: { _id: 'new-collection', updatedAt: '2026-11-24T08:01:00Z' } } });
  api.patch.mockResolvedValueOnce({ data: { success: true } });
  await act(async () => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  const [url, body] = api.post.mock.calls[0];
  expect(url).toBe('/collections');
  expect(body).toEqual(expect.objectContaining({ collectionDate: '2026-11-25', offScheduleReason: 'Bags piling up, customer called' }));
  expect(body.driverId).toBeUndefined();
  expect(api.patch).toHaveBeenCalledWith('/deliveries/assign-driver', expect.objectContaining({ deliveryIds: ['new-collection'], driverId: 'driver-1', expectedUpdatedAt: '2026-11-24T08:01:00Z' }));
  expect(container.textContent).toContain('Pickup added and sent to the driver.');
});
test('the pickup-day strip shows counts per day and selects a day', async () => {
  await act(async () => root.unmount());
  api.get.mockImplementation(url => Promise.resolve({ data: url === '/collections/calendar'
    ? { data: [{ date: '2026-11-24', usual: true, booked: 5, completed: 0, inProgress: 3, needDriver: 2, followUp: 0 }, { date: '2026-11-25', usual: false, booked: 1, completed: 0, inProgress: 1, needDriver: 0, followUp: 0 }] }
    : { data: [], total: 0, pages: 0 } }));
  root = createRoot(container);
  await act(async () => { root.render(<Collections />); });
  expect(api.get).toHaveBeenCalledWith('/collections/calendar', { params: { from: '2026-11-23', to: '2026-12-06' } });
  const strip = document.querySelector('[aria-label="Pickup days"]');
  expect(strip.querySelector('[aria-label^="Tuesday 24 November"]').getAttribute('aria-label')).toContain('today, usual pickup day, 2 need a driver');
  expect(strip.querySelector('[aria-label^="Wednesday 25 November"]').getAttribute('aria-label')).toContain('extra pickup day');
  await click(strip.querySelector('[aria-label^="Wednesday 25 November"]'));
  expect(api.get).toHaveBeenCalledWith('/collections/summary', { params: { serviceDate: '2026-11-25' } });
});
test('the date dropdown shows pickup counts and keeps arrow-key navigation between days', async () => {
  await act(async () => root.unmount());
  api.get.mockImplementation(url => Promise.resolve({ data: url === '/collections/calendar'
    ? { data: [{ date: '2026-11-27', usual: true, booked: 7, completed: 0, inProgress: 7, needDriver: 0, followUp: 0, handled: 0 }] }
    : { data: [], total: 0, pages: 0 } }));
  root = createRoot(container);
  await act(async () => { root.render(<Collections />); });
  await click(document.querySelector('.date-filter > button'));
  expect(api.get).toHaveBeenCalledWith('/collections/calendar', { params: { from: '2026-11-01', to: '2026-11-30' } });
  const friday = document.querySelector('.day-calendar [data-day="2026-11-27"] button');
  expect(friday.querySelector('.day-count').textContent).toBe('7');
  expect(friday.getAttribute('aria-label')).toContain('7 with a driver');
  const start = document.querySelector('.day-calendar [data-day="2026-11-24"] button');
  await act(async () => { start.focus(); });
  await act(async () => { start.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
  expect(document.activeElement).toBe(document.querySelector('.day-calendar [data-day="2026-11-25"] button'));
});
test('the Refunds tab opens and the Add collection modal preserves its draft', async () => {
  await change('#collection-customer', 'Draft customer');
  await act(async () => { document.querySelector('[aria-label="Close add pickup"]').click(); jest.advanceTimersByTime(300); });
  await click(button('Refunds'));
  expect(container.textContent).toContain('Collection refunds');
  await click(button('Add pickup'));
  expect(document.querySelector('[role="dialog"]').getAttribute('aria-labelledby')).toBe('collection-modal-title');
  expect(document.querySelector('#collection-customer').value).toBe('Draft customer');
});

test('all pickups is the default and the history search and date presets reach the API', async () => {
  expect(api.get).toHaveBeenCalledWith('/collections', {params:expect.objectContaining({view:'booked',page:1})});
  await act(async () => { document.querySelector('[aria-label="Close add pickup"]').click(); jest.advanceTimersByTime(300); });
  await click(button('History'));
  await change('#collection-list-search', 'Sara');
  await act(async () => jest.advanceTimersByTime(300));
  await click(document.querySelector('.date-filter > button'));
  await click(button('This week'));
  expect(api.get).toHaveBeenCalledWith('/collections', {params:expect.objectContaining({view:'history',search:'Sara',dateFrom:'2026-11-23',dateTo:'2026-11-29',page:1})});
});
test('past collection dates are disabled and duplicates require an explicit review', async () => {
  await click(document.querySelector('#collection-date'));
  expect(document.querySelector('[data-day="2026-11-20"] button').disabled).toBe(true);
  await click(document.querySelector('[data-day="2026-11-27"] button'));
  await pickSara();
  api.post.mockRejectedValueOnce({response:{data:{code:'POSSIBLE_DUPLICATE',message:'Review existing request',duplicates:[{_id:'existing',customerName:'Sara',scheduledTime:'2026-11-26T20:00:00Z',status:'pending'}]}}});
  await act(async () => document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(document.querySelector('[aria-label="Possible duplicate requests"]').textContent).toContain('Review possible duplicates');
  expect(document.querySelector('a[href="/deliveries/existing"]')).not.toBeNull();
  expect(api.post).toHaveBeenCalledTimes(1);
});
test('older matching requests show a review warning without changing any records', async () => {
  await act(async () => { document.querySelector('[aria-label="Close add pickup"]').click(); jest.advanceTimersByTime(300); });
  api.get.mockImplementation(url => Promise.resolve({ data: url === '/collections' ? { data: [{ _id: 'one', customerName: 'Sara', address: 'Al Quoz', status: 'pending', scheduledTime: '2026-11-26T20:00:00Z', possibleDuplicateId: 'other' }], total: 1, pages: 1 } : { openCount: 1, pendingRefunds: 0, unassigned: 1, pastDate: 0 } }));
  await signalUpdate();
  expect(container.textContent).toContain('Possible duplicate request.');
  expect(container.querySelector('a[href="/deliveries/other"]').textContent).toBe('Review the other request');
  expect(api.post).not.toHaveBeenCalled();
});

 test('admin corrects refund intent using a reason without deleting the collection', async () => {
  await act(async () => document.querySelector('[aria-labelledby="collection-modal-title"] button[aria-label="Close add pickup"]').click());
  const row = { _id: 'collection-1', customerName: 'Angela', status: 'pending', scheduledTime: '2026-11-27T00:00:00+04:00', collectionRequest: { refundRequestedAfterCollection: true }, collectionRefund: { version: 2 } };
  api.get.mockImplementation(path => Promise.resolve({ data: path === '/collections' ? { data: [row], total: 1, pages: 1, canEditRefundRequest: true } : { data: [], total: 0, pages: 0 } }));
  await signalUpdate(); await click(document.querySelector('button[aria-label^="Details for"]')); await click(button('Edit refund request'));
  expect(button('Save refund request').disabled).toBe(true);
  const dialog = document.querySelector('[aria-labelledby="collection-refund-edit-title"]');
  await click(dialog.querySelector('[type="checkbox"]'));
  await act(async () => dialog.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(api.post).not.toHaveBeenCalled();
  await change('#collection-refund-edit-reason', 'Owner correction: refund requested by mistake');
  await act(async () => dialog.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(api.post).toHaveBeenCalledWith('/collections/collection-1/refund-request', expect.objectContaining({ refundRequestedAfterCollection: false, version: 2, reason: 'Owner correction: refund requested by mistake' }));
 });


test('collection page does not poll in the background and refreshes on stale resume', async () => {
  const visibility = jest.spyOn(document, 'visibilityState', 'get');
  try {
    await click(document.querySelector('[aria-label="Close add pickup"]'));
    await act(async () => { jest.advanceTimersByTime(300); });
    api.get.mockClear();
    visibility.mockReturnValue('hidden');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      jest.advanceTimersByTime(120000);
    });
    expect(api.get).not.toHaveBeenCalled();
    visibility.mockReturnValue('visible');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
      jest.advanceTimersByTime(180);
    });
    expect(api.get.mock.calls.map(([url]) => url)).toEqual(['/collections', '/collections/summary', '/collections/calendar']);
  } finally { visibility.mockRestore(); }
});

test('visible snapshots recover missed events once stale and skip fresh focus and timer reads', async () => {
  const visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  try {
    await click(document.querySelector('[aria-label="Close add pickup"]'));
    await act(async () => { jest.advanceTimersByTime(300); });
    api.get.mockClear();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      jest.advanceTimersByTime(22000);
    });
    expect(api.get).not.toHaveBeenCalled();
    await signalUpdate();
    expect(api.get.mock.calls.filter(([url]) => url === '/collections')).toHaveLength(1);
    api.get.mockClear();
    await act(async () => { jest.advanceTimersByTime(22000); });
    expect(api.get).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(6000); });
    await act(async () => { jest.advanceTimersByTime(180); });
    expect(api.get.mock.calls.map(([url]) => url)).toEqual(['/collections', '/collections/summary', '/collections/calendar']);
    await act(async () => { window.dispatchEvent(new Event('focus')); jest.advanceTimersByTime(180); });
    expect(api.get.mock.calls).toHaveLength(3);
  } finally { visibility.mockRestore(); }
});

test('a hidden invalidation is retained and a pending debounce cannot read after hiding', async () => {
  const visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  try {
    const listener = socketEvent('delivery:updated');
    api.get.mockClear();
    await act(async () => {
      listener();
      visibility.mockReturnValue('hidden');
      jest.advanceTimersByTime(500);
      listener();
      jest.advanceTimersByTime(500);
    });
    expect(api.get).not.toHaveBeenCalled();
    visibility.mockReturnValue('visible');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); jest.advanceTimersByTime(180); });
    expect(api.get.mock.calls.map(([url]) => url)).toEqual(['/collections', '/collections/summary', '/collections/calendar']);
  } finally { visibility.mockRestore(); }
});

test('an open collection can be assigned from this page with its current revision', async () => {
  const record = { _id: 'collection-1', customerName: 'Sara', status: 'pending', scheduledTime: '2026-11-27T20:00:00Z', updatedAt: '2026-11-24T08:00:00Z' };
  api.get.mockImplementation(url => Promise.resolve({ data: url === '/collections/people' ? { drivers: [{ _id: 'driver-1', name: 'Driver One' }], owners: [] } : url === '/collections' ? { data: [record], total: 1, pages: 1 } : { data: [], total: 0 } }));
  api.patch.mockResolvedValue({ data: { success: true, data: { deliveries: [{ ...record, status: 'assigned', updatedAt: '2026-11-24T08:01:00Z' }] } } });
  await act(async () => root.render(<Collections key="assignment" />));
  await click(container.querySelector('button.name'));
  await click(button('Assign a driver'));
  await change('#collection-assign-driver', 'driver-1');
  await change('#collection-assign-note', '  Customer asked for Ali  ');
  await act(async () => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(api.patch).toHaveBeenCalledWith('/deliveries/assign-driver', { deliveryIds: ['collection-1'], driverId: 'driver-1', expectedUpdatedAt: record.updatedAt, note: 'Customer asked for Ali', operationId: expect.any(String) });
  expect(container.textContent).toContain('Sara assigned to Driver One.');
  await click(button('Undo'));
  expect(api.post).toHaveBeenLastCalledWith('/collections/collection-1/undo', { expectedUpdatedAt: '2026-11-24T08:01:00Z' });
  expect(api.patch).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain('Undone. It needs a driver again.');
});


test('staff explicitly reschedule a collection with a reason and expected revision', async () => {
  const record = { _id: 'collection-2', customerName: 'Sara', status: 'assigned', scheduledTime: '2026-11-27T20:00:00Z', updatedAt: '2026-11-24T08:00:00Z' };
  api.get.mockImplementation(url => Promise.resolve({ data: url === '/collections' ? { data: [record], total: 1, pages: 1 } : { data: [], total: 0 } }));
  api.post.mockResolvedValue({ data: { success: true, data: { ...record, scheduledTime: '2026-12-03T20:00:00Z', updatedAt: '2026-11-24T09:00:00Z' } } });
  await act(async () => root.render(<Collections key="reschedule" />));
  await click(document.querySelector('button.name')); await click(button('Change day'));
  const calendar = document.querySelector('[aria-labelledby="collection-reschedule-title"]');
  expect(calendar.querySelector('[data-day="2026-11-28"] button').disabled).toBe(true);
  await click(calendar.querySelector('[aria-label="Go to the Next Month"]'));
  await click(calendar.querySelector('[data-day="2026-12-04"] button'));
  await change('#collection-reschedule-reason', 'Customer requested Friday');
  await act(async () => document.querySelector('[aria-labelledby="collection-reschedule-title"] form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(api.post).toHaveBeenCalledWith('/collections/collection-2/reschedule', { collectionDate: '2026-12-04', reason: 'Customer requested Friday', expectedUpdatedAt: record.updatedAt });
  expect(container.textContent).toContain('Sara moved to Fri 4 Dec.');
  await click(button('Undo'));
  expect(api.post).toHaveBeenLastCalledWith('/collections/collection-2/undo', { expectedUpdatedAt: '2026-11-24T09:00:00Z' });
  expect(container.textContent).toContain('Undone. Back on Sat 28 Nov.');
});

const sampleCohort = { assigned: 12, completed: 8, inProgress: 3, needDriver: 3, noBags: 1, held: 0, partial: 0, cancelled: 0, moved: 0, coverage: 'complete' };
const samplePickup = (id, expectedQuantity) => ({
  _id: id, customerName: 'Fixture ' + id, status: 'pending', scheduledTime: '2026-11-24T00:00:00+04:00',
  updatedAt: '2026-11-24T06:00:00Z', pickup: { outcome: 'to_assign', user_id: null, expectedQuantity, reportedQuantity: null },
});
function workspaceResponse(url, rows, cohort = sampleCohort) {
  if (url === '/collections/summary') return { data: { cohort, pendingRefunds: 1, toAssign: cohort.needDriver,
    day: { booked: cohort.assigned, completed: cohort.completed, inProgress: cohort.inProgress, needDriver: cohort.needDriver, followUp: 0, handled: 0 } } };
  if (url === '/collections/people') return { data: { drivers: [{ _id: 'driver-1', name: 'Driver One' }], owners: [] } };
  if (url.endsWith('/detail')) return { data: { data: rows.find(row => url.includes('/' + row._id + '/')) } };
  return { data: { data: rows, total: rows.length, pages: 1, canEditRefundRequest: true } };
}
function socketEvent(name) {
  const removed = new Set(mockSocket.off.mock.calls.filter(([event]) => event === name).map(([, handler]) => handler));
  const handlers = mockSocket.on.mock.calls.filter(([event, handler]) => event === name && !removed.has(handler)).map(([, handler]) => handler);
  return (...args) => handlers.forEach(handler => handler(...args));
}
async function signalUpdate(name = 'delivery:updated') {
  const listener = socketEvent(name);
  await act(async () => { listener(); jest.advanceTimersByTime(180); });
}
test('summary covers the selected date while the due list includes overdue pickups', async () => {
  const row = samplePickup('one', null);
  api.get.mockImplementation(async url => workspaceResponse(url, [row]));
  await act(async () => root.render(<Collections key="summary" />));
  expect(container.textContent).toContain('3 pickups on Tue 24 Nov need a driver.');
  expect(container.querySelector('.status-pill').textContent).toBe('Needs a driver');
  expect(api.get).toHaveBeenCalledWith('/collections/summary', { params: { serviceDate: '2026-11-24' } });
  await click(container.querySelector('.admin-more summary'));
  await click(button('Due and overdue'));
  expect(api.get).toHaveBeenCalledWith('/collections', { params: expect.objectContaining({ view: 'open', dateFrom: '', dateTo: '2026-11-24' }) });
  await click(button('Collections'));
  await click(button('Collected'));
  expect(api.get).toHaveBeenCalledWith('/collections', { params: expect.objectContaining({ view: 'completed', dateFrom: '2026-11-24', dateTo: '2026-11-24' }) });
  expect(button('Collected').getAttribute('aria-selected')).toBe('true');
});
test('bulk assignment preserves the failed selection and the expected revision for each record', async () => {
  const rows = [samplePickup('one', 2), samplePickup('two', null)];
  api.get.mockImplementation(async url => workspaceResponse(url, rows));
  api.patch.mockImplementation(async (url, body) => {
    if (body.deliveryIds[0] === 'two') throw { response: { status: 409, data: { message: 'Changed after selection' } } };
    return { data: { success: true } };
  });
  await act(async () => root.render(<Collections key="bulk" />));
  await click(container.querySelector('.admin-more summary'));
  await click(button('Bulk driver assignment'));
  await click(container.querySelector('[aria-label="Select eligible pickups on this page"]'));
  expect(container.textContent).toContain('2 known expected bags · 1 with unknown quantities');
  await change('[aria-label="Driver for selected pickups"]', 'driver-1');
  await click(button('Assign selected'));
  expect(container.textContent).toContain('1 of 2 pickups assigned.');
  expect(container.textContent).toContain('Changed after selection');
  expect(container.querySelector('[aria-label="Select Fixture two"]').checked).toBe(true);
  expect(container.querySelector('[aria-label="Select Fixture one"]').checked).toBe(false);
  expect(api.patch.mock.calls.map(([, body]) => body.expectedUpdatedAt)).toEqual(rows.map(row => row.updatedAt));
});
test('a background refresh preserves the expected-quantity draft and flags a concurrent edit', async () => {
  let row = samplePickup('one', 2);
  api.get.mockImplementation(async url => workspaceResponse(url, [row]));
  await act(async () => root.render(<Collections key="detail" />));
  await click(document.querySelector('button.name')); await click(button('Edit expected bags')); await change('#edit-pickup-quantity', '4');
  row = { ...row, updatedAt: '2026-11-24T08:00:00Z' };
  await signalUpdate();
  expect(document.querySelector('#edit-pickup-quantity').value).toBe('4');
  expect(button('Save expected bags').disabled).toBe(true);
  expect(document.body.textContent).toContain('Another update arrived');
});
test('an invalidation burst coalesces and failure leaves the last good date-scoped data visible', async () => {
  const rows = [samplePickup('one', 2)];
  api.get.mockImplementation(async url => workspaceResponse(url, rows));
  await act(async () => root.render(<Collections key="socket" />));
  const listener = socketEvent('delivery:updated');
  api.get.mockClear(); api.get.mockRejectedValue(new Error('offline'));
  await act(async () => { listener(); listener(); listener(); jest.advanceTimersByTime(180); });
  expect(api.get.mock.calls.filter(([url]) => url === '/collections/summary')).toHaveLength(1);
  expect(container.textContent).toContain('3 pickups on Tue 24 Nov need a driver.');
  expect(container.textContent).toContain('Showing the last loaded totals');
  expect(container.textContent).toContain('Fixture one');
});
test('a response for the previous service date cannot replace the selected date', async () => {
  let finish;
  const previous = new Promise(resolve => { finish = resolve; });
  api.get.mockImplementation(async (url, config) => {
    if (url === '/collections/summary' && config.params.serviceDate === '2026-11-24') return previous;
    return workspaceResponse(url, [], { ...sampleCohort, completed: 2 });
  });
  await act(async () => root.render(<Collections key="race" />));
  await click(document.querySelector('.date-filter > button'));
  await click(button('Tomorrow'));
  await act(async () => finish(workspaceResponse('/collections/summary', [])));
  expect(container.textContent).toContain('3 pickups on Wed 25 Nov need a driver.');
  expect(container.textContent).not.toContain('on Tue 24 Nov');
});

test('No bags uses the scoped count and schedules a separate pickup, retaining the attempt in history', async () => {
  const attempt = {...samplePickup('attempt', null), status: 'completed',
    pickup: {outcome: 'no_bags', occurredAt: '2026-11-24T07:30:00Z', reportedQuantity: 0, user_id: 'demo-74'},
    driver: {profile: {firstName: 'First', lastName: 'Driver'}}};
  let child;
  api.get.mockImplementation(async (url, config) => {
    if (url !== '/collections') return workspaceResponse(url, [attempt]);
    const rows = config.params.view === 'history' ? [attempt] : child || config.params.view !== 'no_bags' ? [] : [attempt];
    return {data: {data: rows, pages: 1, total: rows.length, noBagsCount: child ? 0 : 1}};
  });
  api.post.mockRejectedValueOnce({response:{data:{message:'Confirmation unavailable'}}});
  api.post.mockImplementation(async () => {
    child = 'linked-collection';
    attempt.collectionRequest = {followUpId: child};
    return {data: {id:child, duplicate:true}};
  });
  await act(async () => root.render(<Collections key="no-bag-attempt"/>));
  await click(button('No bags 1'));
  expect(api.get).toHaveBeenCalledWith('/collections', {params: expect.objectContaining({view:'no_bags',dateFrom:'2026-11-24',dateTo:'2026-11-24'})});
  expect(container.querySelector('[aria-label="Unscheduled no-bag attempts"]').textContent).toContain('First Driver');
  await click(button('Schedule pickup'));
  const dialog = document.querySelector('[aria-labelledby="no-bag-follow-up-title"]');
  expect(dialog.querySelector('[data-day="2026-11-24"] button').disabled).toBe(true);
  await click(dialog.querySelector('[data-day="2026-11-27"] button'));
  expect(dialog.querySelector('button[type="submit"]').disabled).toBe(true);
  await change('#no-bag-follow-up-driver','driver-1');
  await click(dialog.querySelector('button[type="submit"]'));
  expect(dialog.textContent).toContain('Confirmation unavailable');
  await click(dialog.querySelector('button[type="submit"]'));
  const [first, retry] = api.post.mock.calls;
  expect(first).toEqual(['/collections/attempt/follow-up', {
    collectionDate:'2026-11-27', driverId:'driver-1', expectedUpdatedAt:attempt.updatedAt, eventId:expect.any(String),
  }]);
  expect(retry).toEqual(first);
  expect(container.textContent).toContain('No bags 0');
  expect(container.querySelector('[aria-label="Unscheduled no-bag attempts"]')).toBeNull();
  await click(button('History'));
  expect(container.querySelector('a[href="/deliveries/linked-collection"]').textContent).toBe('Follow-up scheduled');
  expect(container.querySelector('.pickup-register tbody').textContent).toContain('No bags');
});

test('the register carries scoped filters and totals across six-row pages and distinguishes QR evidence from validated labels', async () => {
  const scanned = {...samplePickup('one', 3), status:'collected', pickup:{outcome:'completed',validatedLabelCount:3,qrCount:2}};
  const manual = {...samplePickup('two', 1), status:'collected', pickup:{outcome:'completed',validatedLabelCount:1,qrCount:0}};
  api.get.mockImplementation(async (url, config) => {
    if (url!=='/collections') return workspaceResponse(url, []);
    const rows = config.params.evidence==='qr' ? [scanned] : [scanned,manual];
    return {data:{data:rows, total:7, pages:2, counts:{all:7,completed:5,in_progress:1,to_assign:1,follow_up:0}, noBagsCount:0}};
  });
  await act(async()=>root.render(<Collections key="evidence"/>));
  expect(button('All 7').getAttribute('aria-selected')).toBe('true');
  expect(container.textContent).toContain('2 QR IDs');
  expect(container.textContent).toContain('1 validated label');
  await click(button('Collected 5'));
  await click(button('Filters'));
  await change('.extra select','qr');
  await change('#collection-driver-filter','driver-1');
  await click(container.querySelector('[aria-label="Next page"]'));
  expect(api.get).toHaveBeenCalledWith('/collections',{params:expect.objectContaining({page:2,limit:25,view:'completed',evidence:'qr',driver:'driver-1'})});
});

test('scheduling the last no-bag attempt on page two returns to the remaining attempts', async () => {
  const rows = Array.from({length:7}, (_, index) => ({
    ...samplePickup('attempt-'+index, null), status:'completed',
    pickup:{outcome:'no_bags',attemptDate:'2026-11-24',occurredAt:'2026-11-24T07:30:00Z'},
  }));
  let outstanding = rows;
  api.get.mockImplementation(async (url, config) => {
    if (url !== '/collections') return workspaceResponse(url, rows);
    const start = (config.params.page - 1) * 6;
    return {data:{data:outstanding.slice(start,start+6),pages:Math.ceil(outstanding.length/6),
      total:outstanding.length,noBagsCount:outstanding.length}};
  });
  api.post.mockImplementation(async () => {
    outstanding = rows.slice(0,6);
    return {data:{id:'follow-up',success:true}};
  });
  await act(async()=>root.render(<Collections key="last-attempt"/>));
  await click(button('No bags 7'));
  await click(container.querySelector('[aria-label="Next page"]'));
  await click(button('Schedule pickup'));
  const dialog = document.querySelector('[aria-labelledby="no-bag-follow-up-title"]');
  await click(dialog.querySelector('[data-day="2026-11-27"] button'));
  await change('#no-bag-follow-up-driver','driver-1');
  await click(dialog.querySelector('button[type="submit"]'));
  expect(container.querySelector('[aria-label="Unscheduled no-bag attempts"] tbody').children).toHaveLength(6);
  expect(container.textContent).toContain('No bags 6');
  expect(container.textContent).not.toContain('No matching collections');
});

test('history uses the actual Dubai visit day and details make saved primary proof available', async () => {
  const row = {...samplePickup('late-proof',null), status:'collected',
    pickup:{outcome:'completed',serviceDate:'2026-11-24',occurredAt:'2026-11-24T20:02:00Z',photoUrl:'/uploads/late-proof.jpg'},
    proof:{photoUrl:'/uploads/late-proof.jpg'}};
  const noVisit = {...samplePickup('cancelled',null), status:'cancelled',
    pickup:{outcome:'cancelled',serviceDate:'2026-11-23'}};
  api.get.mockImplementation(async url=>workspaceResponse(url,[row,noVisit]));
  await act(async()=>root.render(<Collections key="visit-date"/>));
  await click(button('History'));
  const visitDates = [...container.querySelectorAll('.pickup-register tbody tr')].map(tr=>tr.children[1].textContent);
  expect(visitDates).toEqual(['Wed, 25 Nov 2026','Not recordedScheduled 23 Nov']);
  await click(button('Fixture late-proof'));
  expect(document.querySelector('[role="dialog"] a[href$="/uploads/late-proof.jpg"]').textContent).toBe('View proof photo 1');
});

test('the Assign drivers sheet lists pickups without a driver and saves each chosen driver with its revision', async () => {
  const waiting = { _id: 'a1', customerName: 'Jonas Sample', address: 'Villa 1', scheduledTime: '2026-11-27T20:00:00Z', updatedAt: 'rev-1', addedBy: { name: 'Mariam CS', at: '2026-11-24T06:58:00Z' } };
  api.get.mockImplementation(async url => url === '/collections/to-assign' ? { data: { data: [waiting] } } : workspaceResponse(url, []));
  api.patch.mockResolvedValue({ data: { success: true } });
  await act(async () => root.render(<Collections key="sheet" />));
  await click(container.querySelector('.assign-drivers'));
  expect(document.body.textContent).toContain('Jonas Sample');
  expect(document.body.textContent).toContain('Mariam CS');
  expect(api.get).toHaveBeenCalledWith('/collections/to-assign', { params: { date: '2026-11-24' } });
  expect(document.body.textContent).toContain('Assign drivers · Tue 24 Nov');
  await change('select[aria-label="Driver for Jonas Sample"]', 'driver-1');
  await click(button('Save 1 driver'));
  expect(api.patch).toHaveBeenCalledWith('/deliveries/assign-driver', expect.objectContaining({ deliveryIds: ['a1'], driverId: 'driver-1', expectedUpdatedAt: 'rev-1' }));
  expect(container.textContent).toContain('1 pickup assigned.');
});

test('a sheet save that someone else beat keeps the reason on screen after the list reloads', async () => {
  const waiting = { _id: 'a1', customerName: 'Hana R.', address: 'Villa 1', scheduledTime: '2026-11-27T20:00:00Z', updatedAt: 'rev-1' };
  let taken = false;
  api.get.mockImplementation(async url => url === '/collections/to-assign' ? { data: { data: taken ? [] : [waiting] } } : workspaceResponse(url, []));
  api.patch.mockImplementation(async () => { taken = true; throw Object.assign(new Error('conflict'), { response: { status: 409, data: { message: 'This collection changed.' } } }); });
  await act(async () => root.render(<Collections key="sheet-conflict" />));
  await click(container.querySelector('.assign-drivers'));
  await change('select[aria-label="Driver for Hana R."]', 'driver-1');
  await click(button('Save 1 driver'));
  expect(document.querySelector('.assign-sheet [role="alert"]').textContent).toContain('Hana R.: Someone else changed this pickup first');
  expect(document.querySelector('select[aria-label="Driver for Hana R."]')).toBeNull();
});

test('Export follows the Added by me filter', async () => {
  api.get.mockImplementation(async url => url === '/collections/export' ? { data: 'csv' } : workspaceResponse(url, []));
  URL.createObjectURL = jest.fn(() => 'blob:x'); URL.revokeObjectURL = jest.fn();
  await act(async () => root.render(<Collections key="export-mine" />));
  await click(container.querySelector('.added-by-toggle'));
  await click(button('Export'));
  expect(api.get).toHaveBeenCalledWith('/collections/export', expect.objectContaining({ params: expect.objectContaining({ addedBy: 'me' }) }));
});

test('the sheet ignores a late answer for a day that is no longer selected', async () => {
  let answerFirst;
  api.get.mockImplementation(async (url, config) => {
    if (url !== '/collections/to-assign') return workspaceResponse(url, []);
    if (config.params.date === '2026-11-24') return new Promise(resolve => { answerFirst = resolve; });
    return { data: { data: [{ _id: 'b1', customerName: 'Second Day', scheduledTime: '2026-11-27T20:00:00Z', updatedAt: 'rev-2' }] } };
  });
  await act(async () => root.render(<Collections key="sheet-race" />));
  await click(container.querySelector('.assign-drivers'));
  await click(document.querySelector('.assign-sheet button[aria-label="Close"]') || button('Cancel'));
  await click([...container.querySelectorAll('.day-strip li')].find(li => li.textContent.startsWith('Fri27')).querySelector('button'));
  await click(container.querySelector('.assign-drivers'));
  await act(async () => answerFirst({ data: { data: [{ _id: 'a1', customerName: 'First Day', scheduledTime: '2026-11-23T20:00:00Z', updatedAt: 'rev-1' }] } }));
  expect(document.body.textContent).toContain('Second Day');
  expect(document.body.textContent).not.toContain('First Day');
});

test('the sheet stays open and loads the rest when a day has more pickups than fit', async () => {
  let page = 0;
  api.get.mockImplementation(async url => url === '/collections/to-assign'
    ? { data: page++ === 0 ? { data: [{ _id: 'a1', customerName: 'First Batch', scheduledTime: '2026-11-27T20:00:00Z', updatedAt: 'rev-1' }], more: true } : { data: [{ _id: 'a2', customerName: 'Next Batch', scheduledTime: '2026-11-27T20:00:00Z', updatedAt: 'rev-2' }], more: false } }
    : workspaceResponse(url, []));
  api.patch.mockResolvedValue({ data: { success: true } });
  await act(async () => root.render(<Collections key="sheet-more" />));
  await click(container.querySelector('.assign-drivers'));
  expect(document.body.textContent).toContain('Save these and the rest will load here.');
  await change('select[aria-label="Driver for First Batch"]', 'driver-1');
  await click(button('Save 1 driver'));
  expect(document.querySelector('.assign-sheet').textContent).toContain('Next Batch');
});

test('a day with no pickups shows one line and links to the next pickup day', async () => {
  api.get.mockImplementation(async url => url === '/collections/summary'
    ? { data: { day: { booked: 0, completed: 0, inProgress: 0, needDriver: 0, followUp: 0, handled: 0 }, next: { date: '2026-11-27', booked: 12 } } }
    : workspaceResponse(url, []));
  await act(async () => root.render(<Collections key="empty" />));
  expect(container.querySelectorAll('.empty-day')).toHaveLength(1);
  expect(container.querySelector('.empty-day h2').textContent).toBe('No pickups on Tuesday 24 November');
  expect(container.textContent).toContain('Tuesday is a usual pickup day. Nothing is booked yet.');
  expect(container.querySelector('.statusbar')).toBeNull();
  expect(container.querySelector('.pickup-register')).toBeNull();
  await click(button('Next pickups: Fri 27 Nov · 12'));
  expect(api.get).toHaveBeenCalledWith('/collections/summary', { params: { serviceDate: '2026-11-27' } });
});

test('a day whose only pickups were cancelled still links to them from the empty state', async () => {
  const cancelled = { _id: 'gone-1', customerName: 'Farah', status: 'cancelled', scheduledTime: '2026-11-23T20:00:00Z', updatedAt: '2026-11-24T07:00:00Z', pickup: { outcome: 'cancelled', serviceDate: '2026-11-24' },
    collectionRequest: { cancellation: { reason: 'Booked twice', previousStatus: 'pending' } } };
  api.get.mockImplementation(async (url, options) => url === '/collections/summary'
    ? { data: { day: { booked: 0, completed: 0, inProgress: 0, needDriver: 0, followUp: 0, handled: 0 } } }
    : url === '/collections' ? { data: options?.params?.view === 'cancelled' ? { data: [cancelled], total: 1, pages: 1, counts: { booked: 0, cancelled: 1 } } : { data: [], total: 0, pages: 1, counts: { booked: 0, cancelled: 1 } } }
    : workspaceResponse(url, []));
  await act(async () => root.render(<Collections key="empty-cancelled" />));
  expect(container.querySelector('.empty-day')).toBeTruthy();
  await click(button('View 1 cancelled pickup'));
  expect(api.get).toHaveBeenCalledWith('/collections', { params: expect.objectContaining({ view: 'cancelled' }) });
  expect(container.querySelector('.empty-day')).toBeNull();
  expect(button('Cancelled 1').getAttribute('aria-selected')).toBe('true');
  expect(container.textContent).toContain('Farah');
});

test('a pickup added by someone else shows a banner until it gets a driver', async () => {
  api.get.mockImplementation(async url => workspaceResponse(url, []));
  await act(async () => root.render(<Collections key="banner" />));
  await act(async () => socketEvent('delivery:created')({ _id: 'p1', type: 'Collection', customerName: 'Jonas Sample', scheduledTime: '2026-11-27T20:00:00Z', driver: null, collectionRequest: { recordedBy: 'cs-1' } }));
  expect(container.querySelector('.new-pickup-banner').textContent).toContain('Jonas Sample added for Sat 28 Nov · needs a driver');
  await act(async () => socketEvent('delivery:created')({ _id: 'p2', type: 'Collection', customerName: 'Mine', scheduledTime: '2026-11-27T20:00:00Z', driver: null, collectionRequest: { recordedBy: '507f1f77bcf86cd799439099' } }));
  expect(container.querySelector('.new-pickup-banner').textContent).not.toContain('Mine');
  await act(async () => socketEvent('delivery:updated')({ _id: 'p1', driver: 'driver-1' }));
  expect(container.querySelector('.new-pickup-banner')).toBeNull();
});

test('a success message clears itself after a few seconds', async () => {
  const waiting = { _id: 'a2', customerName: 'Jonas Sample', address: 'Villa 1', scheduledTime: '2026-11-23T20:00:00Z', updatedAt: 'rev-1' };
  api.get.mockImplementation(async url => url === '/collections/to-assign' ? { data: { data: [waiting] } } : workspaceResponse(url, []));
  api.patch.mockResolvedValue({ data: { success: true } });
  await act(async () => root.render(<Collections key="toast" />));
  await click(container.querySelector('.assign-drivers'));
  await change('select[aria-label="Driver for Jonas Sample"]', 'driver-1');
  await click(button('Save 1 driver'));
  expect(container.textContent).toContain('1 pickup assigned.');
  await act(async () => { jest.advanceTimersByTime(6000); });
  expect(container.textContent).not.toContain('1 pickup assigned.');
});

test('the live marker shows Reconnecting while offline and returns to Live when the network comes back', async () => {
  api.get.mockImplementation(async url => workspaceResponse(url, []));
  await act(async () => root.render(<Collections key="offline" />));
  expect(container.querySelector('.live').textContent).toBe('Live');
  await act(async () => { window.dispatchEvent(new Event('offline')); });
  expect(container.querySelector('.live').textContent).toContain('Reconnecting');
  await act(async () => { window.dispatchEvent(new Event('online')); jest.advanceTimersByTime(180); });
  expect(container.querySelector('.live').textContent).toBe('Live');
});

test('a day whose summary says nothing is booked still lists pickups that the list already returned', async () => {
  api.get.mockImplementation(async url => workspaceResponse(url, [samplePickup('fresh', null)], { ...sampleCohort, assigned: 0, completed: 0, inProgress: 0, needDriver: 0 }));
  await act(async () => root.render(<Collections key="partial" />));
  expect(container.querySelector('.empty-day')).toBeNull();
  expect(container.querySelector('.pickup-register').textContent).toContain('Fixture fresh');
});

test('moving to a past day turns a Needs a driver filter into Not collected', async () => {
  api.get.mockImplementation(async url => workspaceResponse(url, []));
  await act(async () => root.render(<Collections key="reconcile" />));
  await click(button('Needs a driver'));
  await click(document.querySelector('.day-strip button[aria-label^="Monday 23 November"]'));
  expect(api.get).toHaveBeenCalledWith('/collections', { params: expect.objectContaining({ view: 'not_collected', dateFrom: '2026-11-23' }) });
  expect(button('Not collected').getAttribute('aria-selected')).toBe('true');
  await click(document.querySelector('.day-strip button[aria-label^="Tuesday 24 November"]'));
  expect(button('All').getAttribute('aria-selected')).toBe('true');
});

test('driver-reported bag counts are labelled as reported, not collected', async () => {
  const held = { ...samplePickup('held', 4), pickup: { outcome: 'review', reportedQuantity: 3, expectedQuantity: 4 } };
  api.get.mockImplementation(async url => workspaceResponse(url, [held]));
  await act(async () => root.render(<Collections key="reported" />));
  expect(container.querySelector('.pickup-register').textContent).toContain('3 reported by driver · 4 expected');
  expect(container.querySelector('.pickup-register').textContent).not.toContain('collected of');
});

test('the row menu cancels a pickup with a reason, and Undo restores it', async () => {
  const record = { _id: 'collection-9', customerName: 'Noor', status: 'pending', scheduledTime: '2026-11-27T20:00:00Z', updatedAt: '2026-11-24T08:00:00Z', pickup: { outcome: 'to_assign', serviceDate: '2026-11-28' } };
  api.get.mockImplementation(url => Promise.resolve({ data: url === '/collections/people' ? { drivers: [{ _id: 'driver-1', name: 'Driver One' }], owners: [] }
    : url === '/collections' ? { data: [record], total: 1, pages: 1, counts: { booked: 1, all: 1, cancelled: 0 } } : { data: [], total: 0 } }));
  api.post.mockResolvedValue({ data: { success: true, data: { ...record, status: 'cancelled', updatedAt: '2026-11-24T08:05:00Z' } } });
  await act(async () => root.render(<Collections key="cancel" />));
  await click(container.querySelector('button[aria-label="Change or cancel Noor"]'));
  expect([...container.querySelectorAll('[role=menuitem]')].map(item => item.textContent)).toEqual(['Assign a driver', 'Change day', 'Cancel pickup', 'View details']);
  await click([...container.querySelectorAll('[role=menuitem]')].find(item => item.textContent === 'Cancel pickup'));
  const dialog = () => document.querySelector('[aria-labelledby="cancel-pickup-title"]');
  await act(async () => dialog().querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(dialog().textContent).toContain('Pick or write a reason');
  expect(api.post).not.toHaveBeenCalledWith('/collections/collection-9/cancel', expect.anything());
  await click([...dialog().querySelectorAll('button')].find(item => item.textContent === 'Booked twice'));
  await act(async () => dialog().querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(api.post).toHaveBeenCalledWith('/collections/collection-9/cancel', { reason: 'Booked twice', expectedUpdatedAt: record.updatedAt });
  expect(container.textContent).toContain('Noor cancelled.');
  await click(button('Undo'));
  expect(api.post).toHaveBeenLastCalledWith('/collections/collection-9/undo', { expectedUpdatedAt: '2026-11-24T08:05:00Z' });
  expect(container.textContent).toContain('Undone. Noor is back.');
});

test('a written cancel reason wins over a chosen one, and the Undo offer ends after 10 seconds', async () => {
  const record = { _id: 'collection-10', customerName: 'Rami', status: 'assigned', driver: { _id: 'driver-1', profile: { firstName: 'Hassan' } }, scheduledTime: '2026-11-27T20:00:00Z', updatedAt: '2026-11-24T08:00:00Z', pickup: { outcome: 'in_progress', serviceDate: '2026-11-28' } };
  api.get.mockImplementation(url => Promise.resolve({ data: url === '/collections' ? { data: [record], total: 1, pages: 1 } : { data: [], total: 0 } }));
  api.post.mockResolvedValue({ data: { success: true, data: { ...record, status: 'cancelled', updatedAt: '2026-11-24T08:05:00Z' } } });
  await act(async () => root.render(<Collections key="cancel-own" />));
  await click(container.querySelector('button[aria-label="Change or cancel Rami"]'));
  await click([...container.querySelectorAll('[role=menuitem]')].find(item => item.textContent === 'Cancel pickup'));
  const dialog = document.querySelector('[aria-labelledby="cancel-pickup-title"]');
  expect(dialog.textContent).toContain('it leaves Hassan’s app');
  await click([...dialog.querySelectorAll('button')].find(item => item.textContent === 'Customer moved away'));
  await change('#cancel-pickup-own', 'Customer is travelling until January');
  await act(async () => dialog.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(api.post).toHaveBeenCalledWith('/collections/collection-10/cancel', { reason: 'Customer is travelling until January', expectedUpdatedAt: record.updatedAt });
  expect(button('Undo')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(10001); });
  expect(button('Undo')).toBeUndefined();
});

test('a cancelled pickup shows its reason and can be restored from its details', async () => {
  const record = { _id: 'collection-11', customerName: 'Hana', status: 'cancelled', scheduledTime: '2026-11-27T20:00:00Z', updatedAt: '2026-11-24T08:00:00Z', pickup: { outcome: 'cancelled', serviceDate: '2026-11-28' },
    collectionRequest: { cancellation: { reason: 'Booked twice', previousStatus: 'pending', actorName: 'Osman Ali' } } };
  api.get.mockImplementation(url => Promise.resolve({ data: url === '/collections/collection-11/detail' ? { data: record } : url === '/collections' ? { data: [record], total: 1, pages: 1, counts: { booked: 0, all: 1, cancelled: 1 } } : { data: [], total: 0 } }));
  await act(async () => root.render(<Collections key="restore" />));
  expect(button('Cancelled 1')).toBeTruthy();
  expect(container.querySelector('button[aria-label="Change or cancel Hana"]')).toBeNull();
  await click(container.querySelector('button.name'));
  expect(document.body.textContent).toContain('Booked twice · Osman Ali');
  expect(button('Cancel pickup')).toBeUndefined();
  await click(button('Restore pickup'));
  expect(api.post).toHaveBeenCalledWith('/collections/collection-11/reopen', { expectedUpdatedAt: record.updatedAt });
  expect(container.textContent).toContain('Pickup restored.');
});

test('cancelling from the details panel closes the dialog and offers Undo', async () => {
  const record = { _id: 'collection-12', customerName: 'Lina', status: 'pending', scheduledTime: '2026-11-27T20:00:00Z', updatedAt: '2026-11-24T08:00:00Z', pickup: { outcome: 'to_assign', serviceDate: '2026-11-28' } };
  api.get.mockImplementation(url => Promise.resolve({ data: url === '/collections/collection-12/detail' ? { data: record } : url === '/collections' ? { data: [record], total: 1, pages: 1 } : { data: [], total: 0 } }));
  api.post.mockResolvedValue({ data: { success: true, data: { ...record, status: 'cancelled', updatedAt: '2026-11-24T08:05:00Z' } } });
  await act(async () => root.render(<Collections key="detail-cancel" />));
  await click(container.querySelector('button.name'));
  await click(button('Cancel pickup'));
  const dialog = document.querySelector('[aria-labelledby="cancel-pickup-title"]');
  await click([...dialog.querySelectorAll('button')].find(item => item.textContent === 'Added by mistake'));
  await act(async () => dialog.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(api.post).toHaveBeenCalledWith('/collections/collection-12/cancel', { reason: 'Added by mistake', expectedUpdatedAt: record.updatedAt });
  expect(document.querySelector('[aria-labelledby="cancel-pickup-title"]')).toBeNull();
  expect(button('Undo')).toBeTruthy();
});

test('a day change back into the past can be undone, and a refused Undo explains why', async () => {
  const record = { _id: 'collection-13', customerName: 'Omar', status: 'pending', scheduledTime: '2026-11-20T20:00:00Z', updatedAt: '2026-11-24T08:00:00Z', pickup: { outcome: 'to_assign', serviceDate: '2026-11-21' } };
  api.get.mockImplementation(url => Promise.resolve({ data: url === '/collections/collection-13/detail' ? { data: record } : url === '/collections' ? { data: [record], total: 1, pages: 1 } : { data: [], total: 0 } }));
  api.post.mockResolvedValue({ data: { success: true, data: { ...record, scheduledTime: '2026-11-27T20:00:00Z', updatedAt: '2026-11-24T08:02:00Z' } } });
  await act(async () => root.render(<Collections key="past-undo" />));
  await click(container.querySelector('button.name')); await click(button('Change day'));
  const calendar = document.querySelector('[aria-labelledby="collection-reschedule-title"]');
  await click(calendar.querySelector('[data-day="2026-11-28"] button'));
  await change('#collection-reschedule-reason', 'Missed on Saturday');
  await act(async () => calendar.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(container.textContent).toContain('Omar moved to Sat 28 Nov.');
  api.post.mockRejectedValueOnce({ response: { status: 409, data: { message: 'The time to undo has passed. Make the change from the pickup instead.' } } });
  await click(button('Undo'));
  expect(api.post).toHaveBeenLastCalledWith('/collections/collection-13/undo', { expectedUpdatedAt: '2026-11-24T08:02:00Z' });
  expect(container.textContent).toContain('The time to undo has passed.');
  expect(container.textContent).not.toContain('Undone.');
});

test('a bulk driver change carries the same optional note on every pickup', async () => {
  const rows = [samplePickup('one', 2), samplePickup('two', null)];
  api.get.mockImplementation(async url => workspaceResponse(url, rows));
  api.patch.mockResolvedValue({ data: { success: true } });
  await act(async () => root.render(<Collections key="bulk-note" />));
  await click(container.querySelector('.admin-more summary'));
  await click(button('Bulk driver assignment'));
  await click(container.querySelector('[aria-label="Select eligible pickups on this page"]'));
  await change('[aria-label="Driver for selected pickups"]', 'driver-1');
  await change('[aria-label="Note for selected pickups (optional)"]', ' Ali is off sick ');
  await click(button('Assign selected'));
  expect(container.textContent).toContain('2 of 2 pickups assigned.');
  expect(api.patch.mock.calls.map(([, body]) => body.note)).toEqual(['Ali is off sick', 'Ali is off sick']);
});
