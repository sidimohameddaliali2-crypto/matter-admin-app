import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { isActionOverdue, useServiceResource } from './serviceUtils';
import api from '../../utils/api';
jest.mock('../../utils/api', () => ({ __esModule: true, default: { get: jest.fn() } }));
global.IS_REACT_ACT_ENVIRONMENT = true;
let root, container;
function Evidence({ path, category = '', options }) {
  const resource = useServiceResource(path, { categoryId: category }, 0, options);
  return <div data-updated={resource.updatedAt || ''} data-refreshing={resource.refreshing}>{resource.data?.text}{resource.loading && <p>Loading</p>}{resource.error && <p role="alert">{resource.error}</p>}<button onClick={resource.refresh}>Refresh</button></div>;
}
beforeEach(() => { jest.clearAllMocks(); container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); jest.useRealTimers(); });
test('switching issue identity immediately hides prior evidence and a failed fetch never restores it', async () => {
  api.get.mockResolvedValueOnce({ data: { data: { text: 'Previous customer private evidence' } } });
  await act(async () => root.render(<Evidence path="/issues/one"/>));
  expect(container.textContent).toContain('Previous customer private evidence');
  let reject;
  api.get.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  await act(async () => root.render(<Evidence path="/issues/two"/>));
  expect(container.textContent).not.toContain('Previous customer private evidence');
  await act(async () => reject({ response: { data: { message: 'New issue unavailable' } } }));
  expect(container.textContent).not.toContain('Previous customer private evidence');
  expect(container.querySelector('[role="alert"]').textContent).toContain('New issue unavailable');
});
test('same-identity failed refresh retains that records last successful evidence', async () => {
  api.get.mockResolvedValueOnce({ data: { data: { text: 'Current customer evidence' } } });
  await act(async () => root.render(<Evidence path="/issues/one"/>));
  api.get.mockRejectedValueOnce({ response: { data: { message: 'Refresh unavailable' } } });
  await act(async () => container.querySelector('button').click());
  expect(container.textContent).toContain('Current customer evidence');
  expect(container.textContent).toContain('Refresh unavailable');
});
test.each([401, 403, 404])('a %s refresh clears protected cached evidence when access or the record is lost', async status => {
  api.get.mockResolvedValueOnce({ data: { data: { text: 'Previously permitted private evidence' } } });
  await act(async () => root.render(<Evidence path="/customers/one" />));
  expect(container.textContent).toContain('Previously permitted private evidence');
  api.get.mockRejectedValueOnce({ response: { status, data: { message: 'This record is no longer available to you' } } });
  await act(async () => container.querySelector('button').click());
  expect(container.textContent).not.toContain('Previously permitted private evidence');
  expect(container.firstChild.dataset.updated).toBe('');
  expect(container.textContent).toContain('This record is no longer available to you');
});
test('a changed filter is a new data identity and cannot retain another scope', async () => {
  api.get.mockResolvedValueOnce({ data: { data: { text: 'Delivery-only cases' } } });
  await act(async () => root.render(<Evidence path="/issues" category="delivery"/>));
  api.get.mockRejectedValueOnce({ response: { data: { message: 'Filtered scope unavailable' } } });
  await act(async () => root.render(<Evidence path="/issues" category="renewal"/>));
  expect(container.textContent).not.toContain('Delivery-only cases');
});
test('an overdue customer promise remains overdue when an internal due time is later', () => {
  const now = new Date('2026-11-06T10:00:00Z');
  expect(isActionOverdue({ status: 'waiting', dueAt: '2026-11-06T12:00:00Z', promisedDueAt: '2026-11-06T09:00:00Z' }, now)).toBe(true);
  expect(isActionOverdue({ status: 'assigned', dueAt: '2026-11-06T12:00:00Z' }, now)).toBe(false);
  expect(isActionOverdue({ status: 'completed', promisedDueAt: '2026-11-06T09:00:00Z' }, now)).toBe(false);
});
test('changing customer aborts the old request and ignores its late response', async () => {
  let finishOld;
  api.get.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }));
  await act(async () => root.render(<Evidence path="/customers/old" />));
  const oldSignal = api.get.mock.calls[0][1].signal;
  api.get.mockResolvedValueOnce({ data: { data: { text: 'Correct current customer' } } });
  await act(async () => root.render(<Evidence path="/customers/current" />));
  expect(oldSignal.aborted).toBe(true);
  await act(async () => finishOld({ data: { data: { text: 'Wrong late customer' } } }));
  expect(container.textContent).toContain('Correct current customer');
  expect(container.textContent).not.toContain('Wrong late customer');
});
test('visible-tab polling updates saved records without overlapping a pending read', async () => {
  jest.useFakeTimers();
  const visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  try {
    api.get.mockResolvedValueOnce({ data: { data: { text: 'First capture' } } });
    await act(async () => root.render(<Evidence path="/conversations" options={{ refreshIntervalMs: 15000, revalidateOnFocus: true }} />));
    const checked = container.firstChild.dataset.updated;
    let finishPoll;
    api.get.mockImplementationOnce(() => new Promise(resolve => { finishPoll = resolve; }));
    await act(async () => jest.advanceTimersByTime(15000));
    expect(container.textContent).toContain('First capture');
    expect(container.firstChild.dataset.refreshing).toBe('true');
    await act(async () => jest.advanceTimersByTime(30000));
    expect(api.get).toHaveBeenCalledTimes(2);
    await act(async () => finishPoll({ data: { data: { text: 'New capture' } } }));
    expect(container.textContent).toContain('New capture');
    expect(Number(container.firstChild.dataset.updated)).toBeGreaterThan(Number(checked));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    await act(async () => jest.advanceTimersByTime(30000));
    expect(api.get).toHaveBeenCalledTimes(2);
    api.get.mockResolvedValueOnce({ data: { data: { text: 'Latest after returning' } } });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(container.textContent).toContain('Latest after returning');
  } finally {
    if (visibility) Object.defineProperty(document, 'visibilityState', visibility);
    else delete document.visibilityState;
  }
});
test('failed background refresh preserves the last success time and the error until recovery', async () => {
  jest.useFakeTimers();
  api.get.mockResolvedValueOnce({ data: { data: { text: 'Saved evidence' } } });
  await act(async () => root.render(<Evidence path="/conversations/one" options={{ refreshIntervalMs: 15000 }} />));
  const checked = container.firstChild.dataset.updated;
  api.get.mockRejectedValueOnce(new Error('Capture unavailable'));
  await act(async () => jest.advanceTimersByTime(15000));
  expect(container.textContent).toContain('Saved evidence');
  expect(container.textContent).toContain('Capture unavailable');
  expect(container.firstChild.dataset.updated).toBe(checked);
  let recover;
  api.get.mockImplementationOnce(() => new Promise(resolve => { recover = resolve; }));
  await act(async () => container.querySelector('button').click());
  expect(container.textContent).toContain('Capture unavailable');
  await act(async () => recover({ data: { data: { text: 'Recovered evidence' } } }));
  expect(container.textContent).toContain('Recovered evidence');
  expect(container.textContent).not.toContain('Capture unavailable');
});
test('a command-triggered refresh cancels an earlier poll and cannot be overwritten by its late response', async () => {
  jest.useFakeTimers();
  api.get.mockResolvedValueOnce({ data: { data: { text: 'Before the command' } } });
  await act(async () => root.render(<Evidence path="/requests/one" options={{ refreshIntervalMs: 15000 }} />));
  let finishOldRead;
  api.get.mockImplementationOnce(() => new Promise(resolve => { finishOldRead = resolve; }));
  await act(async () => jest.advanceTimersByTime(15000));
  const staleSignal = api.get.mock.calls[1][1].signal;
  api.get.mockResolvedValueOnce({ data: { data: { text: 'Confirmed state after the command' } } });
  await act(async () => container.querySelector('button').click());
  expect(staleSignal.aborted).toBe(true);
  expect(api.get).toHaveBeenCalledTimes(3);
  expect(container.textContent).toContain('Confirmed state after the command');
  await act(async () => finishOldRead({ data: { data: { text: 'Old in-flight state' } } }));
  expect(container.textContent).toContain('Confirmed state after the command');
  expect(container.textContent).not.toContain('Old in-flight state');
});
