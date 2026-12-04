
import { uploadPhoto } from './fileUpload';
import api from '../utils/api';
import { requireDeliveryConfirmation } from './deliveryConfirmation';
import {
  getPendingPhotos,
  getPendingSyncQueue,
  markPhotoSynced,
  saveQueuedPhotoUpload,
  markQueueItemSynced,
  cleanupOldPhotos,
  cleanupOldQueueItems,
  updateQueueItemSyncStatus,
  getQueueItemsByStatus
} from './offlineStorage';

let isSyncing = false;
let syncCallbacks = [];
let autoSyncTimer = null;
let autoRetryTimer = null;
const MAX_RETRIES = 10;
const RETRY_DELAYS = [1000, 5000, 30000, 5 * 60000, 10 * 60000];
const STALE_SYNC_MS = 2 * 60000;
export const syncAttemptTime = value => typeof value === 'number' ? value : Date.parse(value) || 0;

/**
 * Register callback for sync status updates
 * @param {function} callback - Called with sync status
 */
export const onSyncStatusChange = (callback) => {
  syncCallbacks.push(callback);
  return () => {
    syncCallbacks = syncCallbacks.filter(cb => cb !== callback);
  };
};

const notifyListeners = (status) => {
  syncCallbacks.forEach(callback => {
    try {
      callback(status);
    } catch (error) {
      console.error('Sync callback error:', error);
    }
  });
};

/**
 * Upload a single photo
 * @param {object} photo - Photo object from IndexedDB
 * @returns {Promise<string>} Uploaded photo URL
 */
const uploadSinglePhoto = async (photo) => {
  try {
    console.log('📤 Uploading photo for delivery:', photo.deliveryId);
    const photoUrl = await uploadPhoto(photo.photoDataUrl);
    console.log('✅ Photo uploaded successfully:', photoUrl);
    return photoUrl;
  } catch (error) {
    console.error('❌ Failed to upload photo:', error);
    throw error;
  }
};

/**
 * Process a single delivery update
 * @param {object} queueItem - Queue item from IndexedDB
 * @param {string} photoUrl - Uploaded photo URL (if applicable)
 */
const processDeliveryUpdate = async (queueItem, photoUrl = null) => {
  try {
    console.log('📤 Processing delivery update:', queueItem.deliveryId);

    if (queueItem.kind === 'collection_completion') {
      await updateQueueItemSyncStatus(queueItem.id, 'syncing');
      const response = await api.post(`/deliveries/${queueItem.deliveryId}/collect`, {
        eventId: queueItem.eventId, occurredAt: queueItem.occurredAt || queueItem.timestamp,
        expectedScheduledTime: queueItem.expectedScheduledTime,
        noBagsAvailable: queueItem.noBagsAvailable, photoUrl, notes: queueItem.notes
      });
      requireDeliveryConfirmation({ ...response.data, delivery: response.data?.data?.delivery || response.data?.delivery }, queueItem.deliveryId, queueItem.noBagsAvailable ? 'completed' : 'collected');
      return;
    }
    if(queueItem.kind==='bag_collection'){
      await updateQueueItemSyncStatus(queueItem.id,'syncing');
      for(const bagId of queueItem.bagIds||[]){
        await api.post('/bag-operations/movements',{bagId,action:'collect',eventId:queueItem.eventId+':'+bagId,occurredAt:queueItem.timestamp,note:'Physical customer pickup; pending warehouse receipt.'});
      }
      await updateQueueItemSyncStatus(queueItem.id,'synced');
      return;
    }
    await updateQueueItemSyncStatus(queueItem.id, 'syncing');

    const updateData = {
      deliveryId: queueItem.deliveryId,
      status: queueItem.status,
      proof: queueItem.proof && { ...queueItem.proof }
    };

    const bagIds = queueItem.bagIds || (queueItem.bagId ? [queueItem.bagId] : []);

    if (photoUrl && updateData.proof) {
      updateData.proof.images = [photoUrl];
      updateData.proof.photoUrl = photoUrl;
    }

    console.log('📤 Sending delivery update to server:', {
      deliveryId: queueItem.deliveryId,
      status: updateData.status,
      hasProof: !!updateData.proof,
      photoUrl: updateData.proof?.photoUrl
    });
    
    const deliveryResponse = await api.patch(`/deliveries/${queueItem.deliveryId}/status`, {
      status: updateData.status,
      proof: updateData.proof,
      bagIds,
      bagId: queueItem.proof?.type === 'bag_collection' ? undefined : bagIds[0],
      operationId: `web-offline:${queueItem.id}:${queueItem.timestamp || ''}`
    });
    requireDeliveryConfirmation(deliveryResponse.data, queueItem.deliveryId, updateData.status);

    console.log('✅ Delivery update response:', {
      success: deliveryResponse.data?.success,
      deliveryId: deliveryResponse.data?.delivery?._id,
      status: deliveryResponse.data?.delivery?.status
    });

    await updateQueueItemSyncStatus(queueItem.id, 'synced');
    console.log('✅ Delivery update processed successfully');
  } catch (error) {
    console.error('❌ Failed to process delivery update:', {
      deliveryId: queueItem.deliveryId,
      error: error.response?.data || error.message,
      fullError: error
    });
    await updateQueueItemSyncStatus(queueItem.id, 'failed', error.message);
    throw error;
  }
};

/**
 * Sync all pending photos and deliveries
 * @returns {Promise<{success: number, failed: number}>}
 */
export const syncOfflineData = async () => {
  if (isSyncing) {
    console.log('⏳ Sync already in progress');
    return { success: 0, failed: 0 };
  }

  if (!navigator.onLine) {
    console.log('🔴 Cannot sync - offline');
    return { success: 0, failed: 0 };
  }

  isSyncing = true;
  let successCount = 0;
  let failedCount = 0;

  try {
    notifyListeners({ syncing: true, progress: 0 });
    const interrupted = await getQueueItemsByStatus('syncing');
    for (const item of interrupted) {
      if (Date.now() - syncAttemptTime(item.lastSyncAttempt) >= STALE_SYNC_MS) {
        await updateQueueItemSyncStatus(item.id, 'pending');
      }
    }

    const [pendingPhotos, pendingQueue] = await Promise.all([
      getPendingPhotos(),
      getPendingSyncQueue()
    ]);

    const totalItems = pendingPhotos.length + pendingQueue.length;
    
    if (totalItems === 0) {
      console.log('✅ No pending items to sync');
      notifyListeners({ syncing: false, progress: 100 });
      return { success: 0, failed: 0 };
    }

    console.log(`🔄 Starting sync: ${pendingPhotos.length} photos, ${pendingQueue.length} deliveries`);

    const photoMap = new Map();
    pendingPhotos.forEach(photo => {
      if (!photoMap.has(photo.deliveryId)) {
        photoMap.set(photo.deliveryId, []);
      }
      photoMap.get(photo.deliveryId).push(photo);
    });

    const retained = await Promise.all(['failed', 'syncing'].map(status => getQueueItemsByStatus(status)));
    const allQueueItems = [...pendingQueue, ...retained.flat()];
    const reservedPhotoIds = new Set(allQueueItems.map(item => item.photoId).filter(id => id != null));
    const needsLegacyPhoto = item => item.photoId == null && item.kind !== 'bag_collection' && item.kind !== 'collection_completion'
      && item.proof?.type !== 'bag_collection' && item.status === 'delivered';
    let processedItems = 0;

    for (const queueItem of pendingQueue) {
      let submissionStarted = false;
      try {
        const deliveryPhotos = photoMap.get(queueItem.deliveryId) || [];
        let uploadedPhotoUrl = queueItem.uploadedPhotoUrl;
        let uploadedPhotoId = queueItem.photoId;
        let photo;
        if (uploadedPhotoId != null) {
          photo = deliveryPhotos.find(item => item.id === uploadedPhotoId);
          if (!photo && !uploadedPhotoUrl) throw new Error('The original queued delivery photo is unavailable.');
        } else if (needsLegacyPhoto(queueItem)) {
          const available = deliveryPhotos.filter(item => !reservedPhotoIds.has(item.id));
          const competing = allQueueItems.some(item => item.id !== queueItem.id
            && item.deliveryId === queueItem.deliveryId && needsLegacyPhoto(item));
          if (available.length && (competing || available.some(item => item.photoDataUrl !== available[0].photoDataUrl))) {
            throw new Error('Cannot identify the original photo for this legacy delivery update.');
          }
          photo = available[0];
          const proof = queueItem.proof;
          if (!photo && ['photo_only', 'qr_and_photo'].includes(proof?.type)
            && !proof.photoUrl && !proof.images?.length) {
            throw new Error('The original queued delivery photo is unavailable.');
          }
        }
        if (photo && !uploadedPhotoUrl) {
          const url = await uploadSinglePhoto(photo);
          uploadedPhotoId = photo.id;
          uploadedPhotoUrl = await saveQueuedPhotoUpload(queueItem.id, photo.id, url);
          reservedPhotoIds.add(photo.id);
          successCount++;
        }

        submissionStarted = true;
        await processDeliveryUpdate(queueItem, uploadedPhotoUrl);
        await markQueueItemSynced(queueItem.id);
        if (uploadedPhotoId != null) await markPhotoSynced(uploadedPhotoId);
        successCount++;

        processedItems++;
        const progress = Math.round((processedItems / totalItems) * 100);
        notifyListeners({ syncing: true, progress, successCount, failedCount });

      } catch (error) {
        if (!submissionStarted) await updateQueueItemSyncStatus(queueItem.id, 'failed', error.message);
        console.error('Failed to process queue item:', error);
        failedCount++;
      }
    }

    const processedDeliveryIds = new Set(allQueueItems.map(q => q.deliveryId));
    const orphanedPhotos = pendingPhotos.filter(p => !processedDeliveryIds.has(p.deliveryId));

    for (const photo of orphanedPhotos) {
      try {
        await uploadSinglePhoto(photo);
        await markPhotoSynced(photo.id);
        successCount++;
        
        processedItems++;
        const progress = Math.round((processedItems / totalItems) * 100);
        notifyListeners({ syncing: true, progress, successCount, failedCount });
      } catch (error) {
        console.error('Orphaned photo upload failed:', error);
        failedCount++;
      }
    }

    await Promise.all([
      cleanupOldPhotos(),
      cleanupOldQueueItems()
    ]);

    console.log(`✅ Sync complete: ${successCount} succeeded, ${failedCount} failed`);
    notifyListeners({ 
      syncing: false, 
      progress: 100, 
      successCount, 
      failedCount,
      completed: true 
    });

    return { success: successCount, failed: failedCount };

  } catch (error) {
    console.error('❌ Sync failed:', error);
    notifyListeners({ syncing: false, error: error.message });
    return { success: successCount, failed: failedCount };
  } finally {
    isSyncing = false;
  }
};

export const setupAutoRetry = () => {
  const retryLoop = async () => {
    if (isSyncing || !navigator.onLine) return;

    try {
      const failedItems = await getQueueItemsByStatus('failed');
      if (failedItems.length === 0) return;

      console.log(`⏱️ Auto-retry: Found ${failedItems.length} failed items`);

      for (const item of failedItems) {
        if ((item.retries || 0) >= MAX_RETRIES) {
          console.log(`⚠️ Auto-retry: Skipping ${item.deliveryId} - max retries (${MAX_RETRIES}) exceeded`);
          continue;
        }

        const delayIndex = Math.min(item.retries || 0, RETRY_DELAYS.length - 1);
        const timeSinceLastAttempt = Date.now() - syncAttemptTime(item.lastSyncAttempt);

        if (timeSinceLastAttempt < RETRY_DELAYS[delayIndex]) {
          const waitTime = RETRY_DELAYS[delayIndex] - timeSinceLastAttempt;
          console.log(`⏱️ Auto-retry: Waiting ${Math.round(waitTime / 1000)}s before retry on ${item.deliveryId}`);
          continue;
        }

        console.log(`🔄 Auto-retry: Retrying ${item.deliveryId} (attempt ${(item.retries || 0) + 1})`);
        await updateQueueItemSyncStatus(item.id, 'pending', null);
      }

      const pending = await getQueueItemsByStatus('pending');
      if (pending.length > 0) {
        console.log(`🔄 Auto-retry: Starting sync for ${pending.length} pending items`);
        await syncOfflineData();
      }
    } catch (error) {
      console.error('Auto-retry loop error:', error);
    }
  };

  if (!autoRetryTimer) {
    autoRetryTimer = setInterval(retryLoop, 10000);
    console.log('✅ Auto-retry configured (10s check interval)');
  }
};

export const stopAutoRetry = () => {
  if (autoRetryTimer) {
    clearInterval(autoRetryTimer);
    autoRetryTimer = null;
    console.log('⏹️ Auto-retry stopped');
  }
};

export const setupAutoSync = () => {
  window.addEventListener('online', async () => {
    console.log('🟢 Connection restored - starting auto-sync');
    
    setTimeout(async () => {
      const result = await syncOfflineData();
      console.log('Auto-sync result:', result);
    }, 2000);
  });

  if (!autoSyncTimer) {
    autoSyncTimer = setInterval(async () => {
      try {
        if (!isSyncing && navigator.onLine) {
          const pending = await hasPendingSync();
          if (pending) {
            console.log('⏱️ Auto-sync loop: pending items found, syncing...');
            await syncOfflineData();
          }
        }
      } catch (e) {
        console.warn('Auto-sync loop error:', e?.message || e);
      }
    }, 30000);
    console.log('✅ Auto-sync configured (with periodic check)');
  } else {
    console.log('ℹ️ Auto-sync already configured');
  }

};

/**
 * Check if there are pending items to sync
 * @returns {Promise<boolean>}
 */
export const hasPendingSync = async () => {
  try {
    const [photos, queue, interrupted] = await Promise.all([
      getPendingPhotos(),
      getPendingSyncQueue(),
      getQueueItemsByStatus('syncing')
    ]);
    return photos.length > 0 || queue.length > 0 || interrupted.length > 0;
  } catch (error) {
    console.error('Failed to check pending sync:', error);
    return false;
  }
};

export const retryDeliverySync = async (deliveryId) => {
  const failed = await getQueueItemsByStatus('failed');
  for (const item of failed) {
    if (!deliveryId || item.deliveryId === deliveryId) await updateQueueItemSyncStatus(item.id, 'pending');
  }
  return syncOfflineData();
};
