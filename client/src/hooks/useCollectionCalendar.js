import { useCallback, useEffect, useState } from 'react';
import api from '../utils/api';

export default function useCollectionCalendar(from, to, refreshKey, enabled = true) {
  const [state, setState] = useState({ range: '', days: {}, error: '' });
  const [attempt, setAttempt] = useState(0);
  const range = from + '/' + to;
  useEffect(() => {
    if (!enabled || !from || !to) return undefined;
    let live = true;
    api.get('/collections/calendar', { params: { from, to } }).then(({ data }) => {
      if (!live) return;
      const rows = Array.isArray(data?.data) ? data.data : [];
      setState({ range, days: Object.fromEntries(rows.map(day => [day.date, day])), error: '' });
    }).catch(error => {
      if (live) setState(current => ({ ...current, error: error.response?.data?.message || 'Pickup days could not load.' }));
    });
    return () => { live = false; };
  }, [from, to, range, refreshKey, enabled, attempt]);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  return { ...state, loaded: state.range === range, retry };
}
