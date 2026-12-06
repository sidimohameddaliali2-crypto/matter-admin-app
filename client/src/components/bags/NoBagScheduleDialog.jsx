import React, {useRef, useState} from 'react';
import Dialog from '@mui/material/Dialog';
import CollectionDatePicker from './CollectionDatePicker';
import {isCollectionDay} from '../../utils/collectionOperations';

export default function NoBagScheduleDialog({attempt, today, drivers, onSave, onClose}) {
  const [date, setDate] = useState('');
  const [driverId, setDriverId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const attemptedAt = new Date(attempt.attemptDate+'T00:00:00Z');
  const nextDay = Number.isFinite(+attemptedAt) ? new Date(+attemptedAt+86400000).toISOString().slice(0,10) : '';
  const earliest = nextDay > today ? nextDay : today;
  const valid = Boolean(nextDay) && isCollectionDay(date) && date >= earliest && drivers.some(driver => driver._id === driverId);
  async function submit(event) {
    event.preventDefault();
    if (lock.current || !valid) return;
    lock.current = true;
    setSaving(true);
    setError('');
    try {
      await onSave({collectionDate: date, driverId});
      onClose();
    } catch (cause) {
      setError(cause.response?.data?.message || cause.message || 'Scheduling was not confirmed. Your choices have been kept.');
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  return <Dialog open fullWidth maxWidth="sm" aria-labelledby="no-bag-follow-up-title"
    onClose={saving ? undefined : onClose} disableEscapeKeyDown={saving}>
    <section className="collection-page collection-card">
      <h2 id="no-bag-follow-up-title">Schedule pickup</h2>
      <p><strong>{attempt.customerName}</strong><br/>Driver visited and collected no bags{attempt.attemptDate && ' · '+attempt.attemptDate+' Dubai'}</p>
      <form onSubmit={submit}><fieldset disabled={saving} className="collection-fields">
        <legend className="sr-only">New pickup date and driver</legend>
        <CollectionDatePicker today={today} earliest={earliest} value={date} onChange={setDate} usualOnly/>
        <label htmlFor="no-bag-follow-up-driver">Driver</label>
        <select id="no-bag-follow-up-driver" required value={driverId} onChange={event=>setDriverId(event.target.value)}>
          <option value="">Choose a driver</option>
          {drivers.map(driver=><option key={driver._id} value={driver._id}>{driver.name}</option>)}
        </select>
        {!drivers.length && <p role="status">No active drivers available.</p>}
        {error && <p role="alert" className="collection-error">{error}</p>}
        <div className="collection-form-actions">
          <button type="button" className="collection-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="collection-primary" disabled={!valid || saving}>{saving ? 'Scheduling…' : 'Schedule pickup'}</button>
        </div>
      </fieldset></form>
    </section>
  </Dialog>;
}
