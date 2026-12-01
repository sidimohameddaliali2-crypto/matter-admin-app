import { configureStore } from '@reduxjs/toolkit';
import api from '../../utils/api';
import reducer, { fetchDeliveryById, setCurrentDelivery } from './deliverySlice';

jest.mock('../../utils/api', () => ({ __esModule: true, default: { get: jest.fn() } }));

const fixture = (id) => ({
  data: { success: true, data: {
    delivery: { _id: id, status: 'delivered', proof: { images: ['https://fixture.invalid/' + id] } },
    bags: [{ bagId: 'bag-' + id }],
  } },
});

test.each(['success', 'failure'])('an obsolete detail %s preserves the newer delivery, proof and bags', async (outcome) => {
  const store = configureStore({ reducer });
  let resolveOld, rejectOld;
  api.get.mockReturnValueOnce(new Promise((resolve, reject) => { resolveOld = resolve; rejectOld = reject; }));
  const old = store.dispatch(fetchDeliveryById('old'));
  api.get.mockResolvedValueOnce(fixture('new'));
  await store.dispatch(fetchDeliveryById('new')).unwrap();
  const selected = store.getState();
  expect(selected.currentDelivery).toMatchObject(fixture('new').data.data.delivery);
  expect(selected.currentDeliveryBags).toEqual([{ bagId: 'bag-new' }]);
  if (outcome === 'success') resolveOld(fixture('old'));
  else rejectOld(new Error('old record unavailable'));
  await old;
  expect(store.getState()).toEqual(selected);
});

test('a delayed staff detail cannot replace a delivery selected in the driver app', async () => {
  const store = configureStore({ reducer });
  let resolveOld;
  api.get.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
  const old = store.dispatch(fetchDeliveryById('staff-detail'));
  const driverSelection = { _id: 'driver-selection', status: 'on_route' };
  store.dispatch(setCurrentDelivery(driverSelection));
  resolveOld(fixture('staff-detail'));
  await old;
  expect(store.getState().currentDelivery).toEqual(driverSelection);
  expect(store.getState().currentDeliveryBags).toEqual([]);
});

test('a response with the wrong delivery identity cannot populate the full page', async () => {
  const store = configureStore({ reducer });
  api.get.mockResolvedValueOnce(fixture('unexpected'));
  await expect(store.dispatch(fetchDeliveryById('requested')).unwrap()).rejects.toMatchObject({
    message: 'Delivery response does not match the requested record',
  });
  expect(store.getState().currentDelivery).toBeNull();
  expect(store.getState().currentDeliveryBags).toEqual([]);
});
