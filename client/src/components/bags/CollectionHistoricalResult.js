import React, { useEffect, useRef, useState } from 'react';
import Dialog from '@mui/material/Dialog';
import api from '../../utils/api';
import { dubaiDateKey } from '../../utils/collectionOperations';
export default function CollectionHistoricalResult({ record, drivers, onClose, onSaved }) {
  const [form, setForm] = useState({ businessDate: '', time: '', outcome: 'collected', driverId: '', sourceUrl: '', reason: '', photoMissingReason: '' });
  const [query, setQuery] = useState(''), [customers, setCustomers] = useState([]), [customer, setCustomer] = useState(null);
  const [photo, setPhoto] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const saving = useRef(false), eventId = useRef(window.crypto?.randomUUID?.() || `history-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const update = (key, value) => setForm(previous => ({ ...previous, [key]: value }));
  useEffect(() => {
    if (record?._id || customer || query.trim().length < 2) { setCustomers([]); return undefined; }
    let active = true;
    const timer = setTimeout(async () => {
      try { const { data } = await api.get('/customers', { params: { search: query.trim(), limit: 10 } }); if (active) setCustomers(data.data || []); }
      catch { if (active) setError('Customer search failed. Retry the search.'); }
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [record, customer, query]);
  async function save(event) {
    event.preventDefault(); if (saving.current) return;
    if (!record?._id && !customer) { setError('Select the internal customer.'); return; }
    if (!photo && (form.outcome === 'collected' || !form.photoMissingReason.trim())) { setError('Attach the photo or explain why no photo was supplied for a no-bag attempt.'); return; }
    saving.current = true; setBusy(true); setError('');
    const body = new FormData(); Object.entries(form).forEach(([key, value]) => body.append(key, value)); body.append('eventId', eventId.current);
    if (record?._id) { body.append('deliveryId', record._id); body.append('expectedUpdatedAt', record.updatedAt); }
    else body.append('customerId', customer.customerId);
    if (photo) body.append('photo', photo);
    try { await api.post('/collections/historical-result', body, { timeout: 120000, headers: { 'Content-Type': 'multipart/form-data' } }); onSaved(); }
    catch (err) { setError(err.response?.data?.message || 'Could not record this result. Refresh before retrying.'); }
    finally { saving.current = false; setBusy(false); }
  }
  return <Dialog open onClose={() => { if (!busy) onClose(); }} disableEscapeKeyDown={busy} fullWidth maxWidth="sm" aria-labelledby="collection-history-title"><section className="collection-page collection-card collection-modal-card"><h2 id="collection-history-title">Record historical collection result</h2>
    <p>Record the source report’s actual date and driver. This is an admin entry, not a driver QR scan. Refund-request settings stay unchanged.</p>
    <form onSubmit={save}><fieldset disabled={busy}>
      {record?._id ? <p><strong>{record.customerName}</strong></p> : <><label htmlFor="history-customer">Find customer</label><input id="history-customer" value={query} onChange={event => { setQuery(event.target.value); setCustomer(null); }} />{!!customers.length && <ul className="collection-results">{customers.map(person => <li key={person.customerId}><button type="button" onClick={() => { setCustomer(person); setQuery([person.firstName, person.lastName].filter(Boolean).join(' ')); setCustomers([]); update('outcome', 'no_bag'); }}>{[person.firstName, person.lastName].filter(Boolean).join(' ')} · {person.customerId}</button></li>)}</ul>}<p>New historical entries support no-bag attempts only. Use the existing request to report collected bags.</p></>}
      <label htmlFor="history-date">Collection date · Dubai</label><input id="history-date" type="date" required max={dubaiDateKey()} value={form.businessDate} onChange={event => update('businessDate', event.target.value)} />
      <label htmlFor="history-outcome">Outcome</label><select id="history-outcome" required value={form.outcome} onChange={event => update('outcome', event.target.value)}><option value="collected" disabled={!record?._id}>Bag collected</option><option value="no_bag">No bag outside</option></select>
      <label htmlFor="history-time">{form.outcome === 'collected' ? 'Collection time · Dubai (required)' : 'Attempt time · Dubai (leave blank if unknown)'}</label><input id="history-time" type="time" required={form.outcome === 'collected'} value={form.time} onChange={event => update('time', event.target.value)} />
      <label htmlFor="history-driver">Driver</label><select id="history-driver" required value={form.driverId} onChange={event => update('driverId', event.target.value)}><option value="">Choose driver</option>{drivers.map(driver => <option key={driver._id} value={driver._id}>{driver.name}</option>)}</select>
      <label htmlFor="history-photo">Source photo</label><input id="history-photo" type="file" accept="image/jpeg,image/png,image/webp" required={form.outcome === 'collected'} onChange={event => setPhoto(event.target.files?.[0] || null)} />
      {!photo && form.outcome === 'no_bag' && <><label htmlFor="history-missing-photo">Why is there no photo?</label><input id="history-missing-photo" required value={form.photoMissingReason} onChange={event => update('photoMissingReason', event.target.value)} /></>}
      <label htmlFor="history-source">Source sheet URL</label><input id="history-source" type="url" required value={form.sourceUrl} onChange={event => update('sourceUrl', event.target.value)} />
      <label htmlFor="history-reason">Source/report notes</label><textarea id="history-reason" required maxLength={2000} value={form.reason} onChange={event => update('reason', event.target.value)} />
      {error && <p role="alert" className="collection-error">{error}</p>}
      <button className="collection-primary" type="submit">{busy ? 'Recording and verifying photo…' : 'Record result'}</button><button className="collection-secondary" type="button" onClick={onClose}>Cancel</button>
    </fieldset></form>
  </section></Dialog>;
}
