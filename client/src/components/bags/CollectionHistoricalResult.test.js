import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CollectionHistoricalResult from './CollectionHistoricalResult';
import api from '../../utils/api';
jest.mock('../../utils/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
test('historical result submits supplied driver/date/time and original file as multipart evidence', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host), onSaved = jest.fn();
  api.post.mockResolvedValue({ data: { success: true } });
  await act(async () => root.render(<CollectionHistoricalResult record={{ _id: 'record', customerName: 'Sara', updatedAt: '2026-11-30T04:00:00Z' }} drivers={[{ _id: 'driver', name: 'Aqib' }]} onClose={() => {}} onSaved={onSaved} />));
  async function change(id, value) { await act(async () => { const node = document.getElementById(id); const proto = node.tagName === 'SELECT' ? HTMLSelectElement.prototype : node.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(node, value); node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }); }
  await change('history-date', '2026-11-28'); await change('history-time', '06:27'); await change('history-driver', 'driver'); await change('history-source', 'https://docs.google.com/spreadsheets/d/fixture/edit'); await change('history-reason', 'Historical sheet row 3');
  const photo = new File(['fixture'], 'source.jpeg', { type: 'image/jpeg' });
  await act(async () => { const node = document.getElementById('history-photo'); Object.defineProperty(node, 'files', { value: [photo], configurable: true }); node.dispatchEvent(new Event('change', { bubbles: true })); });
  await act(async () => document.getElementById('collection-history-title').parentElement.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  const [url, body] = api.post.mock.calls[0]; expect(url).toBe('/collections/historical-result'); expect(body.get('time')).toBe('06:27'); expect(body.get('driverId')).toBe('driver'); expect(body.get('photo')).toBe(photo); expect(body.get('expectedUpdatedAt')).toBe('2026-11-30T04:00:00Z'); expect(onSaved).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount()); host.remove(); jest.clearAllMocks();
});
