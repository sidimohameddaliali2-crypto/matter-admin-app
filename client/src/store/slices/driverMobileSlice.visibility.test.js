import { configureStore } from '@reduxjs/toolkit';
import reducer, { fetchDriverDeliveries } from './driverMobileSlice';
import api from '../../utils/api';
jest.mock('../../utils/api', () => ({ __esModule: true, default: { get: jest.fn() } }));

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
