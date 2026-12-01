import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../utils/api';
import { parseDeliveryInstant } from '../../utils/deliveryWindow';

const pageSize = 6;
const loadingHistory = { status: 'loading', events: [] };

export default function useDeliveryHistory(delivery, { watchEvidence = false } = {}) {
  const id = delivery?._id;
  const updatedAt = delivery?.updatedAt;
  const [history, setHistory] = useState(null);
  const pending = useRef(null);

  const loadPage = useCallback(async (cursor, quiet = false) => {
    if (!id || (quiet && pending.current)) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    if (!quiet) {
      setHistory(previous => cursor && previous?.id === id
        ? { ...previous, status: 'loading-more' }
        : { ...loadingHistory, id });
    }

    try {
      const response = await api.get(`/deliveries/${encodeURIComponent(id)}/history`, {
        params: { limit: pageSize, cursor },
        signal: controller.signal,
      });
      const data = response.data?.data;
      const snapshotId = data?.currentEvidence?.delivery?._id;
      if (response.data?.success !== true || data?.deliveryId !== id || (snapshotId && snapshotId !== id) || !Array.isArray(data.events)) {
        throw new Error('Delivery history unavailable');
      }
      if (pending.current !== controller || controller.signal.aborted) return;

      setHistory(previous => {
        const sameReading = previous?.id === id && data.revision === previous.revision;
        if (cursor && !sameReading) return { ...previous, status: 'page-error' };

        const keepPages = quiet && sameReading && data.pageInfo?.total === previous.pageInfo?.total;
        const previousEvents = cursor || keepPages ? previous.events : [];
        const eventIds = new Set(previousEvents.map(event => event.id));
        const events = [...previousEvents, ...data.events.filter(event => !eventIds.has(event.id))];
        return {
          id,
          status: 'ready',
          revision: data.revision,
          events,
          coverage: data.coverage,
          pageInfo: keepPages ? previous.pageInfo : data.pageInfo,
          evidence: data.currentEvidence || (sameReading ? previous.evidence : null),
        };
      });
    } catch {
      if (pending.current !== controller || controller.signal.aborted) return;
      setHistory(previous => {
        if (previous?.id === id) {
          if (quiet && previous.status === 'ready') return { ...previous, evidenceStale: true };
          if (cursor) return { ...previous, status: 'page-error' };
        }
        return { id, status: 'error', events: [] };
      });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, [id]);

  // Reload when an existing list update supplies a new row revision. The
  // open popup also refreshes independently through this read-only route.
  useEffect(() => {
    if (!id) return undefined;
    loadPage();
    const interval = watchEvidence ? setInterval(() => loadPage(undefined, true), 60_000) : null;
    return () => {
      if (interval !== null) clearInterval(interval);
      pending.current?.abort();
    };
  }, [id, updatedAt, loadPage, watchEvidence]);

  const current = id && history?.id === id ? history : loadingHistory;
  const evidence = current.evidence;
  const rowTime = parseDeliveryInstant(updatedAt);
  const evidenceTime = parseDeliveryInstant(evidence?.updatedAt);
  const useServerEvidence = evidence && (rowTime === null || evidenceTime === null || rowTime <= evidenceTime);

  return {
    ...current,
    currentDelivery: useServerEvidence && evidence.delivery ? evidence.delivery : delivery,
    proof: useServerEvidence ? evidence.proof : delivery?.proof,
    trackerVisit: useServerEvidence ? evidence.trackerVisit : delivery?.trackerVisit,
    reload: () => loadPage(),
    loadMore: () => current.pageInfo?.nextCursor && loadPage(current.pageInfo.nextCursor),
  };
}
