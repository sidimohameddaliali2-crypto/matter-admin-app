import { queueCollectionAttemptOffline } from './offlineStorage';
import { syncOfflineData } from './offlineSync';

// Persist the photo and attempt before showing success, online or offline.
// Replays reuse the same event ID and the original attempt clock.
export async function queueCollectionCompletion(deliveryId, { photo, noBagsAvailable = false, expectedScheduledTime }) {
  if (!deliveryId || (!noBagsAvailable && !photo)) throw new Error('Capture a collection proof photo first.');
  const eventId = window.crypto?.randomUUID?.() || `collection-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const occurredAt = new Date().toISOString();
  await queueCollectionAttemptOffline({ kind: 'collection_completion', deliveryId, eventId, occurredAt, expectedScheduledTime,
    noBagsAvailable, status: noBagsAvailable ? 'completed' : 'collected',
    notes: noBagsAvailable ? 'No bag outside at collection location' : 'Collected with photo proof' }, photo || null);
  if (navigator.onLine) syncOfflineData().catch(() => {});
  return { queued: true, eventId };
}
