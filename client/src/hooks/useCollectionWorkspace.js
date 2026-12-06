import { useCallback, useEffect, useRef, useState } from 'react';
import { useSocket } from '../contexts/SocketContext';
import api from '../utils/api';

const maxAgeMs = 25_000;
const events = ['connect', 'collection:worklistChanged', 'delivery:created', 'delivery:updated', 'delivery:statusUpdate', 'deliveries:deleted'];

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
  const state = useRef({ generation: 0, current: null, mounted: false, active: null, pending: false, lastAttempt: 0, lastSuccess: 0 });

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
        job.lastAttempt = Date.now();
        setLoading(true);
        const read = async (key, url, config, accept, scope) => {
          try {
            const { data } = await api.get(url, config);
            if (!valid()) return;
            accept(data);
            setErrors(previous => ({ ...previous, [key]: null }));
            return true;
          } catch (error) {
            if (valid()) setErrors(previous => ({ ...previous, [key]: {
              scope, message: error.response?.data?.message || 'Could not refresh. Try again.',
            } }));
          }
        };
        const results = await Promise.all([
          read('list', '/collections', { params: JSON.parse(current.listKey) }, data => {
            if (!Array.isArray(data.data) || !Number.isInteger(data.total)) throw new Error('Invalid response');
            setList({ ...data, key: current.listKey, readAt: Date.now() });
          }, current.listKey),
          read('summary', '/collections/summary', { params: { serviceDate: current.serviceDate } }, data => {
            setSummary({ ...data, key: current.serviceDate, readAt: Date.now() });
          }, current.serviceDate),
          current.detailId ? read('detail', '/collections/' + current.detailId + '/detail', undefined, data => {
            if (String(data.data?._id) !== current.detailId) throw new Error('Wrong collection');
            setDetail({ ...data.data, readAt: Date.now() });
          }, current.detailId) : true,
        ]);
        if (valid()) {
          job.lastAttempt = Date.now();
          job.lastSuccess = results.every(Boolean) ? job.lastAttempt : 0;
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
    let invalidated = false;
    const available = () => document.visibilityState !== 'hidden' && navigator.onLine !== false;
    const stale = () => Date.now() - state.current.lastSuccess >= maxAgeMs;
    const schedule = () => {
      clearTimeout(timer);
      if (!available() || (!invalidated && (!stale() || state.current.active))) return;
      timer = setTimeout(() => {
        if (available() && (invalidated || (stale() && !state.current.active))) {
          invalidated = false;
          refresh();
        }
      }, 180);
    };
    const request = () => { invalidated = true; schedule(); };
    const freshness = setInterval(() => {
      if (available() && !state.current.active && Date.now() - state.current.lastAttempt >= maxAgeMs) schedule();
    }, 5000);
    const connect = () => { setConnected(true); request(); };
    const disconnect = () => { invalidated = true; setConnected(false); };
    const online = () => { setConnected(Boolean(socket?.connected)); request(); };
    setConnected(Boolean(socket?.connected));
    events.forEach(name => socket?.on(name, name === 'connect' ? connect : request));
    socket?.on('disconnect', disconnect);
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('focus', schedule);
    window.addEventListener('online', online);
    window.addEventListener('offline', disconnect);
    return () => {
      clearInterval(freshness);
      clearTimeout(timer);
      events.forEach(name => socket?.off(name, name === 'connect' ? connect : request));
      socket?.off('disconnect', disconnect);
      document.removeEventListener('visibilitychange', schedule);
      window.removeEventListener('focus', schedule);
      window.removeEventListener('online', online);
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
