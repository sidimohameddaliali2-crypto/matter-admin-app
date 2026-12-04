import { configureStore } from '@reduxjs/toolkit';
import reducer, { fetchDriverDeliveries } from './driverMobileSlice';
import api from '../../utils/api';
import { getQueueItemsByStatus } from '../../utils/offlineStorage';
jest.mock('../../utils/api', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('../../utils/offlineStorage', () => ({ getQueueItemsByStatus: jest.fn() }));
beforeEach(() => { api.get.mockReset(); getQueueItemsByStatus.mockResolvedValue([]); });

test('fallback requests the driver feed and retains all pages of overdue collections', async () => {
  const stop = { _id: 'overdue-collection', type: 'Collection', status: 'assigned', scheduledTime: '2026-12-03T20:00:00Z' };
  api.get.mockRejectedValueOnce(new Error('Primary endpoint unavailable'))
    .mockResolvedValueOnce({ data: { success: true, data: { deliveries: [stop], pagination: { pages: 2 } } } })
    .mockResolvedValueOnce({ data: { success: true, data: { deliveries: [{ ...stop, _id: 'page-two' }] } } });
  const store = configureStore({ reducer: { driverMobile: reducer } });
  await store.dispatch(fetchDriverDeliveries());
  expect(api.get).toHaveBeenNthCalledWith(2, '/deliveries', { params: expect.objectContaining({ driverFeed: '1', page: 1, limit: 500 }) });
  expect(api.get).toHaveBeenNthCalledWith(3, '/deliveries', { params: expect.objectContaining({ driverFeed: '1', page: 2, limit: 500 }) });
  expect(store.getState().driverMobile.deliveries.map(x => x._id)).toEqual(['overdue-collection', 'page-two']);
});

test.each(['collected', 'completed'])('a committed %s attempt with a lost acknowledgement stays visible until the queue clears', async status => {
  const stop = { _id: 'lost-response', type: 'Collection', status, scheduledTime: '2026-12-03T20:00:00Z', driver: 'own-driver' };
  getQueueItemsByStatus.mockResolvedValue([{ kind: 'collection_completion', deliveryId: stop._id, syncStatus: 'failed' }]);
  api.get.mockImplementation(async url => url === '/deliveries/driver/today'
    ? { data: { success: true, data: { deliveries: [] } } }
    : { data: { success: true, data: { delivery: stop } } });
  const store = configureStore({ reducer: { driverMobile: reducer } });
  await store.dispatch(fetchDriverDeliveries());
  expect(store.getState().driverMobile.deliveries.map(x => x._id)).toEqual([stop._id]);
  getQueueItemsByStatus.mockResolvedValue([]);
  await store.dispatch(fetchDriverDeliveries());
  expect(store.getState().driverMobile.deliveries).toEqual([]);
});

test('queue recovery cannot restore access to a reassigned collection or consume its pending result', async () => {
  getQueueItemsByStatus.mockResolvedValue([{ kind: 'collection_completion', deliveryId: 'reassigned' }]);
  api.get.mockResolvedValueOnce({ data: { success: true, data: { deliveries: [] } } }).mockRejectedValueOnce({ response: { status: 403 } });
  const store = configureStore({ reducer: { driverMobile: reducer } });
  await store.dispatch(fetchDriverDeliveries());
  expect(store.getState().driverMobile.deliveries).toEqual([]);
  expect(getQueueItemsByStatus).toHaveBeenCalledTimes(3);
});

test('a device queue read failure keeps the confirmed assigned feed and reports a separate warning', async () => {
  const stop = { _id: 'confirmed-assignment', type: 'Collection', status: 'assigned' };
  api.get.mockResolvedValue({ data: { success: true, data: { deliveries: [stop] } } });
  getQueueItemsByStatus.mockRejectedValue(new Error('Device storage unavailable'));
  const store = configureStore({ reducer: { driverMobile: reducer } });
  await store.dispatch(fetchDriverDeliveries());
  expect(store.getState().driverMobile.deliveries.map(x => x._id)).toEqual([stop._id]);
  expect(store.getState().driverMobile.error).toBeNull();
  expect(store.getState().driverMobile.queueWarning).toMatch(/Could not check updates/);
  getQueueItemsByStatus.mockResolvedValue([]);
  await store.dispatch(fetchDriverDeliveries());
  expect(store.getState().driverMobile.queueWarning).toBeNull();
});
