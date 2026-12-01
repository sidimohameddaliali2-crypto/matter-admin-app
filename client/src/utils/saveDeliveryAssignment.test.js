import api from './api';
import saveDeliveryAssignment from './saveDeliveryAssignment';

jest.mock('./api', () => ({ __esModule: true, default: { patch: jest.fn() } }));

test('concurrent submissions and lost responses reuse one key for the same driver and selection', async () => {
  api.patch.mockRejectedValueOnce(new Error('response lost'))
    .mockRejectedValueOnce({ response: { status: 429 } })
    .mockResolvedValueOnce({ status: 200 })
    .mockResolvedValueOnce({ status: 200 });
  const payload = { deliveryIds: ['two', 'one'], driverId: 'driver-a' };
  const first = saveDeliveryAssignment('assign', payload);
  expect(saveDeliveryAssignment('assign', { ...payload, deliveryIds: ['one', 'two'] })).toBe(first);
  await expect(first).rejects.toThrow('response lost');
  await expect(saveDeliveryAssignment('assign', payload)).rejects.toMatchObject({ response: { status: 429 } });
  await saveDeliveryAssignment('assign', { ...payload, deliveryIds: ['one', 'two'] });
  await saveDeliveryAssignment('assign', { ...payload, driverId: 'driver-b' });
  const [before, throttled, retry, other] = api.patch.mock.calls;
  expect(before[0]).toBe('/deliveries/assign-driver');
  expect(before[1].operationId).toEqual(expect.any(String));
  expect(throttled[1].operationId).toBe(before[1].operationId);
  expect(retry[1].operationId).toBe(before[1].operationId);
  expect(other[1].operationId).not.toBe(before[1].operationId);
});

test('rejected and confirmed attempts are released for a new explicit action', async () => {
  api.patch.mockClear().mockRejectedValueOnce({ response: { status: 409 } })
    .mockResolvedValue({ status: 200 });
  const payload = { deliveryIds: ['unassign-this'] };
  await expect(saveDeliveryAssignment('unassign', payload)).rejects.toMatchObject({ response: { status: 409 } });
  await saveDeliveryAssignment('unassign', payload);
  await saveDeliveryAssignment('unassign', payload);
  expect(new Set(api.patch.mock.calls.map(([, body]) => body.operationId)).size).toBe(3);
});
