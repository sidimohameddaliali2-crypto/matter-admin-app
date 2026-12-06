import React, { useCallback, useEffect, useRef, useState } from 'react';
import Dialog from '@mui/material/Dialog';
import { X } from 'lucide-react';
import api from '../../utils/api';
import saveDeliveryAssignment from '../../utils/saveDeliveryAssignment';
import { dubaiDateKey } from '../../utils/collectionOperations';

const dayName = key => new Date(key + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const addedAt = value => value ? new Date(value).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

export default function AssignDriversSheet({ open, date, drivers, onClose, onSaved }) {
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(false);
  const [choice, setChoice] = useState({});
  const [failures, setFailures] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const past = date < dubaiDateKey();

  const request = useRef(0);
  const load = useCallback(async () => {
    const id = ++request.current;
    setError('');
    try {
      const { data } = await api.get('/collections/to-assign', { params: { date } });
      if (id === request.current) { setRows(data.data || []); setMore(Boolean(data.more)); }
    } catch (err) { if (id === request.current) { setError(err.response?.data?.message || 'Could not load pickups that need a driver.'); setRows(current => current || []); } }
  }, [date]);
  useEffect(() => {
    request.current += 1;
    if (!open) return;
    setRows(null); setMore(false); setChoice({}); setFailures({});
    if (past) { setRows([]); setError(''); } else load();
  }, [open, past, load]);

  const chosen = (rows || []).filter(row => choice[row._id]);
  async function save() {
    if (saving.current || !chosen.length) return;
    saving.current = true; setBusy(true); setError('');
    const failed = {};
    let saved = 0;
    try {
      for (const row of chosen) {
        try {
          await saveDeliveryAssignment('assign', { deliveryIds: [row._id], driverId: choice[row._id], expectedUpdatedAt: row.updatedAt });
          saved++;
        } catch (err) { failed[row._id] = { name: row.customerName, message: err.response?.status === 409 ? 'Someone else changed this pickup first, so your choice was not saved. The list below is up to date.' : err.response?.data?.message || 'Not confirmed. Press Save again to retry.' }; }
      }
      setFailures(failed);
      onSaved(saved, chosen.length);
      if (!Object.keys(failed).length && !more) onClose();
      else { setChoice(current => Object.fromEntries(Object.entries(current).filter(([id]) => failed[id]))); await load(); }
    } finally { saving.current = false; setBusy(false); }
  }

  return <Dialog open={open} onClose={() => { if (!busy) onClose(); }} disableEscapeKeyDown={busy} fullWidth maxWidth="md" aria-labelledby="assign-sheet-title">
    <section className="collection-card assign-sheet">
      <div className="collection-modal-heading"><h2 id="assign-sheet-title">Assign drivers · {dayName(date)}</h2>
        <button type="button" className="collection-secondary" aria-label="Close assign drivers" disabled={busy} onClick={onClose}><X size={18}/></button></div>
      {past ? <p>This day has passed. Reschedule a pickup that was not collected before giving it a driver.</p>
        : !!rows?.length && <p>Choose a driver for each pickup, then press Save. The driver's app shows a pickup on its day, and from 4 PM the day before.</p>}
      {error && <p role="alert" className="collection-error">{error}</p>}
      {!!Object.keys(failures).length && <ul role="alert" className="collection-error">{Object.entries(failures).map(([id, item]) => <li key={id}><b>{item.name}:</b> {item.message}</li>)}</ul>}
      {more && <p role="status">Showing the first {rows?.length} pickups. Save these and the rest will load here.</p>}
      {rows === null && <p role="status">Loading pickups…</p>}
      {rows && !rows.length && !error && !past && <p className="assign-sheet-done"><b>Every pickup on {dayName(date)} has a driver.</b></p>}
      {!!rows?.length && <table><thead><tr><th>Customer</th><th>Added by</th><th>Driver</th></tr></thead><tbody>
        {rows.map(row => <tr key={row._id}>
          <td>{row.customerName}<small>{row.address}</small></td>
          <td>{row.addedBy ? <>{row.addedBy.name}<small>{addedAt(row.addedBy.at)}</small></> : <small>Not recorded</small>}</td>
          <td><select aria-label={'Driver for ' + row.customerName} value={choice[row._id] || ''} disabled={busy} onChange={event => setChoice(current => ({ ...current, [row._id]: event.target.value }))}>
            <option value="">Select a driver</option>{drivers.map(person => <option key={person._id} value={person._id}>{person.name}</option>)}</select>
</td>
        </tr>)}
      </tbody></table>}
      <div className="collection-refund-filters">{!past && !!rows?.length && <button type="button" className="collection-primary" disabled={busy || !chosen.length} onClick={save}>{busy ? 'Saving…' : chosen.length ? 'Save ' + chosen.length + ' driver' + (chosen.length === 1 ? '' : 's') : 'Choose a driver to save'}</button>}
        <button type="button" className="collection-secondary" disabled={busy} onClick={onClose}>{past || (rows && !rows.length) ? 'Close' : 'Cancel'}</button></div>
    </section>
  </Dialog>;
}
