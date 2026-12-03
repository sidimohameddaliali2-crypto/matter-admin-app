import { queueCollectionCompletion } from './collectionCompletion';
import { queueCollectionAttemptOffline } from './offlineStorage';
import { syncOfflineData } from './offlineSync';
jest.mock('./offlineStorage', () => ({ queueCollectionAttemptOffline: jest.fn() }));
jest.mock('./offlineSync', () => ({ syncOfflineData: jest.fn() }));
beforeEach(() => { jest.clearAllMocks(); queueCollectionAttemptOffline.mockResolvedValue({ queueId: 1 }); syncOfflineData.mockResolvedValue({}); Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }); });
test('collection attempt is durably queued with original clock, outcome and proof before returning success', async () => {
  await expect(queueCollectionCompletion('d1', { photo: 'data:image/jpeg;base64,proof' })).resolves.toMatchObject({ queued: true });
  expect(queueCollectionAttemptOffline).toHaveBeenCalledWith(expect.objectContaining({ deliveryId: 'd1', kind: 'collection_completion', eventId: expect.any(String), occurredAt: expect.any(String), noBagsAvailable: false, status: 'collected' }), 'data:image/jpeg;base64,proof');
  expect(syncOfflineData).not.toHaveBeenCalled();
});
test('a failed local commit cannot claim success or start sync', async () => {
  queueCollectionAttemptOffline.mockRejectedValue(new Error('Storage full'));
  await expect(queueCollectionCompletion('d1', { photo: 'proof' })).rejects.toThrow('Storage full');
  expect(syncOfflineData).not.toHaveBeenCalled();
});
test('no-bag outcome queues separately without inventing a proof photo or collected result', async () => {
  await queueCollectionCompletion('d1', { noBagsAvailable: true });
  expect(queueCollectionAttemptOffline).toHaveBeenCalledWith(expect.objectContaining({ noBagsAvailable: true, status: 'completed' }), null);
  await expect(queueCollectionCompletion('d1', {})).rejects.toThrow('photo');
});
