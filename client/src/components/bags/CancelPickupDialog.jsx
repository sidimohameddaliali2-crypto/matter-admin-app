import React, { useRef, useState } from 'react';
import Dialog from '@mui/material/Dialog';

export const cancelReasons = ['Customer asked to cancel', 'Booked twice', 'Customer moved away', 'Added by mistake'];
const dayText = key => new Date(key + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

export default function CancelPickupDialog({ record, onCancel, onClose }) {
  const [chosen, setChosen] = useState(''), [own, setOwn] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const saving = useRef(false);
  const reason = (own.trim() || chosen).trim();
  const driver = [record.driver?.profile?.firstName, record.driver?.profile?.lastName].filter(Boolean).join(' ');
  const day = record.pickup?.serviceDate;
  async function submit(event) {
    event.preventDefault();
    if (saving.current) return;
    if (!reason) { setError('Pick or write a reason so the history explains it.'); return; }
    saving.current = true; setBusy(true); setError('');
    try { await onCancel(record, reason); }
    catch (err) { setError(err.response?.data?.message || 'Could not cancel this pickup. Nothing changed.'); }
    finally { saving.current = false; setBusy(false); }
  }
  return <Dialog open onClose={() => { if (!busy) onClose(); }} disableEscapeKeyDown={busy} fullWidth maxWidth="sm" aria-labelledby="cancel-pickup-title">
    <section className="collection-page collection-card cancel-pickup">
      <h2 id="cancel-pickup-title">Cancel pickup</h2>
      <p><strong>{record.customerName}</strong>{day && ' · ' + dayText(day)}{driver && ' · it leaves ' + driver + '’s app'}</p>
      <form onSubmit={submit}><fieldset disabled={busy}>
        <legend className="sr-only">Cancel reason</legend>
        <p id="cancel-pickup-reasons" className="field-label">Reason (required)</p>
        <div className="reason-chips" role="group" aria-labelledby="cancel-pickup-reasons">
          {cancelReasons.map(item => <button key={item} type="button" aria-pressed={!own.trim() && chosen === item} onClick={() => { setChosen(item); setOwn(''); setError(''); }}>{item}</button>)}
        </div>
        <label htmlFor="cancel-pickup-own">Or write your own</label>
        <input id="cancel-pickup-own" maxLength={500} value={own} onChange={event => { setOwn(event.target.value); setError(''); }} />
        <p className="collection-hint">The pickup is kept in History as Cancelled, with this reason. You can restore it.</p>
        {error && <p role="alert" className="collection-error">{error}</p>}
        <div className="collection-refund-filters">
          <button type="submit" className="collection-danger">{busy ? 'Cancelling…' : 'Cancel pickup'}</button>
          <button type="button" className="collection-secondary" onClick={onClose}>Keep pickup</button>
        </div>
      </fieldset></form>
    </section>
  </Dialog>;
}
