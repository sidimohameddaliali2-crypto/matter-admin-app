import api from './api';
import saveRoutePlan from './saveRoutePlan';

jest.mock('./api', () => ({ __esModule: true, default: { post: jest.fn() } }));

test('a lost response replays the reviewed route, while an edited order is a separate action', async () => {
  const pending = { current: null };
  const plan = {
    routes: [{ driverId: 'driver-fixture', stops: [{ deliveryId: 'stop-a' }, { deliveryId: 'stop-b' }] }],
    handoffs: [{ deliveryIds: ['stop-a'], routeOrder: 2 }],
    kitchenReturns: [{ driverId: 'driver-fixture', routeOrder: 3 }],
  };
  const original = JSON.parse(JSON.stringify(plan));
  const revised = { ...plan, routes: [{ ...plan.routes[0], stops: [...plan.routes[0].stops].reverse() }] };
  api.post.mockRejectedValueOnce(new Error('response lost'))
    .mockResolvedValueOnce({ data: { replayed: true } })
    .mockResolvedValueOnce({ data: { replayed: false } });
  await expect(saveRoutePlan(pending, plan)).rejects.toThrow('response lost');
  await expect(saveRoutePlan(pending, original)).resolves.toEqual({ data: { replayed: true } });
  await saveRoutePlan(pending, revised);
  const [submitted, replay, reordered] = api.post.mock.calls;
  expect(submitted).toEqual(['/deliveries/optimize-routes/apply', { ...original, operationId: expect.any(String) }]);
  expect(replay).toEqual(submitted);
  expect(reordered[1]).toEqual({ ...revised, operationId: expect.any(String) });
  expect(reordered[1].operationId).not.toBe(submitted[1].operationId);
  expect(plan).toEqual(original);
});

test('editing an unacknowledged plan starts a distinct request', async () => {
  api.post.mockClear().mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({});
  const pending = { current: null };
  const original = { routes: [{ driverId: 'first', stops: [{ deliveryId: 'stop-a' }] }] };
  const changed = { routes: [{ driverId: 'replacement', stops: [{ deliveryId: 'stop-a' }] }] };
  await expect(saveRoutePlan(pending, original)).rejects.toThrow('timeout');
  await saveRoutePlan(pending, changed);
  expect(api.post.mock.calls[1][1].operationId).not.toBe(api.post.mock.calls[0][1].operationId);
  expect(api.post.mock.calls[1][1].routes).toEqual(changed.routes);
});
