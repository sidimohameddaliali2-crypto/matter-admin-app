import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardPaste, Plus, Search, X } from 'lucide-react';
import Dialog from '@mui/material/Dialog';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/dist/style.css';
import api from '../utils/api';
import saveDeliveryAssignment from '../utils/saveDeliveryAssignment';
import { parseCollectionAddress } from '../utils/collectionAddress';
import CollectionRefundTracker from '../components/bags/CollectionRefundTracker';
import CollectionHistoricalResult from '../components/bags/CollectionHistoricalResult';
import { dubaiDateKey, exportCollectionRows } from '../utils/collectionOperations';
import useCollectionWorkspace from '../hooks/useCollectionWorkspace';
import CollectionPickupTable, { selectedBags } from '../components/bags/CollectionPickupTable';
import CollectionPickupDetail from '../components/bags/CollectionPickupDetail';
import './Collections.css';

const emptyForm = () => ({ customerSource: 'manual', customerId: '', customerName: '', phone: '', address: '', addressLabel: '', latitude: '', longitude: '', collectionDate: '', expectedQuantity: '', refundRequestedAfterCollection: false, notes: '' });
const formatDate = value => new Date(value).toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', dateStyle: 'medium' });

export default function Collections() {
  const [form, setForm] = useState(emptyForm);
  const [query, setQuery] = useState('');
  const [customers, setCustomers] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [page, setPage] = useState(1);
  const [actionError, setListError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [view, setView] = useState('open'), [searchText, setSearchText] = useState(''), [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState(''), [dateTo, setDateTo] = useState(''), [driver, setDriver] = useState('');
  const [people, setPeople] = useState({ drivers: [], owners: [] }), [peopleError, setPeopleError] = useState('');
  const [duplicates, setDuplicates] = useState([]), [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false), [duplicateReason, setDuplicateReason] = useState('');
  const [exporting, setExporting] = useState(false);
  const [filterResetKey, setFilterResetKey] = useState(0);
  const [historicalRecord, setHistoricalRecord] = useState(null);
  const [assigning, setAssigning] = useState(null), [assignmentDriver, setAssignmentDriver] = useState(''), [assignmentBusy, setAssignmentBusy] = useState(false), [assignmentError, setAssignmentError] = useState('');
  const assignmentSaving = useRef(false);
  const [rescheduling, setRescheduling] = useState(null), [rescheduleDate, setRescheduleDate] = useState(''), [rescheduleReason, setRescheduleReason] = useState(''), [rescheduleError, setRescheduleError] = useState(''), [rescheduleBusy, setRescheduleBusy] = useState(false);
  const rescheduleSaving = useRef(false);
  async function rescheduleCollection(event) {
    event.preventDefault(); if (rescheduleSaving.current) return;
    rescheduleSaving.current = true; setRescheduleBusy(true); setRescheduleError('');
    try {
      await api.post(`/collections/${rescheduling._id}/reschedule`, { collectionDate: event.currentTarget.elements.namedItem('collectionDate').value, reason: rescheduleReason.trim(), expectedUpdatedAt: rescheduling.updatedAt });
      setRescheduling(null); setNotice('Collection date updated. Driver assignment preserved.'); await load();
    } catch (err) { setRescheduleError(err.response?.data?.message || 'Could not reschedule this collection.'); }
    finally { rescheduleSaving.current = false; setRescheduleBusy(false); }
  }

  const [archiveOpen, setArchiveOpen] = useState(false), [archiveBefore, setArchiveBefore] = useState('2026-11-28'), [archiveRows, setArchiveRows] = useState(null), [archiveReason, setArchiveReason] = useState(''), [archiveBusy, setArchiveBusy] = useState(false), [archiveError, setArchiveError] = useState('');
  const archiveSaving = useRef(false);
  async function previewArchive(event) {
    event.preventDefault(); setArchiveBusy(true); setArchiveError(''); setArchiveRows(null);
    try { const { data } = await api.get('/collections/archive-preview', { params: { before: archiveBefore } }); setArchiveRows(data.data); }
    catch (err) { setArchiveError(err.response?.data?.message || 'Could not preview older collections.'); }
    finally { setArchiveBusy(false); }
  }
  async function archiveCollections() {
    if (archiveSaving.current) return;
    archiveSaving.current = true; setArchiveBusy(true); setArchiveError('');
    try {
      const { data } = await api.post('/collections/archive', { before: archiveBefore, reason: archiveReason.trim(), records: archiveRows.map(row => ({ id: row._id, updatedAt: row.updatedAt })) });
      setArchiveOpen(false); setNotice(`${data.count} older collections archived.`); setPage(1); await load();
    } catch (err) { setArchiveError(err.response?.data?.message || 'Archive not confirmed. Preview again before retrying.'); setArchiveRows(null); }
    finally { archiveSaving.current = false; setArchiveBusy(false); }
  }
  async function restoreCollection(record) {
    if (archiveSaving.current) return;
    archiveSaving.current = true; setArchiveBusy(true); setListError('');
    try { await api.post(`/collections/${record._id}/restore`, { updatedAt: record.updatedAt }); setNotice('Collection restored.'); await load(); }
    catch (err) { setListError(err.response?.data?.message || 'Could not restore the collection.'); }
    finally { archiveSaving.current = false; setArchiveBusy(false); }
  }
  const [editingRefund, setEditingRefund] = useState(null);
  const [editRefundRequested, setEditRefundRequested] = useState(false), [editReason, setEditReason] = useState(''), [editError, setEditError] = useState(''), [editBusy, setEditBusy] = useState(false);
  const editEventId = useRef(''), editSaving = useRef(false);
  const [cancellingRefund, setCancellingRefund] = useState(false);
  useEffect(() => { setDuplicates([]); setDuplicateAcknowledged(false); setDuplicateReason(''); }, [form.customerName, form.customerId, form.phone, form.collectionDate]);
  const addressInput = useRef(null);
  const submitting = useRef(false);
  const update = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const selectedDate = form.collectionDate ? new Date(`${form.collectionDate}T12:00:00`) : undefined;
  function selectDate(date) {
    if (!date || ![2, 5, 6].includes(date.getDay())) return;
    const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    if (dateKey < dubaiDateKey()) return;
    update('collectionDate', dateKey);
    setCalendarOpen(false); setError('');
  }

  const [serviceDate, setServiceDate] = useState(() => dubaiDateKey());
  const [period, setPeriod] = useState('');
  const [detailRow, setDetailRow] = useState(null);
  const [refundsOpen, setRefundsOpen] = useState(false);
  const [selected, setSelected] = useState(new Map());
  const [bulkFailures, setBulkFailures] = useState([]);
  const [bulkDriver, setBulkDriver] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const bulkSaving = useRef(false);
  const explicitRange = Boolean(dateFrom || dateTo);
  const fullHistory = view === 'history' || view === 'archived';
  const effectivePeriod = period || (view === 'open' ? 'through' : fullHistory ? 'any' : 'day');
  const range = {
    dateFrom: explicitRange ? dateFrom : (effectivePeriod === 'day' ? serviceDate : ''),
    dateTo: explicitRange ? dateTo : effectivePeriod === 'any' ? '' : serviceDate,
  };
  const params = { page, view, search, ...range, driver };
  const { list, summary, detail, listError, summaryError, detailError, loading, connected,
    refresh: load, refundRefreshKey } = useCollectionWorkspace(params, serviceDate, detailRow?._id);
  const records = list?.data || [];
  const pages = list?.pages || 0;
  const canEditRefundRequest = list?.canEditRefundRequest === true;
  const cohort = summary?.cohort;
  const summaryPlaceholder = loading && !summaryError ? 'Loading…' : 'Unavailable';
  const selectedRows = [...selected.values()];
  const quantities = selectedBags(selectedRows);
  const beginAssign = record => { setAssigning(record); setAssignmentDriver(record.driver?._id || ''); setAssignmentError(''); };
  const beginReschedule = record => { setRescheduling(record); setRescheduleDate(dubaiDateKey(record.scheduledTime)); setRescheduleReason(''); setRescheduleError(''); };
  const chooseRows = (rows, checked) => setSelected(previous => {
    const next = new Map(previous);
    rows.forEach(row => checked ? next.set(row._id, row) : next.delete(row._id));
    return next;
  });
  async function assignSelected() {
    if (bulkSaving.current || !bulkDriver || !selectedRows.length) return;
    bulkSaving.current = true; setBulkBusy(true); setBulkFailures([]);
    const failures = [], successes = [];
    try {
      for (const row of selectedRows) {
        try {
          await saveDeliveryAssignment('assign', { deliveryIds: [row._id], driverId: bulkDriver, expectedUpdatedAt: row.updatedAt });
          successes.push(row);
        } catch (err) {
          failures.push({ id: row._id, name: row.customerName, message: err.response?.data?.message || 'Assignment unconfirmed. Retry to check the same operation.' });
        }
      }
      chooseRows(successes, false);
      setBulkFailures(failures);
      setNotice(successes.length + ' of ' + selectedRows.length + ' pickups assigned.');
      await load();
    } finally { bulkSaving.current = false; setBulkBusy(false); }
  }
  const editing = assigning || rescheduling || editingRefund || historicalRecord;
  const refreshedEditing = editing && (detail?._id === editing._id ? detail : records.find(row => row._id === editing._id));
  const editChanged = editing?.updatedAt && refreshedEditing?.updatedAt && editing.updatedAt !== refreshedEditing.updatedAt;
  useEffect(() => { api.get('/collections/people').then(({ data }) => setPeople({ drivers: data.drivers || [], owners: data.owners || [] })).catch(() => setPeopleError('Staff filters unavailable. Refresh the page to retry.')); }, []);
  useEffect(() => { const timer = setTimeout(() => { setSearch(searchText.trim()); setPage(1); }, 300); return () => clearTimeout(timer); }, [searchText]);
  async function assignDriver(event) {
    event.preventDefault(); if (assignmentSaving.current) return;
    assignmentSaving.current = true; setAssignmentBusy(true); setAssignmentError('');
    try {
      await saveDeliveryAssignment('assign', { deliveryIds: [assigning._id], driverId: assignmentDriver, expectedUpdatedAt: assigning.updatedAt });
      setAssigning(null); setNotice('Collection driver assigned.'); await load();
    } catch (err) { setAssignmentError(err.response?.data?.message || 'Could not assign this collection.'); }
    finally { assignmentSaving.current = false; setAssignmentBusy(false); }
  }
  function editRefundRequest(record, cancel = false) {
    setCancellingRefund(cancel); setEditingRefund(record); setEditRefundRequested(cancel ? false : record.collectionRequest?.refundRequestedAfterCollection === true); setEditReason(''); setEditError('');
    editEventId.current = window.crypto?.randomUUID?.() || `refund-request-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
  async function saveRefundRequest(event) {
    event.preventDefault(); if (editSaving.current) return;
    if (!editReason.trim()) { setEditError('Enter a correction reason.'); return; }
    editSaving.current = true; setEditBusy(true); setEditError('');
    try {
      await api.post(`/collections/${editingRefund._id}/refund-request`, { refundRequestedAfterCollection: editRefundRequested, reason: editReason.trim(), version: editingRefund.collectionRefund?.version || 0, eventId: editEventId.current });
      setEditingRefund(null); setNotice(cancellingRefund ? 'Refund request cancelled. The collection and audit history are preserved.' : 'Refund-request setting updated.'); await load();
    } catch (err) { setEditError(err.response?.data?.message || 'Could not edit the refund request.'); }
    finally { editSaving.current = false; setEditBusy(false); }
  }
  async function exportRows() {
    setExporting(true); setListError('');
    try { await exportCollectionRows(api, { view, search, ...range, driver }, 'collections.csv'); }
    catch { setListError('Could not export. Try a narrower date range and retry.'); }
    finally { setExporting(false); }
  }
  function clearFilters() { setPeriod(''); setSearchText(''); setSearch(''); setDateFrom(''); setDateTo(''); setDriver(''); setPage(1); setFilterResetKey(current => current + 1); }

  useEffect(() => {
    let active = true;
    setCustomers([]); setSearchError(''); setSearching(false);
    if (form.customerId || query.trim().length < 2) return undefined;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/customers', { params: { search: query.trim(), limit: 15 } });
        if (active) setCustomers(data.data || []);
      } catch (err) { if (active) setSearchError('Customer search failed. Retry or type the customer name below.'); }
      finally { if (active) setSearching(false); }
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [query, form.customerId]);

  function selectCustomer(customer) {
    const name = [customer.firstName, customer.lastName].filter(Boolean).join(' ') || customer.customerId;
    const sameAddress = customer.gpsLocation?.address?.trim() === customer.address?.trim();
    setForm(current => ({ ...current, customerSource: 'internal', customerId: customer.customerId, customerName: name, phone: customer.phone || '',
      address: customer.address || '', addressLabel: '',
      latitude: sameAddress ? customer.gpsLocation?.lat ?? '' : '', longitude: sameAddress ? customer.gpsLocation?.lng ?? '' : '' }));
    setQuery(name); setCustomers([]);
  }

  function captureAddress(text) {
    try {
      const parsed = parseCollectionAddress(text);
      setForm(current => ({ ...current, ...parsed }));
      setError('');
      setNotice('Address captured. Review the address and coordinates before creating the request.');
    } catch (err) { setError(err.message); }
  }
  async function pasteAddress() {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) { addressInput.current?.focus(); setNotice('Copy an address, then paste it into the Collection address field. The details will fill automatically.'); return; }
      captureAddress(text);
    } catch {
      addressInput.current?.focus();
      setNotice('Paste directly into the Collection address field (Ctrl+V). The address and coordinates will fill automatically.');
    }
  }
  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    if (!selectedDate || ![2, 5, 6].includes(selectedDate.getDay())) { setError('Choose a collection date on Tuesday, Friday or Saturday.'); setCalendarOpen(true); return; }
    if (form.collectionDate < dubaiDateKey()) { setError('Choose today or a later date in Dubai.'); return; }
    submitting.current = true; setSaving(true); setError(''); setNotice('');
    try {
      await api.post('/collections', { ...form, expectedQuantity: form.expectedQuantity === '' ? null : Number(form.expectedQuantity), duplicateAcknowledged, duplicateReason });
      setForm(emptyForm()); setQuery(''); setCalendarOpen(false);
      setFormOpen(false);
      setDuplicates([]); setDuplicateAcknowledged(false); setDuplicateReason('');
      setNotice('Collection request created. Assign a driver below.');
      if (page === 1) await load(); else setPage(1);
    } catch (err) { setError(err.response?.data?.message || 'Could not create the request. Your entries have been kept.'); if (err.response?.data?.code === 'POSSIBLE_DUPLICATE') { setDuplicates(err.response.data.duplicates || []); setDuplicateAcknowledged(false); } }
    finally { submitting.current = false; setSaving(false); }
  }

  return <div className="collection-page">
    <header className="collection-heading">
      <h1>Collections</h1>
      <label className="collection-service-date">Service date · Dubai <input aria-label="Service date in Dubai" type="date" required value={serviceDate} onChange={event => { if (event.target.value) { setServiceDate(event.target.value); setPage(1); } }} /></label>
      <label className="collection-service-date">Period <select aria-label="Pickup period" value={explicitRange ? 'range' : effectivePeriod} onChange={event => { setDateFrom(''); setDateTo(''); setPeriod(event.target.value); setPage(1); }}>
        <option value="day">On service date</option><option value="through">Through service date</option><option value="any">All dates</option>
        {explicitRange && <option value="range">Custom date range</option>}
      </select></label>
      <button type="button" className="collection-primary collection-add-button" onClick={() => { setNotice(''); setError(''); setFormOpen(true); }}><Plus size={18} /> Add collection</button>
    </header>
    <section className="collection-cohort" aria-label={'Pickup progress for ' + serviceDate}>
      <div><span>Completed pickups</span><strong>{cohort ? cohort.coverage === 'complete' ? `${cohort.completed} / ${cohort.assigned} assigned` : `${cohort.completed} recorded · ${cohort.assigned} known assignments` : summaryPlaceholder}</strong></div>
      <div><span>Assigned, not collected</span><strong>{cohort?.inProgress ?? summaryPlaceholder}</strong></div>
      <div><span>Need a driver</span><strong>{cohort?.needDriver ?? summaryPlaceholder}</strong></div>
      {cohort?.coverage === 'limited' && <p>Assignment history is incomplete for this date.</p>}
      {(cohort?.added > 0 || cohort?.unassignedAfterAssignment > 0) && <p>{[cohort.added > 0 && cohort.added + ' requests added on service date', cohort.unassignedAfterAssignment > 0 && cohort.unassignedAfterAssignment + ' subsequently unassigned'].filter(Boolean).join(' · ')}</p>}
      {!!(cohort?.cancelled || cohort?.moved) && <p>{cohort.cancelled} cancelled · {cohort.moved} moved to another date</p>}
      {summaryError && <p role="alert">{summaryError} {summary && 'Showing the last loaded totals.'}</p>}
    </section>
    <section className="collection-filters" aria-label="Customer and collection date filters">
      <div><label htmlFor="collection-list-search">Find customer</label><input id="collection-list-search" value={searchText} maxLength={120} placeholder="Name, phone or customer ID" onChange={event => setSearchText(event.target.value)} /></div>
      <div><label htmlFor="collection-date-from">Collection date from · Dubai</label><input id="collection-date-from" type="date" value={dateFrom} onInput={event => { setDateFrom(event.currentTarget.value); setPage(1); }} onChange={event => { setDateFrom(event.target.value); setPage(1); }} /></div>
      <div><label htmlFor="collection-date-to">Collection date to · Dubai</label><input id="collection-date-to" type="date" value={dateTo} min={dateFrom || undefined} onInput={event => { setDateTo(event.currentTarget.value); setPage(1); }} onChange={event => { setDateTo(event.target.value); setPage(1); }} /></div>
      <button type="button" className="collection-secondary" onClick={clearFilters}>Clear filters</button>
    </section>
    {peopleError && <p role="alert" className="collection-error">{peopleError}</p>}
    {editChanged && <p role="alert" className="collection-error">This collection changed while you were editing. Your entries have been kept. Reopen its details to review the current record.</p>}
    {!formOpen && notice && <p className="collection-notice" role="status">{notice}</p>}
    <Dialog open={formOpen} onClose={() => { if (!saving) setFormOpen(false); }} disableEscapeKeyDown={saving} fullWidth maxWidth="sm" aria-labelledby="collection-modal-title">
      <section className="collection-page collection-card collection-modal-card">
        <div className="collection-modal-heading"><h2 id="collection-modal-title">New collection request</h2><button type="button" className="collection-secondary" aria-label="Close add collection" disabled={saving} onClick={() => setFormOpen(false)}><X size={18} /></button></div>
        <form onSubmit={submit}>
          <fieldset disabled={saving}>
            <legend className="sr-only">Collection request details</legend>
            <div>
              <label htmlFor="collection-customer">Find an internal customer</label>
              <div className="collection-search"><Search size={17} /><input id="collection-customer" autoFocus value={query} autoComplete="off" placeholder="Search name, phone, email or customer ID" onChange={event => { setQuery(event.target.value); setForm(current => ({ ...current, customerSource: 'manual', customerId: '', ...(current.customerId ? { customerName: '', phone: '', address: '', addressLabel: '', latitude: '', longitude: '' } : {}) })); }} /></div>
              <div aria-live="polite" className="collection-hint">{form.customerId ? `Selected: ${form.customerName} · ${form.customerId}` : searching ? 'Searching…' : searchError || (query.trim().length >= 2 && !customers.length ? 'No matches. Type the customer name below.' : 'Search and select a customer to fill their information automatically.')}</div>
              {!!customers.length && <ul className="collection-results">{customers.map(customer => <li key={customer.customerId}><button type="button" onClick={() => selectCustomer(customer)}><strong>{[customer.firstName, customer.lastName].filter(Boolean).join(' ') || customer.customerId}</strong><span>{customer.customerId} · {customer.phone || customer.email || 'No contact saved'}</span></button></li>)}</ul>}
            </div>
            <label htmlFor="collection-name">Customer name</label><input id="collection-name" required maxLength={200} readOnly={!!form.customerId} value={form.customerName} onChange={event => update('customerName', event.target.value)} placeholder="Type the full name if no customer is found" />
            <p className="collection-hint">{form.customerId ? 'Filled from the selected customer. Clear the search to enter a different name.' : 'If the customer is not found, enter their name here. No new customer record will be created.'}</p>
            <label htmlFor="collection-phone">Contact phone <small>(optional)</small></label><input id="collection-phone" type="tel" maxLength={50} value={form.phone} onChange={event => update('phone', event.target.value)} placeholder="+971" />
            <div className="collection-address-heading"><label htmlFor="collection-address">Collection address</label><button type="button" className="collection-secondary" onClick={pasteAddress}><ClipboardPaste size={16} /> Paste address</button></div>
            <textarea ref={addressInput} id="collection-address" required maxLength={2000} value={form.address} onPaste={event => { const text = event.clipboardData.getData('text/plain'); if (text.trim()) { event.preventDefault(); captureAddress(text); } }} onChange={event => setForm(current => ({ ...current, address: event.target.value, latitude: '', longitude: '' }))} placeholder="Type or paste the full address here to capture its details automatically" />
            <label htmlFor="collection-label">Address label <small>(optional)</small></label><input id="collection-label" value={form.addressLabel} maxLength={100} onChange={event => update('addressLabel', event.target.value)} placeholder="Home / Work" />
            <div className="collection-pair"><div><label htmlFor="collection-lat">Latitude</label><input id="collection-lat" type="number" step="any" min="-90" max="90" value={form.latitude} onChange={event => update('latitude', event.target.value)} /></div><div><label htmlFor="collection-lng">Longitude</label><input id="collection-lng" type="number" step="any" min="-180" max="180" value={form.longitude} onChange={event => update('longitude', event.target.value)} /></div></div>
            <p className="collection-hint">Copied coordinates are captured automatically. Without a pin, dispatch can add one before assignment.</p>
            {form.latitude !== '' && form.longitude !== '' && <a target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${encodeURIComponent(form.latitude)},${encodeURIComponent(form.longitude)}`}>Check map pin ↗</a>}
            <label htmlFor="collection-date">Collection date · Dubai</label>
            <button id="collection-date" type="button" className="collection-secondary" aria-expanded={calendarOpen} aria-controls="collection-calendar" onClick={() => setCalendarOpen(current => !current)}>{selectedDate ? selectedDate.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : 'Choose a collection date'}</button>
            <p className="collection-hint">Collections are available every Tuesday, Friday and Saturday.</p>
            <p className="collection-hint">New requests can only be scheduled for today or later in Dubai.</p>
            {calendarOpen && <div id="collection-calendar" className="collection-calendar"><DayPicker mode="single" selected={selectedDate} defaultMonth={selectedDate} onSelect={selectDate} disabled={[{ dayOfWeek: [0, 1, 3, 4] }, { before: new Date(`${dubaiDateKey()}T00:00:00`) }]} weekStartsOn={1} /></div>}
            <label className="collection-checkbox"><input type="checkbox" checked={form.refundRequestedAfterCollection} onChange={event => update('refundRequestedAfterCollection', event.target.checked)} /><span><strong>Bag refund requested after collection</strong><small>Once collection is completed, this request appears as Pending in Refund tracking.</small></span></label>
            <label htmlFor="collection-expected">Expected bags <small>(optional)</small></label><input type="number" id="collection-expected" min="0" max="100" step="1" placeholder="Not confirmed" value={form.expectedQuantity} onChange={event => update('expectedQuantity', event.target.value)} />
            <label htmlFor="collection-notes">Collection notes <small>(optional)</small></label><textarea id="collection-notes" maxLength={2000} value={form.notes} onChange={event => update('notes', event.target.value)} placeholder="Access instructions or collection details" />
            {!!duplicates.length && <section className="collection-duplicate-warning" aria-label="Possible duplicate requests"><h3>Review possible duplicates</h3><p>A matching customer or phone already has an open request on this date. This is a warning, not a confirmed duplicate.</p><ul>{duplicates.map(row => <li key={row._id}><Link to={`/deliveries/${row._id}`} target="_blank" rel="noreferrer">{row.customerName} · {formatDate(row.scheduledTime)} · {row.status}</Link></li>)}</ul><label className="collection-checkbox"><input type="checkbox" checked={duplicateAcknowledged} onChange={event => setDuplicateAcknowledged(event.target.checked)} />I reviewed these requests and need another collection</label><label htmlFor="collection-duplicate-reason">Reason for another request</label><textarea id="collection-duplicate-reason" maxLength={1000} required={duplicateAcknowledged} value={duplicateReason} onChange={event => setDuplicateReason(event.target.value)} /></section>}
            {error && <p className="collection-error" role="alert">{error}</p>}
            <button type="submit" className="collection-primary" disabled={!!duplicates.length && (!duplicateAcknowledged || !duplicateReason.trim())}>{saving ? 'Creating request…' : duplicates.length ? 'Create additional request' : 'Create collection request'}</button>
          </fieldset>
        </form>
        {notice && <p className="collection-notice" role="status">{notice}</p>}
      </section>
    </Dialog>
    <Dialog open={!!editingRefund} onClose={() => { if (!editBusy) setEditingRefund(null); }} disableEscapeKeyDown={editBusy} fullWidth maxWidth="sm" aria-labelledby="collection-refund-edit-title">
      <section className="collection-card"><h2 id="collection-refund-edit-title">{cancellingRefund ? 'Cancel refund' : 'Edit refund request'}</h2><p><strong>{editingRefund?.customerName}</strong></p>
        <p>Change whether a bag deposit refund is requested after collection. This does not cancel the collection or record a payment.</p>
        {editChanged && <p role="alert">Another update arrived. Your unsaved correction is preserved.</p>}<form onSubmit={saveRefundRequest}><fieldset disabled={editBusy} style={{ border: 0, padding: 0 }}>
          {!cancellingRefund && <label className="collection-checkbox"><input type="checkbox" checked={editRefundRequested} onChange={event => setEditRefundRequested(event.target.checked)} />Bag refund requested after collection</label>}
          <label htmlFor="collection-refund-edit-reason">Correction reason (required)</label><textarea id="collection-refund-edit-reason" required maxLength={1000} value={editReason} onChange={event => setEditReason(event.target.value)} />
          {editError && <p role="alert" className="collection-error">{editError}</p>}
          <div className="collection-refund-filters"><button type="submit" className="collection-primary" disabled={editingRefund?.collectionRequest?.refundRequestedAfterCollection === editRefundRequested}>{editBusy ? 'Saving…' : cancellingRefund ? 'Confirm cancellation' : 'Save refund request'}</button><button type="button" className="collection-secondary" onClick={() => setEditingRefund(null)}>Cancel</button></div>
        </fieldset></form>
      </section>
    </Dialog>
    {canEditRefundRequest && <button type="button" className="collection-secondary" onClick={() => setHistoricalRecord({})}>Add historical no-bag attempt</button>}
    {historicalRecord && <CollectionHistoricalResult record={historicalRecord} drivers={people.drivers} onClose={() => setHistoricalRecord(null)} onSaved={() => { setHistoricalRecord(null); setNotice('Historical collection result recorded.'); load(); }} />}
    <Dialog open={!!rescheduling} onClose={() => { if (!rescheduleBusy) setRescheduling(null); }} disableEscapeKeyDown={rescheduleBusy} fullWidth maxWidth="sm" aria-labelledby="collection-reschedule-title">
      <section className="collection-card"><h2 id="collection-reschedule-title">Reschedule collection</h2><p><strong>{rescheduling?.customerName}</strong></p><p>Dates stay unchanged until staff reschedule. Choose Tuesday, Friday or Saturday, today or later. The assigned driver stays assigned.</p>
        {editChanged && <p role="alert">Another update arrived. Your unsaved date and reason are preserved.</p>}<form onSubmit={rescheduleCollection}><fieldset disabled={rescheduleBusy}><legend className="sr-only">Collection reschedule</legend><label htmlFor="collection-reschedule-date">New collection date · Dubai</label><input id="collection-reschedule-date" name="collectionDate" type="date" required min={dubaiDateKey()} value={rescheduleDate} onInput={event => setRescheduleDate(event.currentTarget.value)} onChange={event => setRescheduleDate(event.target.value)} />
          <label htmlFor="collection-reschedule-reason">Reschedule reason (required)</label><textarea id="collection-reschedule-reason" required maxLength={1000} value={rescheduleReason} onChange={event => setRescheduleReason(event.target.value)} />
          {rescheduleError && <p role="alert" className="collection-error">{rescheduleError}</p>}
          <div className="collection-refund-filters"><button type="submit" className="collection-primary">{rescheduleBusy ? 'Saving…' : 'Save collection date'}</button><button type="button" className="collection-secondary" onClick={() => setRescheduling(null)}>Cancel</button></div>
        </fieldset></form>
      </section>
    </Dialog>
    <Dialog open={!!assigning} onClose={() => { if (!assignmentBusy) setAssigning(null); }} disableEscapeKeyDown={assignmentBusy} fullWidth maxWidth="sm" aria-labelledby="collection-assignment-title">
      <section className="collection-card"><h2 id="collection-assignment-title">Assign collection driver</h2><p><strong>{assigning?.customerName}</strong></p>{editChanged && <p role="alert">Another update arrived. Review the current record before assigning.</p>}<form onSubmit={assignDriver}><fieldset disabled={assignmentBusy}><legend className="sr-only">Driver assignment</legend>
        <label htmlFor="collection-assign-driver">Driver</label><select id="collection-assign-driver" required value={assignmentDriver} onChange={event => setAssignmentDriver(event.target.value)}><option value="">Choose a driver</option>{people.drivers.map(person => <option key={person._id} value={person._id}>{person.name}</option>)}</select>
        {assignmentError && <p role="alert" className="collection-error">{assignmentError}</p>}
        <div className="collection-refund-filters"><button type="submit" className="collection-primary">{assignmentBusy ? 'Assigning…' : 'Save driver'}</button><button type="button" className="collection-secondary" onClick={() => setAssigning(null)}>Cancel</button></div>
      </fieldset></form></section>
    </Dialog>
    <Dialog open={archiveOpen} onClose={() => { if (!archiveBusy) setArchiveOpen(false); }} disableEscapeKeyDown={archiveBusy} fullWidth maxWidth="sm" aria-labelledby="collection-archive-title">
      <section className="collection-card"><h2 id="collection-archive-title">Archive older collections</h2><p>Remove older requests from the collection lists. Open requests will be cancelled. Evidence and unpaid refunds remain available. Restore a request from Archived if needed.</p>
        <form onSubmit={previewArchive}><fieldset disabled={archiveBusy}><legend className="sr-only">Archive cutoff</legend><label htmlFor="collection-archive-before">Before this date · Dubai (date excluded)</label><input id="collection-archive-before" name="before" type="date" required value={archiveBefore} onInput={event => { setArchiveBefore(event.currentTarget.value); setArchiveRows(null); }} onChange={event => { setArchiveBefore(event.target.value); setArchiveRows(null); }} /><button className="collection-secondary" type="submit">Preview older collections</button></fieldset></form>
        {archiveError && <p role="alert" className="collection-error">{archiveError}</p>}
        {archiveRows && <><p>{archiveRows.length} collections before {archiveBefore}</p><ul className="collection-scroll-records">{archiveRows.map(row => <li key={row._id}>{row.customerName} · {formatDate(row.scheduledTime)} · {row.status}</li>)}</ul><label htmlFor="collection-archive-reason">Archive reason (required)</label><textarea id="collection-archive-reason" maxLength={1000} value={archiveReason} onChange={event => setArchiveReason(event.target.value)} /><button type="button" className="collection-primary" disabled={archiveBusy || !archiveRows.length || !archiveReason.trim()} onClick={archiveCollections}>{archiveBusy ? 'Archiving…' : `Archive ${archiveRows.length} collections`}</button></>}
        <button type="button" className="collection-secondary" disabled={archiveBusy} onClick={() => setArchiveOpen(false)}>Close</button>
      </section>
    </Dialog>
    <div className="collection-workspace">
      <section id="collection-requests" className="collection-card collection-register">
        <div className="collection-register-heading"><h2>Collection requests {list && <span>{list.total}</span>}</h2>
          <div className="collection-toolbar">
            <label htmlFor="collection-driver-filter" className="sr-only">Driver</label><select id="collection-driver-filter" value={driver} onChange={event => { setDriver(event.target.value); setPage(1); }}><option value="">All drivers</option><option value="unassigned">Without a driver</option>{people.drivers.map(person => <option key={person._id} value={person._id}>{person.name}</option>)}</select>
            <button type="button" className="collection-secondary" onClick={load} disabled={loading}>Refresh</button>
            <button className="collection-secondary" type="button" onClick={exportRows} disabled={loading || exporting}>{exporting ? 'Exporting…' : 'Export matching collections'}</button>
          </div>
        </div>
        <div className="collection-views" aria-label="Collection status filters">{[['open','Due and overdue'], ['all','All'], ['to_assign','To assign'], ['in_progress','In progress'], ['completed','Completed'], ['follow_up','Needs follow-up'], ['history','History'], ['archived','Archived']].map(([value, text]) => <button key={value} type="button" aria-pressed={view === value} onClick={() => { setView(value); setPage(1); }}>{text}</button>)}</div>
        {canEditRefundRequest && <button type="button" className="collection-secondary" onClick={() => { setArchiveOpen(true); setArchiveRows(null); setArchiveReason(''); setArchiveError(''); }}>Archive older collections</button>}
        {selectedRows.length > 0 && <section aria-label="Bulk assignment" className="collection-bulk">
          <div><strong>{selectedRows.length} selected pickups</strong><small>{quantities.known} known expected bags · {quantities.unknown} with unknown quantities</small></div>
          <select aria-label="Driver for selected pickups" value={bulkDriver} disabled={bulkBusy} onChange={e => setBulkDriver(e.target.value)}><option value="">Choose a driver</option>{people.drivers.map(person => <option key={person._id} value={person._id}>{person.name}</option>)}</select>
          <button type="button" className="collection-secondary" disabled={!bulkDriver || bulkBusy} onClick={assignSelected}>{bulkBusy ? 'Assigning…' : 'Assign selected'}</button>
          <button type="button" className="collection-secondary" disabled={bulkBusy} onClick={() => { setSelected(new Map()); setBulkFailures([]); }}>Clear selection</button>
        </section>}
        {bulkFailures.length > 0 && <ul role="alert" className="collection-error">{bulkFailures.map(item => <li key={item.id}>{item.name} · {item.id} · {item.message}</li>)}</ul>}
        {(listError || actionError) && <p role="alert" className="collection-error">{listError || actionError} {list && 'Showing the last loaded records.'}</p>}
        {loading && <p role="status">{list ? 'Refreshing…' : 'Loading requests…'}</p>}
        {list && <p className="collection-freshness">{connected ? 'Updated' : 'Live updates disconnected · Last loaded'} {new Date(list.readAt).toLocaleTimeString('en-GB', {timeZone:'Asia/Dubai'})} Dubai</p>}
        {list && !listError && !records.length && <p className="collection-empty">No matching collections.</p>}
        {!!records.length && <CollectionPickupTable rows={records} selected={selected} onSelect={chooseRows} onDetails={setDetailRow} onAssign={beginAssign} completed={view === 'completed'} disabled={bulkBusy || !!listError} canLoadDrivers={people.drivers.length > 0} />}
        {pages > 1 && <nav className="collection-pagination" aria-label="Collection pages"><button type="button" disabled={page === 1 || loading} onClick={() => setPage(current => current - 1)}>Previous</button><span>Page {page} of {pages}</span><button type="button" disabled={page >= pages || loading} onClick={() => setPage(current => current + 1)}>Next</button></nav>}
      </section>
      <section className="collection-refund-view">
        <button type="button" className="collection-secondary" aria-expanded={refundsOpen} aria-controls="collection-refund-view" onClick={() => setRefundsOpen(!refundsOpen)}>Refund tracking{Number.isInteger(summary?.pendingRefunds) && ' · ' + summary.pendingRefunds + ' pending'}</button>
        {refundsOpen && <div id="collection-refund-view"><CollectionRefundTracker search={search} dateFrom={dateFrom} dateTo={dateTo} owners={people.owners} resetKey={filterResetKey} refreshKey={refundRefreshKey} onUpdated={load} onCancelRefund={canEditRefundRequest ? record => editRefundRequest(record, true) : undefined} /></div>}
      </section>
    </div>
    {detailRow && <CollectionPickupDetail key={detailRow._id} row={detailRow} detail={detail} error={detailError} loading={loading} onClose={() => setDetailRow(null)} refresh={load} canManage={canEditRefundRequest} archiveBusy={archiveBusy} onRestore={restoreCollection} onEditRefund={editRefundRequest} onReschedule={beginReschedule} onHistory={setHistoricalRecord} />}
  </div>;
}
