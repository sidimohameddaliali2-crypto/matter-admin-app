import { useCallback, useEffect, useRef, useState } from 'react';
import { useSocket } from '../contexts/SocketContext';
import api from '../utils/api';

const events = ['connect', 'collection:worklistChanged', 'delivery:created', 'delivery:updated', 'delivery:statusUpdate', 'deliveries:deleted'];

// Keep the last successful read for each surface during reconnects and retries.
// A result may only update the date, query and open drawer that requested it.
export default function useCollectionWorkspace(params, serviceDate, detailId) {
  const { socket } = useSocket();
  const listKey = JSON.stringify(params);
  const [list, setList] = useState(null);
  const [summary, setSummary] = useState(null);
  const [detail, setDetail] = useState(null);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const [refundRefreshKey, setRefundRefreshKey] = useState(0);
  const [connected, setConnected] = useState(Boolean(socket?.connected));
  const state = useRef({ generation: 0, current: null, mounted: false, active: null, pending: false });

  const refresh = useCallback(() => {
    const job = state.current;
    if (!job.mounted) return Promise.resolve();
    job.generation++;
    job.pending = true;
    if (job.active) return job.active;
    job.active = (async () => {
      while (job.pending && job.mounted) {
        job.pending = false;
        const { generation, current } = job;
        const valid = () => job.mounted && generation === job.generation;
        setLoading(true);
        const read = async (key, url, config, accept, scope) => {
          try {
            const { data } = await api.get(url, config);
            if (!valid()) return;
            accept(data);
            setErrors(previous => ({ ...previous, [key]: null }));
          } catch (error) {
            if (valid()) setErrors(previous => ({ ...previous, [key]: {
              scope, message: error.response?.data?.message || 'Could not refresh. Try again.',
            } }));
          }
        };
        await Promise.all([
          read('list', '/collections', { params: JSON.parse(current.listKey) }, data => {
            if (!Array.isArray(data.data) || !Number.isInteger(data.total)) throw new Error('Invalid response');
            setList({ ...data, key: current.listKey, readAt: Date.now() });
          }, current.listKey),
          read('summary', '/collections/summary', { params: { serviceDate: current.serviceDate } }, data => {
            setSummary({ ...data, key: current.serviceDate, readAt: Date.now() });
          }, current.serviceDate),
          current.detailId && read('detail', '/collections/' + current.detailId + '/detail', undefined, data => {
            if (String(data.data?._id) !== current.detailId) throw new Error('Wrong collection');
            setDetail({ ...data.data, readAt: Date.now() });
          }, current.detailId),
        ]);
        if (valid()) {
          setLoading(false);
          setRefundRefreshKey(value => value + 1);
        }
      }
    })().finally(() => { job.active = null; });
    return job.active;
  }, []);

  useEffect(() => {
    const job = state.current;
    job.mounted = true;
    job.current = { listKey, serviceDate, detailId };
    refresh();
    return () => { job.mounted = false; job.generation++; };
  }, [listKey, serviceDate, detailId, refresh]);

  useEffect(() => {
    let timer;
    const request = () => {
      if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
      clearTimeout(timer);
      timer = setTimeout(refresh, 180);
    };
    const freshness = setInterval(() => {
      if (document.visibilityState !== 'hidden' && navigator.onLine !== false && !state.current.active) request();
    }, 25_000);
    const connect = () => { setConnected(true); request(); };
    const disconnect = () => setConnected(false);
    setConnected(Boolean(socket?.connected));
    events.forEach(name => socket?.on(name, name === 'connect' ? connect : request));
    socket?.on('disconnect', disconnect);
    document.addEventListener('visibilitychange', request);
    window.addEventListener('focus', request);
    window.addEventListener('online', request);
    window.addEventListener('offline', disconnect);
    return () => {
      clearInterval(freshness);
      clearTimeout(timer);
      events.forEach(name => socket?.off(name, name === 'connect' ? connect : request));
      socket?.off('disconnect', disconnect);
      document.removeEventListener('visibilitychange', request);
      window.removeEventListener('focus', request);
      window.removeEventListener('online', request);
      window.removeEventListener('offline', disconnect);
    };
  }, [socket, refresh]);

  return {
    list: list?.key === listKey ? list : null,
    summary: summary?.key === serviceDate ? summary : null,
    detail: detail?._id === detailId ? detail : null,
    listError: errors.list?.scope === listKey ? errors.list.message : '',
    summaryError: errors.summary?.scope === serviceDate ? errors.summary.message : '',
    detailError: detailId && errors.detail?.scope === detailId ? errors.detail.message : '',
    loading, connected, refresh, refundRefreshKey,
  };
}
