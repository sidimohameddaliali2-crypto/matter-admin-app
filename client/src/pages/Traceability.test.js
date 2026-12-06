import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Traceability, { ACTIVITY_TIMEOUT, POLL_OFFLINE } from './Traceability';
import api from '../utils/api';
import { readCaptureStatus } from '../utils/activityCapture';

const mockSocket = { connected: true, handlers: {}, on: jest.fn(), off: jest.fn() };
jest.mock('../contexts/SocketContext', () => ({ useSocket: () => ({ socket: mockSocket }) }));
jest.mock('../utils/api', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('../utils/activityCapture', () => ({ readCaptureStatus: jest.fn() }));

const NOW = Date.parse('2026-12-06T14:00:00Z');
const saved = {
  eventId: 'e3',
  occurredAt: '2026-12-06T13:52:00.000Z',
  actor: { name: 'Osman Khalid', role: 'dispatcher' },
  area: 'Bag collections',
  action: 'Assign a pickup driver',
  summary: 'Osman Khalid assigned Ahmed to a bag pickup.',
  issue: null,
  outcome: 'saved',
  stage: 'record_saved',
  changes: [{ field: 'Driver', before: null, after: 'Ahmed' }],
  requestId: 'req-123',
};
const failed = {
  eventId: 'e2',
  occurredAt: '2026-12-06T12:58:00.000Z',
  actor: { name: 'Ali Rahman', role: 'dispatcher' },
  area: 'Deliveries',
  action: 'Mark a delivery as delivered',
  summary: 'Ali Rahman tried to mark a delivery as delivered, but the result was not confirmed.',
  issue: 'The server could not complete the request. The result has not been confirmed.',
  outcome: 'failed',
  stage: 'action_response',
  changes: [],
};
const yesterday = {
  eventId: 'e1',
  occurredAt: '2026-12-05T10:00:00.000Z',
  actor: { name: 'Unidentified visitor' },
  area: 'Staff sign-in',
  action: 'Sign in',
  summary: 'Unidentified visitor tried to sign in, but the request was rejected.',
  issue: 'Wrong email or password.',
  outcome: 'rejected',
  stage: 'action_response',
  changes: [],
};
const page = (events, extra = {}) => ({
  data: {
    success: true,
    data: { events, nextCursor: null, storage: { kind: 'mongo', durable: true }, coverage: { captureFailures: 0 }, preview: false, ...extra },
  },
});

let root;
let container;
const text = () => container.textContent;
const button = (label) => [...container.querySelectorAll('button')].find((item) => item.textContent.trim() === label);
const render = async () => act(async () => root.render(<Traceability />));
const click = async (element) => act(async () => element.click());
const advance = async (ms) => act(async () => jest.advanceTimersByTime(ms));
const lastParams = () => api.get.mock.calls.at(-1)[1].params;
const typeSearch = async (value) => {
  await act(async () => {
    const input = container.querySelector('input[type="search"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await advance(250);
};

beforeEach(() => {
  jest.useFakeTimers('modern');
  jest.setSystemTime(NOW);
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mockSocket.connected = true;
  mockSocket.handlers = {};
  mockSocket.on.mockImplementation((name, handler) => { mockSocket.handlers[name] = handler; });
  readCaptureStatus.mockReturnValue({ droppedEvents: 0, pendingEvents: 0 });
  api.get.mockResolvedValue(page([saved, failed, yesterday]));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.useRealTimers();
  jest.resetAllMocks();
});

test('shows every action as one plain sentence with who, where, time and a result', async () => {
  await render();
  expect(container.querySelector('h1').textContent).toBe('Activity history');
  expect([...container.querySelectorAll('.ah-day')].map((day) => day.textContent)).toEqual(['Today · Sun 6 Dec', 'Yesterday · Sat 5 Dec']);
  const rows = [...container.querySelectorAll('.ah-row')].map((row) => row.textContent);
  expect(rows[0]).toContain('Osman Khalid assigned Ahmed to a bag pickup.');
  expect(rows[0]).toContain('Osman Khalid · Dispatcher · Bag collections');
  expect(rows[0]).toContain('17:52');
  expect(rows[0]).toContain('Saved');
  expect(rows[1]).toContain('Ali Rahman tried to mark a delivery as delivered.');
  expect(rows[1]).toContain('The app had a problem, so it may or may not have saved. Check before trying again.');
  expect(rows[1]).toContain('Not sure');
  expect(rows[2]).toContain('Someone tried to sign in.');
  expect(rows[2]).toContain('Wrong email or password.');
  expect(rows[2]).toContain('Didn’t sign in');
  expect(text()).not.toMatch(/Unidentified visitor|server could not complete|Not accepted|Did not complete|Refresh/);
  expect(text()).toContain('Live · updates on its own');
  expect(lastParams()).toEqual({ limit: 100, since: '2026-11-29T20:00:00.000Z' });
});

test('opens details with what changed and a support reference, and closes them', async () => {
  await render();
  await click(container.querySelector('.ah-row'));
  const details = container.querySelector('.ah-details');
  expect(details.textContent).toContain('Osman Khalid · Dispatcher');
  expect(details.textContent).toContain('Today, Sun 6 Dec at 17:52');
  expect(details.textContent).toContain('What changed');
  expect(details.textContent).toContain('Empty');
  expect(details.textContent).toContain('Ahmed');
  expect(details.textContent).toContain('Request req-123');
  await click(container.querySelector('[aria-label="Close details"]'));
  expect(container.querySelector('.ah-details').textContent).toContain('Pick an action');
});

test('filters by tab, date range, person and search on the server', async () => {
  await render();
  await click(button('Didn’t save'));
  expect(lastParams()).toMatchObject({ issues: '1' });
  await click(button('Today'));
  expect(lastParams()).toMatchObject({ since: '2026-12-05T20:00:00.000Z' });
  await click(button('Any time'));
  expect(lastParams().since).toBeUndefined();
  await click([...container.querySelectorAll('.ah-chip')].find((chip) => chip.textContent.includes('Osman Khalid')));
  expect(lastParams()).toMatchObject({ person: 'Osman Khalid' });
  expect(button('Everyone')).toBeTruthy();
  await typeSearch('pickup');
  expect(lastParams()).toMatchObject({ q: 'pickup', person: 'Osman Khalid', issues: '1' });
  expect([...container.querySelectorAll('.ah-chip')].map((chip) => chip.textContent)).not.toContain('Someone not signed in');
});

test('explains each empty state and lets people clear filters', async () => {
  api.get.mockResolvedValue(page([]));
  await render();
  expect(text()).toContain('Nothing in this period');
  await click(button('Didn’t save'));
  expect(text()).toContain('Nothing failed');
  expect(text()).toContain('Every action in this period saved.');
  await typeSearch('nobody');
  expect(text()).toContain('Nothing matches');
  await click(button('Clear filters'));
  expect(lastParams()).toEqual({ limit: 100 });
  expect(text()).toContain('No activity yet');
});

test('shows grey rows while loading, then a plain timeout message with Try again', async () => {
  let fail;
  api.get.mockImplementationOnce(() => new Promise((resolve, reject) => { fail = reject; }));
  await render();
  expect(container.querySelector('.ah-skeleton')).toBeTruthy();
  expect(text()).toContain('Loading activity…');
  expect(api.get.mock.calls[0][1].timeout).toBe(ACTIVITY_TIMEOUT);
  await act(async () => fail(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })));
  expect(text()).toContain('Activity took too long to load. Nothing is lost. Try again in a moment.');
  await click(button('Try again'));
  expect(container.querySelectorAll('.ah-row')).toHaveLength(3);
});

test('says when the app could not read the history', async () => {
  api.get.mockResolvedValueOnce({ data: { success: true, data: {} } });
  await render();
  expect(text()).toContain('Activity couldn’t load.');
  expect(text()).toContain('The app had a problem reading the history. Nothing is lost.');
});

test('adds new actions on its own when the server signals, with no Refresh button', async () => {
  await render();
  const newer = { ...saved, eventId: 'e4', occurredAt: '2026-12-06T13:58:00.000Z', summary: 'Mariam Haddad added a bag pickup.', actor: { name: 'Mariam Haddad' } };
  api.get.mockResolvedValue(page([newer, saved, failed, yesterday]));
  await act(async () => mockSocket.handlers['activity:recorded']());
  await advance(500);
  const rows = [...container.querySelectorAll('.ah-row')];
  expect(rows).toHaveLength(4);
  expect(rows[0].textContent).toContain('Mariam Haddad added a bag pickup.');
  expect(rows[0].className).toContain('ah-row-fresh');
  expect(button('Refresh')).toBeUndefined();
});

test('holds new actions behind a pill while scrolled down', async () => {
  const main = document.createElement('div');
  main.id = 'main-content';
  main.scrollTo = jest.fn();
  document.body.appendChild(main);
  await render();
  main.scrollTop = 600;
  const newer = { ...saved, eventId: 'e4', occurredAt: '2026-12-06T13:58:00.000Z', summary: 'Mariam Haddad added a bag pickup.' };
  api.get.mockResolvedValue(page([newer, saved, failed, yesterday]));
  await act(async () => mockSocket.handlers['activity:recorded']());
  await advance(500);
  expect(container.querySelectorAll('.ah-row')).toHaveLength(3);
  await click(button('1 new action'));
  expect(container.querySelectorAll('.ah-row')).toHaveLength(4);
  expect(main.scrollTo).toHaveBeenCalled();
  main.remove();
});

test('checks every 30 seconds without the live connection, and says Offline with Retry when that fails', async () => {
  mockSocket.connected = false;
  await render();
  expect(text()).toContain('Live · checks every 30 seconds');
  api.get.mockRejectedValue(new Error('offline'));
  await advance(POLL_OFFLINE);
  expect(text()).toContain('Offline · showing activity up to 18:00');
  expect(container.querySelectorAll('.ah-row')).toHaveLength(3);
  api.get.mockResolvedValue(page([saved, failed, yesterday]));
  await click(button('Retry'));
  expect(text()).toContain('Live');
  expect(text()).not.toContain('Offline');
});

test('pauses while the tab is hidden and catches up on return', async () => {
  await render();
  const calls = api.get.mock.calls.length;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(text()).toContain('Paused · catches up when you return');
  await act(async () => mockSocket.handlers['activity:recorded']());
  await advance(500);
  expect(api.get.mock.calls.length).toBe(calls);
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(api.get.mock.calls.length).toBe(calls + 1);
  expect(text()).toContain('Live · updates on its own');
});

test('loads earlier activity without duplicates and keeps the list when that fails', async () => {
  api.get.mockResolvedValueOnce(page([saved, failed], { nextCursor: 'next' }));
  await render();
  expect(text()).toContain('2+ actions');
  api.get.mockRejectedValueOnce(new Error('down'));
  await click(button('Show earlier activity'));
  expect(text()).toContain('Couldn’t load earlier activity. What’s on screen is unchanged.');
  expect(container.querySelectorAll('.ah-row')).toHaveLength(2);
  api.get.mockResolvedValueOnce(page([failed, yesterday]));
  await click(button('Try again'));
  expect(lastParams()).toMatchObject({ before: 'next' });
  expect(container.querySelectorAll('.ah-row')).toHaveLength(3);
  expect(button('Show earlier activity')).toBeUndefined();
});

test('a successful live check clears an earlier load failure', async () => {
  api.get.mockRejectedValueOnce(new Error('down'));
  await render();
  expect(text()).toContain('Activity couldn’t load.');
  await act(async () => mockSocket.handlers['activity:recorded']());
  await advance(500);
  expect(text()).not.toContain('Activity couldn’t load.');
  expect(container.querySelectorAll('.ah-row')).toHaveLength(3);
});

test('drops entries from before the period when the Dubai day rolls over', async () => {
  await render();
  await click(button('Today'));
  expect(container.querySelectorAll('.ah-row')).toHaveLength(3);
  jest.setSystemTime(Date.parse('2026-12-06T20:30:00Z'));
  const tomorrow = { ...saved, eventId: 'e9', occurredAt: '2026-12-06T20:20:00.000Z', summary: 'Osman Khalid started a new day.' };
  api.get.mockResolvedValue(page([tomorrow]));
  await act(async () => mockSocket.handlers['activity:recorded']());
  await advance(500);
  expect(lastParams()).toMatchObject({ since: '2026-12-06T20:00:00.000Z' });
  const rows = [...container.querySelectorAll('.ah-row')];
  expect(rows).toHaveLength(1);
  expect(rows[0].textContent).toContain('started a new day');
});

test('lets a slow live check finish, then checks once more for signals that arrived meanwhile', async () => {
  await render();
  const calls = api.get.mock.calls.length;
  let finish;
  api.get.mockImplementationOnce((path, options) => new Promise((resolve) => { finish = () => resolve(page([saved, failed, yesterday])); options.signal.addEventListener('abort', () => resolve(null)); }));
  await act(async () => mockSocket.handlers['activity:recorded']());
  await advance(500);
  const signal = api.get.mock.calls.at(-1)[1].signal;
  await act(async () => mockSocket.handlers['activity:recorded']());
  await advance(500);
  await act(async () => mockSocket.handlers['activity:recorded']());
  await advance(500);
  expect(signal.aborted).toBe(false);
  expect(api.get.mock.calls.length).toBe(calls + 1);
  await act(async () => finish());
  await advance(0);
  expect(api.get.mock.calls.length).toBe(calls + 2);
});

test('places a late-arriving older entry in time order and refreshes the notices', async () => {
  await render();
  const late = { ...saved, eventId: 'e25', occurredAt: '2026-12-06T13:00:00.000Z', summary: 'Mariam Haddad saved a late note.' };
  api.get.mockResolvedValue(page([saved, late, failed, yesterday], { coverage: { captureFailures: 2 } }));
  await act(async () => mockSocket.handlers['activity:recorded']());
  await advance(500);
  const rows = [...container.querySelectorAll('.ah-row-text')].map((row) => row.textContent);
  expect(rows).toEqual([
    'Osman Khalid assigned Ahmed to a bag pickup.',
    'Mariam Haddad saved a late note.',
    'Ali Rahman tried to mark a delivery as delivered.',
    'Someone tried to sign in.',
  ]);
  expect(text()).toContain('The app couldn’t record 2 actions recently.');
});

test('drops an earlier-page answer that belongs to a list that has since been replaced', async () => {
  api.get.mockResolvedValueOnce(page([saved, failed], { nextCursor: 'next' }));
  await render();
  let answer;
  api.get.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  await click(button('Show earlier activity'));
  const fresh = { ...saved, eventId: 'e7', occurredAt: '2026-12-06T13:59:00.000Z', summary: 'Mariam Haddad started fresh.' };
  api.get.mockResolvedValueOnce(page([fresh], { nextCursor: 'fresh-next' }));
  await act(async () => mockSocket.handlers['activity:recorded']());
  await advance(500);
  await act(async () => answer(page([yesterday])));
  const rows = [...container.querySelectorAll('.ah-row-text')].map((row) => row.textContent);
  expect(rows).toEqual(['Mariam Haddad started fresh.']);
  expect(button('Show earlier activity')).toBeTruthy();
});

test('restores earlier pages when a live check finds more history than the first load', async () => {
  api.get.mockResolvedValueOnce(page([saved], { storage: { kind: 'disk', issue: 'Stored activity history could not be loaded.' } }));
  await render();
  expect(button('Show earlier activity')).toBeUndefined();
  api.get.mockResolvedValue(page([saved, failed], { nextCursor: 'more' }));
  await act(async () => mockSocket.handlers['activity:recorded']());
  await advance(500);
  expect(container.querySelectorAll('.ah-row')).toHaveLength(2);
  expect(button('Show earlier activity')).toBeTruthy();
});

test('warns plainly about gaps and storage catching up', async () => {
  api.get.mockResolvedValue(page([saved], { coverage: { captureFailures: 3 }, storage: { kind: 'disk', issue: 'Stored activity history could not be loaded.' }, preview: true }));
  readCaptureStatus.mockReturnValue({ droppedEvents: 1 });
  await render();
  expect(text()).toContain('Some activity may be missing. The app couldn’t record 4 actions recently. Everything else is here.');
  expect(text()).toContain('History is catching up. New actions are being kept and will show here shortly.');
  expect(text()).toContain('Preview. These are made-up examples.');
});

test('stops listening and cancels requests when the page closes', async () => {
  let signal;
  api.get.mockImplementationOnce((path, options) => { signal = options.signal; return new Promise(() => {}); });
  await render();
  await act(async () => root.unmount());
  expect(signal.aborted).toBe(true);
  expect(mockSocket.off).toHaveBeenCalledWith('activity:recorded', expect.any(Function));
  root = createRoot(container);
});
