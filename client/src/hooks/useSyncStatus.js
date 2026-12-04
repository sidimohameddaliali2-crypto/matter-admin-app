import { useState, useEffect, useCallback } from 'react';
import { getQueueItemsByStatus } from '../utils/offlineStorage';
import { onSyncStatusChange } from '../utils/offlineSync';

export const useSyncStatus = () => {
  const [syncStatus, setSyncStatus] = useState({});
  const [isSyncing, setIsSyncing] = useState(false);

  const refreshSyncStatus = useCallback(async () => {
    try {
      const [pending, syncing, failed] = await Promise.all([
        getQueueItemsByStatus('pending'),
        getQueueItemsByStatus('syncing'),
        getQueueItemsByStatus('failed')
      ]);

      const newStatus = {};
      
      pending.forEach(item => {
        newStatus[item.deliveryId] = {
          status: 'pending',
          retries: item.retries || 0,
          error: null
        };
      });

      syncing.forEach(item => {
        newStatus[item.deliveryId] = {
          status: 'syncing',
          retries: item.retries || 0,
          error: null
        };
      });

      failed.forEach(item => {
        newStatus[item.deliveryId] = {
          status: 'failed',
          retries: item.retries || 0,
          error: item.syncError || 'Unknown error'
        };
      });

      setSyncStatus(newStatus);
    } catch (error) {
      console.error('Failed to refresh sync status:', error);
    }
  }, []);

  useEffect(() => {
    refreshSyncStatus();

    const unsubscribe = onSyncStatusChange((status) => {
      if (status.syncing !== undefined) {
        setIsSyncing(status.syncing);
      }
      if (status.syncing === false || status.completed) {
        setTimeout(() => {
          refreshSyncStatus();
        }, 500);
      }
    });

    const refreshInterval = setInterval(() => {
      refreshSyncStatus();
    }, 2000);

    return () => {
      unsubscribe();
      clearInterval(refreshInterval);
    };
  }, [refreshSyncStatus]);

  return {
    syncStatus,
    isSyncing,
    refreshSyncStatus
  };
};

export const getSyncStatusIndicator = (status) => {
  switch (status?.status) {
    case 'pending':
      return { icon: '⏳', label: 'Pending sync', color: '#fbbf24' };
    case 'syncing':
      return { icon: '🔄', label: 'Syncing...', color: '#60a5fa' };
    case 'synced':
      return { icon: '✅', label: 'Synced', color: '#10b981' };
    case 'failed':
      return { icon: '❌', label: `Failed: ${status.error || 'Unknown error'}`, color: '#ef4444' };
    default:
      return { icon: '•', label: 'Unknown', color: '#6b7280' };
  }
};
