import React, { useCallback, useEffect, useRef, useState } from 'react';
import Dialog from '@mui/material/Dialog';
import { X } from 'lucide-react';
import api from '../../utils/api';
import saveDeliveryAssignment from '../../utils/saveDeliveryAssignment';
import { dubaiDateKey } from '../../utils/collectionOperations';

const dayName = key => new Date(key + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const addedAt = value => value ? new Date(value).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

// One list of every pickup from today on that has no driver. Pick a driver per row, then one Save.
export default function AssignDriversSheet({ open, drivers, onClose, onSaved, onShowOlder }) {
  const [rows, setRows] = useState(null);
  const [older, setOlder] = useState(0);
  const [choice, setChoice] = useState({});
  const [failures, setFailures] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const today = dubaiDateKey();

  const load = useCallback(async () => {
    setError('');
    try {
      const { data } = await api.get('/collections/to-assign');
      setRows(data.data || []); setOlder(data.older || 0);
    } catch (err) { setError(err.response?.data?.message || 'Could not load pickups that need a driver.'); setRows(current => current || []); }
  }, []);
  useEffect(() => { if (open) { setRows(null); setChoice({}); setFailures({}); load(); } }, [open, load]);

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
        } catch (err) { failed[row._id] = err.response?.data?.message || 'Not confirmed. Press Save again to retry.'; }
      }
      setFailures(failed);
      onSaved(saved, chosen.length);
      if (!Object.keys(failed).length) onClose();
      else { setChoice(current => Object.fromEntries(Object.entries(current).filter(([id]) => failed[id]))); await load(); }
    } finally { saving.current = false; setBusy(false); }
  }

  return <Dialog open={open} onClose={() => { if (!busy) onClose(); }} disableEscapeKeyDown={busy} fullWidth maxWidth="md" aria-labelledby="assign-sheet-title">
    <section className="collection-card assign-sheet">
      <div className="collection-modal-heading"><h2 id="assign-sheet-title">Assign drivers</h2>
        <button type="button" className="collection-secondary" aria-label="Close assign drivers" disabled={busy} onClick={onClose}><X size={18}/></button></div>
      <p>Pickups from today on without a driver. Choose a driver for each one, then press Save. The driver's app shows a pickup on its day, and from 4 PM the day before.</p>
      {error && <p role="alert" className="collection-error">{error}</p>}
      {rows === null && <p role="status">Loading pickups…</p>}
      {rows && !rows.length && !error && <p className="collection-empty">Every pickup from today on has a driver.</p>}
      {!!rows?.length && <table><thead><tr><th>Pickup day</th><th>Customer</th><th>Added by</th><th>Driver</th></tr></thead><tbody>
        {rows.map(row => { const key = dubaiDateKey(row.scheduledTime); return <tr key={row._id}>
          <td><b>{key === today ? 'Today' : dayName(key)}</b>{row.collectionRequest?.offScheduleReason && <small>Extra day: {row.collectionRequest.offScheduleReason}</small>}</td>
          <td>{row.customerName}<small>{row.address}</small></td>
          <td>{row.addedBy ? <>{row.addedBy.name}<small>{addedAt(row.addedBy.at)}</small></> : <small>Not recorded</small>}</td>
          <td><select aria-label={'Driver for ' + row.customerName} value={choice[row._id] || ''} disabled={busy} onChange={event => setChoice(current => ({ ...current, [row._id]: event.target.value }))}>
            <option value="">Select a driver</option>{drivers.map(person => <option key={person._id} value={person._id}>{person.name}</option>)}</select>
            {failures[row._id] && <small className="failed" role="alert">{failures[row._id]}</small>}</td>
        </tr>; })}
      </tbody></table>}
      {!!older && <p className="collection-hint">{older} older pickup{older === 1 ? '' : 's'} without a driver must get a new date before assigning. <button type="button" className="collection-secondary" onClick={() => { onClose(); onShowOlder(); }}>Show them</button></p>}
      <div className="collection-refund-filters"><button type="button" className="collection-primary" disabled={busy || !chosen.length} onClick={save}>{busy ? 'Saving…' : chosen.length ? 'Save ' + chosen.length + ' driver' + (chosen.length === 1 ? '' : 's') : 'Save'}</button>
        <button type="button" className="collection-secondary" disabled={busy} onClick={onClose}>Cancel</button></div>
    </section>
  </Dialog>;
}
