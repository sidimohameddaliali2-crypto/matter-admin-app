import { queueCollectionAttemptOffline } from './offlineStorage';

// Exercise the IDB request/transaction ordering explicitly. Request success may
// precede transaction abort; it must never be treated as committed evidence.
let transaction, additions, openRequest, db;
beforeEach(() => {
  additions = [];
  transaction = { objectStore: jest.fn(store => ({ add: jest.fn(value => {
    const request = { result: additions.length + 1 };
    additions.push({ store, value, request }); return request;
  }) })), abort: jest.fn(() => transaction.onabort()) };
  db = { transaction: jest.fn(() => transaction), close: jest.fn() };
  openRequest = { result: db };
  Object.defineProperty(global, 'indexedDB', { configurable: true, value: { open: jest.fn(() => openRequest) } });
});
afterEach(() => { delete global.indexedDB; });
const attempt = { deliveryId: 'collection-1', kind: 'collection_completion', eventId: 'event-1', occurredAt: '2026-12-04T03:00:00Z', noBagsAvailable: false, status: 'collected' };
async function start(input = attempt, photo = 'data:image/jpeg;base64,original') {
  const promise = queueCollectionAttemptOffline(input, photo);
  openRequest.onsuccess();
  await Promise.resolve();
  return { promise };
}

test('photo and replay instruction share one transaction and resolve only after commit', async () => {
  const { promise } = await start();
  const saved = jest.fn(); promise.then(saved);
  expect(db.transaction).toHaveBeenCalledWith(['offlinePhotos', 'syncQueue'], 'readwrite');
  expect(additions).toHaveLength(1);
  additions[0].request.onsuccess();
  expect(additions[1].value).toMatchObject({ ...attempt, photoId: 1, syncStatus: 'pending', retries: 0 });
  expect(additions[0].value.photoDataUrl).toBe('data:image/jpeg;base64,original');
  additions[1].request.onsuccess();
  await Promise.resolve(); expect(saved).not.toHaveBeenCalled();
  transaction.oncomplete();
  await expect(promise).resolves.toEqual({ photoId: 1, queueId: 2 });
});

test('a transaction abort after successful add requests rejects device-saved success', async () => {
  const { promise } = await start();
  additions[0].request.onsuccess(); additions[1].request.onsuccess();
  const failure = new Error('Device storage quota exceeded');
  transaction.error = failure;
  const rejected = expect(promise).rejects.toBe(failure);
  transaction.onabort();
  await rejected;
});

test('a no-bag attempt commits without attaching an unrelated photo', async () => {
  const { promise } = await start({ ...attempt, noBagsAvailable: true, status: 'completed' }, null);
  expect(additions).toHaveLength(1); expect(additions[0].store).toBe('syncQueue');
  expect(additions[0].value).toMatchObject({ photoId: null, noBagsAvailable: true, occurredAt: attempt.occurredAt });
  additions[0].request.onsuccess(); transaction.oncomplete();
  await expect(promise).resolves.toEqual({ photoId: null, queueId: 1 });
});

test('synchronous queue-write failure aborts the transaction that contains the photo', async () => {
  const { promise } = await start();
  const failure = new Error('Queue write failed');
  transaction.objectStore.mockImplementation(store => ({ add: () => { if (store === 'syncQueue') throw failure; } }));
  const rejected = expect(promise).rejects.toBe(failure);
  additions[0].request.onsuccess();
  await rejected; expect(transaction.abort).toHaveBeenCalledTimes(1);
});
