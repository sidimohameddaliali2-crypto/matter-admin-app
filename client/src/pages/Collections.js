import React, { useEffect, useRef, useState } from 'react';
import { useSocket } from '../contexts/SocketContext';
import { Link } from 'react-router-dom';
import { Plus, Search, X, ChevronDown, ChevronLeft, ChevronRight, SlidersHorizontal } from 'lucide-react';
import Dialog from '@mui/material/Dialog';
import DateFilter from '../components/bags/CollectionDateFilter';
import CollectionDayStrip from '../components/bags/CollectionDayStrip';
import useCollectionCalendar from '../hooks/useCollectionCalendar';
import CollectionRegisterTable from '../components/bags/CollectionRegisterTable';
import './CollectionsWorkspace.css';
import NoBagsTable from '../components/bags/NoBagsTable';
import scheduleCollectionFollowUp from '../utils/scheduleCollectionFollowUp';
import NoBagScheduleDialog from '../components/bags/NoBagScheduleDialog';
import CollectionDatePicker from '../components/bags/CollectionDatePicker';
import api from '../utils/api';
import saveDeliveryAssignment from '../utils/saveDeliveryAssignment';
import CollectionRefundTracker from '../components/bags/CollectionRefundTracker';
import CollectionHistoricalResult from '../components/bags/CollectionHistoricalResult';
import { addDaysToKey, dubaiDateKey, exportCollectionRows, isCollectionDay, mondayKey } from '../utils/collectionOperations';
import CancelPickupDialog from '../components/bags/CancelPickupDialog';
import PickupDaySummary, { EmptyDay, PeriodSummary } from '../components/bags/PickupDaySummary';
import AssignDriversSheet from '../components/bags/AssignDriversSheet';
import useCollectionWorkspace from '../hooks/useCollectionWorkspace';
import CollectionPickupTable, { selectedBags } from '../components/bags/CollectionPickupTable';
import CollectionPickupDetail from '../components/bags/CollectionPickupDetail';
import './Collections.css';

const pageSize = 25;
const emptyForm = () => ({ customerSource: 'internal', customerId: '', customerName: '', phone: '', address: '', addressLabel: '', latitude: '', longitude: '', collectionDate: '', offScheduleReason: '', driverId: '', expectedQuantity: '', refundRequestedAfterCollection: false, notes: '' });
function attemptSummary(row) {
  const pickup = row.pickup || {};
  const manual = row.collectionDetails?.manualReport;
  const occurredAt = pickup.occurredAt || row.collectionDetails?.attemptedAt;
  const attemptDate = pickup.attemptDate || (occurredAt ? dubaiDateKey(occurredAt) : manual?.businessDate || pickup.serviceDate ||
    (row.scheduledTime ? dubaiDateKey(row.scheduledTime) : ''));
  return {...row, attemptDate, userId: pickup.user_id,
    note: pickup.attemptNote || manual?.reason,
    driverName: [row.driver?.profile?.firstName, row.driver?.profile?.lastName].filter(Boolean).join(' ') || manual?.driverName};
}
const formatDate = value => new Date(value).toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', dateStyle: 'medium' });

function storedUser() {
  try { return JSON.parse(globalThis.localStorage?.getItem('user') || 'null'); } catch { return null; }
}
const dayLabel = key => new Date(key + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

export default function Collections() {
  const [authUser] = useState(storedUser);
  const { socket } = useSocket();
  const [addedByMe, setAddedByMe] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [newPickups, setNewPickups] = useState([]);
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
  const [view, setView] = useState('all'), [searchText, setSearchText] = useState(''), [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState(() => dubaiDateKey()), [dateTo, setDateTo] = useState(() => dubaiDateKey()), [driver, setDriver] = useState('');
  const [people, setPeople] = useState({ drivers: [], owners: [] }), [peopleError, setPeopleError] = useState('');
  const [duplicates, setDuplicates] = useState([]), [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false), [duplicateReason, setDuplicateReason] = useState('');
  const [exporting, setExporting] = useState(false);
  const [filterResetKey, setFilterResetKey] = useState(0);
  const [noBagAttempt, setNoBagAttempt] = useState(null);
  const schedulingOperation = useRef(null);
  async function scheduleFollowUp({collectionDate, driverId}) {
    const { _id, updatedAt } = noBagAttempt;
    const key = JSON.stringify([_id, updatedAt, collectionDate, driverId]);
    if (key !== schedulingOperation.current?.key) {
      schedulingOperation.current = {key, eventId: globalThis.crypto?.randomUUID?.() || 'follow-up-'+Date.now()+'-'+Math.random().toString(36).slice(2)};
    }
    await scheduleCollectionFollowUp(_id, {
      driverId, collectionDate, expectedUpdatedAt: updatedAt, eventId: schedulingOperation.current.eventId,
    });
    setNotice('Follow-up pickup scheduled.');
    await load();
  }
  const [historicalRecord, setHistoricalRecord] = useState(null);
  const [assigning, setAssigning] = useState(null), [assignmentDriver, setAssignmentDriver] = useState(''), [assignmentNote, setAssignmentNote] = useState(''), [assignmentBusy, setAssignmentBusy] = useState(false), [assignmentError, setAssignmentError] = useState('');
  const assignmentSaving = useRef(false);
  const [rescheduling, setRescheduling] = useState(null), [rescheduleDate, setRescheduleDate] = useState(''), [rescheduleReason, setRescheduleReason] = useState(''), [rescheduleError, setRescheduleError] = useState(''), [rescheduleBusy, setRescheduleBusy] = useState(false);
  const rescheduleSaving = useRef(false);
  const [cancelling, setCancelling] = useState(null);
  const [undo, setUndo] = useState(null);
  useEffect(() => {
    if (!undo) return undefined;
    const timer = setTimeout(() => setUndo(null), 10000);
    return () => clearTimeout(timer);
  }, [undo]);
  const offerUndo = (message, saved, done) => { if (!saved?._id || !saved.updatedAt) { setNotice(message); return; } setNotice(''); setUndo({ message, revert: async () => { await api.post('/collections/' + saved._id + '/undo', { expectedUpdatedAt: saved.updatedAt }); setNotice(done); } }); };
  async function runUndo() {
    const current = undo; setUndo(null);
    if (!current) return;
    try { await current.revert(); }
    catch (err) { setListError(err.response?.data?.message || 'Could not undo. Make the change again from the pickup.'); }
    await load();
  }
  async function cancelPickup(record, reason) {
    const { data } = await api.post('/collections/' + record._id + '/cancel', { reason, expectedUpdatedAt: record.updatedAt });
    setCancelling(null);
    offerUndo((record.customerName || 'Pickup') + ' cancelled.', data?.data, 'Undone. ' + (record.customerName || 'The pickup') + ' is back.');
    await load();
  }
  async function reopenPickup(record) {
    setListError('');
    try { await api.post('/collections/' + record._id + '/reopen', { expectedUpdatedAt: record.updatedAt }); setNotice('Pickup restored.'); }
    catch (err) { setListError(err.response?.data?.message || 'Could not restore this pickup.'); }
    await load();
  }
  async function rescheduleCollection(event) {
    event.preventDefault(); if (rescheduleSaving.current) return;
    if (!rescheduleDate) { setRescheduleError('Choose a new collection date.'); return; }
    rescheduleSaving.current = true; setRescheduleBusy(true); setRescheduleError('');
    try {
      const { data } = await api.post(`/collections/${rescheduling._id}/reschedule`, { collectionDate: rescheduleDate, reason: rescheduleReason.trim(), expectedUpdatedAt: rescheduling.updatedAt });
      const record = rescheduling, from = dubaiDateKey(record.scheduledTime), moved = (record.customerName || 'Pickup') + ' moved to ' + dayLabel(rescheduleDate) + '.' + (record.driver ? ' Driver kept.' : '');
      setRescheduling(null);
      offerUndo(moved, data?.data, 'Undone. Back on ' + dayLabel(from) + '.');
      await load();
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
  useEffect(() => {
    if (!newPickups.length) return undefined;
    const timer = setTimeout(() => setNewPickups([]), 12000);
    return () => clearTimeout(timer);
  }, [newPickups]);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  const submitting = useRef(false);
  const update = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const selectedDate = form.collectionDate ? new Date(`${form.collectionDate}T12:00:00`) : undefined;
  function selectDate(key) {
    update('collectionDate', key);
    setCalendarOpen(false); setError('');
  }

  const [serviceDate, setServiceDate] = useState(() => dubaiDateKey());
  const [period, setPeriod] = useState('Service day');
  const [area, setArea] = useState('Collections');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [bulkMode, setBulkMode] = useState(false);
  const [evidenceFilter, setEvidenceFilter] = useState('');
  const moreMenu = useRef(null);
  const [detailRow, setDetailRow] = useState(null);
  const [selected, setSelected] = useState(new Map());
  const [bulkFailures, setBulkFailures] = useState([]);
  const [bulkDriver, setBulkDriver] = useState(''), [bulkNote, setBulkNote] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const bulkSaving = useRef(false);
  const range = {dateFrom, dateTo};
  const listView = area === 'Collections' && view === 'all' ? 'booked' : view;
  const params = {page, view: listView, search, ...range, driver, evidence:evidenceFilter, limit:pageSize, ...(addedByMe && {addedBy:'me'})};
  const { list, summary, detail, listError, summaryError, detailError, loading, connected,
    refresh: load, refundRefreshKey } = useCollectionWorkspace(params, serviceDate, detailRow?._id);
  const todayKey = dubaiDateKey();
  const [stripStart, setStripStart] = useState(() => mondayKey(dubaiDateKey()));
  useEffect(() => {
    setStripStart(current => serviceDate < current || serviceDate > addDaysToKey(current, 13) ? mondayKey(serviceDate) : current);
  }, [serviceDate]);
  const pickupDays = useCollectionCalendar(stripStart, addDaysToKey(stripStart, 13), Math.max(1, refundRefreshKey), area === 'Collections');
  const records = list?.data || [];
  const myId = list?.me || authUser?._id || authUser?.id;
  useEffect(() => {
    if (!socket) return undefined;
    const added = delivery => {
      if (delivery?.type !== 'Collection' || delivery.driver || !delivery.scheduledTime) return;
      if (myId && String(delivery.collectionRequest?.recordedBy || '') === String(myId)) return;
      setNewPickups(current => current.some(item => item._id === delivery._id) ? current : [...current, { _id: String(delivery._id), name: delivery.customerName, date: dubaiDateKey(delivery.scheduledTime) }]);
    };
    const assigned = delivery => { if (delivery?.driver) setNewPickups(current => current.filter(item => item._id !== String(delivery._id))); };
    socket.on('delivery:created', added);
    socket.on('delivery:updated', assigned);
    return () => { socket.off('delivery:created', added); socket.off('delivery:updated', assigned); };
  }, [socket, myId]);
  const toAssign = serviceDate >= todayKey ? summary?.day?.needDriver : 0;
  const pages = list?.pages;
  useEffect(() => {
    if (Number.isInteger(pages) && page > Math.max(1, pages)) setPage(Math.max(1, pages));
  }, [page, pages]);
  const canEditRefundRequest = list?.canEditRefundRequest === true;
  const counts = list?.counts || {};
  const singleDay = dateFrom && dateFrom === dateTo && !search && !driver && !evidenceFilter;
  const pastDay = singleDay && serviceDate < todayKey;
  const emptyDay = area === 'Collections' && singleDay && !addedByMe && view === 'all' && summary?.day && !summary.day.booked
    && !summaryError && !listError && list?.total === 0;
  const filtersOn = Boolean(search || driver || evidenceFilter || addedByMe);
  const statusTabs = pastDay
    ? [['all','All'],['not_collected','Not collected'],['completed','Collected'],['no_bags','No bags'],['follow_up','Needs follow-up'],['cancelled','Cancelled']]
    : [['all','All'],['to_assign','Needs a driver'],['in_progress','With a driver'],['completed','Collected'],['no_bags','No bags'],['follow_up','Needs follow-up'],['cancelled','Cancelled']];
  useEffect(() => {
    if (area !== 'Collections') return;
    if (pastDay && ['to_assign','in_progress'].includes(view)) setView('not_collected');
    else if (!pastDay && view === 'not_collected') setView('all');
  }, [area, pastDay, view]);
  const readTime = list && new Date(list.readAt).toLocaleTimeString('en-GB',{timeZone:'Asia/Dubai',hour:'2-digit',minute:'2-digit'});
  const liveMarker = list && (connected
    ? <span className="live" title="Changes appear automatically">Live</span>
    : <span className="live off" role="status">Reconnecting · updated {readTime} <button type="button" className="link" onClick={load} disabled={loading}>Retry</button></span>);
  const selectedRows = [...selected.values()];
  const quantities = selectedBags(selectedRows);
  const beginAssign = record => { setAssigning(record); setAssignmentDriver(record.driver?._id || ''); setAssignmentNote(''); setAssignmentError(''); };
  const beginReschedule = record => { setRescheduling(record); setRescheduleDate(''); setRescheduleReason(''); setRescheduleError(''); };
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
          await saveDeliveryAssignment('assign', { deliveryIds: [row._id], driverId: bulkDriver, expectedUpdatedAt: row.updatedAt, ...(bulkNote.trim() && { note: bulkNote.trim() }) });
          successes.push(row);
        } catch (err) {
          failures.push({ id: row._id, name: row.customerName, message: err.response?.data?.message || 'Assignment unconfirmed. Retry to check the same operation.' });
        }
      }
      chooseRows(successes, false);
      if (!failures.length) setBulkNote('');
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
      const { data } = await saveDeliveryAssignment('assign', { deliveryIds: [assigning._id], driverId: assignmentDriver, expectedUpdatedAt: assigning.updatedAt, ...(assignmentNote.trim() && { note: assignmentNote.trim() }) });
      const record = assigning, previous = String(record.driver?._id || record.driver || ''), chosen = people.drivers.find(person => person._id === assignmentDriver)?.name || 'the driver';
      setAssigning(null);
      if (previous === assignmentDriver) setNotice('Driver assigned.');
      else offerUndo((record.customerName || 'Pickup') + (previous ? ' moved to ' : ' assigned to ') + chosen + '.', data?.data?.deliveries?.[0], previous ? 'Undone. The first driver has it again.' : 'Undone. It needs a driver again.');
      await load();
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
    try { await exportCollectionRows(api, { view: listView, search, ...range, driver, evidence:evidenceFilter, ...(addedByMe && {addedBy:'me'}) }, area === 'History' ? 'collection-history.csv' : 'collections.csv'); }
    catch { setListError('Could not export. Try a narrower date range and retry.'); }
    finally { setExporting(false); }
  }
  function clearFilters() {
    setSearchText(''); setSearch(''); setDriver(''); setEvidenceFilter('');
    setPage(1); setFilterResetKey(current=>current+1);
  }
  function selectDates(name,start,end) {
    setPeriod(name); setDateFrom(start || ''); setDateTo(end || ''); setNotice(''); setListError('');
    setServiceDate(start || end || dubaiDateKey()); setPage(1);
  }
  function navigate(next) {
    setArea(next); setView(next==='History' ? 'history' : 'all');
    clearFilters(); setBulkMode(false); setSelected(new Map()); setBulkFailures([]);
    const today = dubaiDateKey();
    selectDates(next==='Collections' ? 'Service day' : 'All dates', next==='Collections'?today:'', next==='Collections'?today:'');
  }
  function moreAction(action) { moreMenu.current.open=false; action(); }


  useEffect(() => {
    let active = true;
    setCustomers([]); setSearchError(''); setSearching(false);
    if (form.customerId || query.trim().length < 2) return undefined;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/customers', { params: { search: query.trim(), limit: 15 } });
        if (active) setCustomers(data.data || []);
      } catch (err) { if (active) setSearchError('Customer search failed. Edit the search to retry.'); }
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

  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    if (!form.customerId || !form.address.trim()) { setError('Select a customer with a saved collection address.'); return; }
    if (!selectedDate) { setError('Choose a collection date.'); setCalendarOpen(true); return; }
    if (form.collectionDate < dubaiDateKey()) { setError('Choose today or a later date in Dubai.'); return; }
    const extraDay = !isCollectionDay(form.collectionDate);
    if (extraDay && !form.offScheduleReason.trim()) { setError('Add a reason for a pickup outside Tuesday, Friday or Saturday.'); return; }
    submitting.current = true; setSaving(true); setError(''); setNotice('');
    try {
      const { driverId, offScheduleReason, ...request } = form;
      const { data } = await api.post('/collections', { ...request, ...(extraDay && { offScheduleReason: offScheduleReason.trim() }), expectedQuantity: form.expectedQuantity === '' ? null : Number(form.expectedQuantity), duplicateAcknowledged, duplicateReason });
      let message = 'Pickup added.';
      const created = data?.data;
      if (driverId && created?._id) {
        try {
          await saveDeliveryAssignment('assign', { deliveryIds: [created._id], driverId, expectedUpdatedAt: created.updatedAt });
          message = 'Pickup added and sent to the driver.';
        } catch (err) { message = 'Pickup added, but the driver was not assigned: ' + (err.response?.data?.message || 'try Assign driver in the list.'); }
      }
      setForm(emptyForm()); setQuery(''); setCalendarOpen(false);
      setFormOpen(false);
      setDuplicates([]); setDuplicateAcknowledged(false); setDuplicateReason('');
      navigate('Collections'); setView(driverId ? 'all' : 'to_assign'); selectDates('Service day',form.collectionDate,form.collectionDate);
      setNotice(message); await load();
    } catch (err) { setError(err.response?.data?.message || 'Could not create the request. Your entries have been kept.'); if (err.response?.data?.code === 'POSSIBLE_DUPLICATE') { setDuplicates(err.response.data.duplicates || []); setDuplicateAcknowledged(false); } }
    finally { submitting.current = false; setSaving(false); }
  }

  return <div className="collection-review"><section className="review">
    <div className="heading"><h1>Bag collections</h1><span className="spacer"/>
      {process.env.REACT_APP_COLLECTIONS_SAMPLE_DATA==='true' && <span className="sample">Sample data</span>}
      {area!=='Refunds' && <button type="button" className="outlined export" onClick={exportRows} disabled={exporting}>{exporting ? 'Exporting…' : 'Export'}</button>}
      {area==='Collections' && toAssign > 0 && <button type="button" className="outlined assign-drivers" onClick={() => { setNewPickups([]); setAssignOpen(true); }}>Assign drivers<span className="count" aria-label={toAssign + ' pickups need a driver'}>{toAssign}</span></button>}
      <button type="button" className="add" onClick={() => { setNotice(''); setError(''); if (!formOpen && serviceDate >= todayKey && area==='Collections') setForm(current => current.collectionDate || current.customerId ? current : { ...current, collectionDate: serviceDate }); setFormOpen(true); }}><Plus/> <span>Add pickup</span></button>
    </div>
    <nav className="tabbar" role="tablist" aria-label="Workspace">{['Collections','Refunds','History'].map(tab=><button key={tab} type="button" role="tab"
      className={area===tab?'active':''} aria-selected={area===tab} onClick={()=>navigate(tab)}>{tab}</button>)}<span className="spacer"/>
      <details ref={moreMenu} className="menuwrap admin-more"><summary>More <ChevronDown/></summary><div className="popover">
        <button onClick={()=>moreAction(()=>{navigate('Collections');setView('open');selectDates('Due and overdue','',dubaiDateKey());})}>Due and overdue</button>
        <button onClick={()=>moreAction(()=>{navigate('History');setView('archived');})}>Archived requests</button>
        <button onClick={()=>moreAction(()=>{navigate('Collections');setView('all');setBulkMode(true);})}>Bulk driver assignment</button>
        {canEditRefundRequest && <button onClick={()=>moreAction(()=>{setArchiveOpen(true);setArchiveRows(null);setArchiveReason('');setArchiveError('');})}>Archive older collections</button>}
      </div></details>
    </nav>
    {area!=='Collections' && <div className="schedule"><DateFilter date={serviceDate} endDate={dateTo || serviceDate} period={period} onSelect={selectDates} refreshKey={refundRefreshKey}/>
      <span className="spacer"/>{liveMarker}</div>}
    {area==='Collections' && <CollectionDayStrip start={stripStart} days={pickupDays.days} error={pickupDays.error} loaded={pickupDays.loaded} onRetry={pickupDays.retry} today={todayKey}
      selected={period==='Service day' ? serviceDate : ''} onSelect={key => selectDates('Service day', key, key)} onShift={delta => setStripStart(current => addDaysToKey(current, delta))}
      tools={<><DateFilter date={serviceDate} endDate={dateTo || serviceDate} period={period} onSelect={selectDates} refreshKey={refundRefreshKey}/>
        {serviceDate !== todayKey && <button type="button" className="today-jump" onClick={() => selectDates('Service day', todayKey, todayKey)}>Today</button>}
        <span className="spacer"/>{liveMarker}</>}/>}
    {area==='Collections' && emptyDay && <EmptyDay date={serviceDate} today={todayKey} next={summary?.next} cancelled={counts.cancelled || 0} onCancelled={() => { setView('cancelled'); setPage(1); }}
      onAdd={() => { setNotice(''); setError(''); setForm(current => current.customerId ? current : { ...current, collectionDate: serviceDate }); setFormOpen(true); }}
      onSelectDay={key => selectDates('Service day', key, key)}/>}
    {area==='Collections' && !emptyDay && <>{singleDay && !addedByMe
      ? <PickupDaySummary date={serviceDate} today={todayKey} day={summary?.day}
          onView={key => { setView(key); setPage(1); }} onAssign={() => setAssignOpen(true)}/>
      : <PeriodSummary counts={counts} scope={addedByMe ? 'added by you' + (singleDay ? ' for ' + dayLabel(serviceDate) : ' in this period') : 'in this view'} onView={key => { setView(key); setPage(1); }}/>}
    {summaryError && <p role="alert" className="collection-error">{summaryError} {summary && 'Showing the last loaded totals.'}</p>}
    <nav className="statusbar" role="tablist" aria-label="Pickup status">{statusTabs.map(([key,label])=>{
      const count=key==='no_bags'?list?.noBagsCount:key==='all'?counts.booked ?? counts.all:counts[key];
      if (key!=='all' && key!==view && list && count === 0) return null;
      return <button key={key} type="button" role="tab" className={key===view?'active':''} aria-selected={key===view}
        onClick={()=>{setView(key);setBulkMode(false);setSelected(new Map());setPage(1);}}>{label}{Number.isInteger(count) && <> <span className="tab-count">{count}</span></>}</button>;
    })}</nav></>}
    {area!=='Collections' && <h2>{area==='Refunds'?'Collection refunds':view==='archived'?'Archived collections':'Collection history'}</h2>}
    {view==='open' && <h2>Due and overdue</h2>}
    {!emptyDay && <div className="tools"><div className="search"><Search/><input type="search" id="collection-list-search" aria-label="Search collections"
      placeholder="Search name, phone or customer ID" value={searchText} maxLength={120}
      onChange={e=>{if(!searchText && e.target.value && area==='Collections' && view!=='no_bags')setView('all');setSearchText(e.target.value);setPage(1);}}/>
      {searchText && <button aria-label="Clear search" onClick={()=>{setSearchText('');setSearch('');setPage(1);}}><X/></button>}</div>
      {area!=='Refunds' && <button type="button" className="outlined added-by-toggle" aria-pressed={addedByMe} onClick={() => { setAddedByMe(!addedByMe); setPage(1); }}>Added by me</button>}
      {area!=='Refunds' && <><select id="collection-driver-filter" aria-label="Driver" value={driver} onChange={e=>{setDriver(e.target.value);setPage(1);}}>
        <option value="">All drivers</option><option value="unassigned">Without a driver</option>{people.drivers.map(person=><option key={person._id} value={person._id}>{person.name}</option>)}
      </select><button type="button" aria-expanded={filtersOpen} className={evidenceFilter?'filter-on':''} onClick={()=>setFiltersOpen(!filtersOpen)}><SlidersHorizontal/> Filters</button></>}
    </div>}
    {area!=='Refunds' && !emptyDay && filtersOpen && <div className="extra"><label>Evidence <select value={evidenceFilter} onChange={e=>{setEvidenceFilter(e.target.value);setPage(1);}}>
      <option value="">All evidence</option><option value="photo">Has photo</option><option value="qr">Has QR scans</option><option value="unknown">Unknown quantity</option>
    </select></label><button onClick={clearFilters}>Clear filters</button></div>}
    {peopleError && <p role="alert" className="collection-error">{peopleError}</p>}
    {editChanged && <p role="alert" className="collection-error">This collection changed while you were editing. Your entries have been kept. Reopen its details to review the current record.</p>}
    <Dialog open={formOpen} onClose={() => { if (!saving) setFormOpen(false); }} disableEscapeKeyDown={saving} fullWidth maxWidth="sm" aria-labelledby="collection-modal-title">
      <section className="collection-page collection-card collection-modal-card">
        <div className="collection-modal-heading"><h2 id="collection-modal-title">Add a pickup</h2><button type="button" className="collection-secondary" aria-label="Close add pickup" disabled={saving} onClick={() => setFormOpen(false)}><X size={18} /></button></div>
        <form onSubmit={submit}>
          <fieldset disabled={saving}>
            <legend className="sr-only">Collection request details</legend>
            <div>
              <label htmlFor="collection-customer">Customer</label>
              <div className="collection-search"><Search size={17} /><input id="collection-customer" autoFocus value={query} autoComplete="off" placeholder="Search name, phone, email or customer ID" onChange={event => { setQuery(event.target.value); setError(''); setForm(current => ({ ...emptyForm(), collectionDate: current.collectionDate, offScheduleReason: current.offScheduleReason, driverId: current.driverId })); }} /></div>
              <div aria-live="polite" className="collection-hint">{form.customerId ? [form.customerId, form.phone, form.address || 'Add an address to this customer’s profile before scheduling.'].filter(Boolean).join(' · ') : searching ? 'Searching…' : searchError || (query.trim().length >= 2 && !customers.length ? 'No matching customers.' : '')}</div>
              {!!customers.length && <ul className="collection-results">{customers.map(customer => <li key={customer.customerId}><button type="button" onClick={() => selectCustomer(customer)}><strong>{[customer.firstName, customer.lastName].filter(Boolean).join(' ') || customer.customerId}</strong><span>{customer.customerId} · {customer.phone || customer.email || 'No contact saved'}</span></button></li>)}</ul>}
            </div>
            <label htmlFor="collection-date">Pickup day · Dubai</label>
            <button id="collection-date" type="button" className="collection-secondary" aria-expanded={calendarOpen} aria-controls="collection-calendar" onClick={() => setCalendarOpen(current => !current)}>{selectedDate ? selectedDate.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : 'Choose a collection date'}</button>
            <p className="collection-hint">Usual pickup days are Tuesday, Friday and Saturday. Any other day, including today for an emergency, needs a short reason.</p>
            {calendarOpen && <div id="collection-calendar" className="collection-calendar"><CollectionDatePicker today={dubaiDateKey()} value={form.collectionDate} onChange={selectDate} /></div>}
            {form.collectionDate && !isCollectionDay(form.collectionDate) && <><label htmlFor="collection-off-schedule-reason">Reason for this extra pickup day (required)</label>
              <input id="collection-off-schedule-reason" required maxLength={500} value={form.offScheduleReason} onChange={event => update('offScheduleReason', event.target.value)} /></>}
            <label htmlFor="collection-new-driver">Driver (optional)</label>
            <select id="collection-new-driver" value={form.driverId} onChange={event => update('driverId', event.target.value)}><option value="">Assign later</option>{people.drivers.map(person => <option key={person._id} value={person._id}>{person.name}</option>)}</select>
            <p className="collection-hint">{form.driverId ? (form.collectionDate === dubaiDateKey() ? 'The driver’s app shows this pickup right away.' : 'The driver’s app shows this pickup on its day, from 4 PM the day before.') : 'Without a driver the pickup appears under To assign.'}</p>
            {!!duplicates.length && <section className="collection-duplicate-warning" aria-label="Possible duplicate requests"><h3>Review possible duplicates</h3><p>A matching customer or phone already has an open request on this date. This is a warning, not a confirmed duplicate.</p><ul>{duplicates.map(row => <li key={row._id}><Link to={`/deliveries/${row._id}`} target="_blank" rel="noreferrer">{row.customerName} · {formatDate(row.scheduledTime)} · {row.status}</Link></li>)}</ul><label className="collection-checkbox"><input type="checkbox" checked={duplicateAcknowledged} onChange={event => setDuplicateAcknowledged(event.target.checked)} />I reviewed these requests and need another collection</label><label htmlFor="collection-duplicate-reason">Reason for another request</label><textarea id="collection-duplicate-reason" maxLength={1000} required={duplicateAcknowledged} value={duplicateReason} onChange={event => setDuplicateReason(event.target.value)} /></section>}
            {error && <p className="collection-error" role="alert">{error}</p>}
            <button type="submit" className="collection-primary" disabled={!form.customerId || !form.address.trim() || !form.collectionDate || (!isCollectionDay(form.collectionDate) && !form.offScheduleReason.trim()) || (!!duplicates.length && (!duplicateAcknowledged || !duplicateReason.trim()))}>{saving ? 'Saving pickup…' : duplicates.length ? 'Save another pickup' : 'Save pickup'}</button>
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
    {historicalRecord && <CollectionHistoricalResult record={historicalRecord} drivers={people.drivers} onClose={() => setHistoricalRecord(null)} onSaved={() => { setHistoricalRecord(null); setNotice('Historical collection result recorded.'); load(); }} />}
    <Dialog open={!!rescheduling} onClose={() => { if (!rescheduleBusy) setRescheduling(null); }} disableEscapeKeyDown={rescheduleBusy} fullWidth maxWidth="sm" aria-labelledby="collection-reschedule-title">
      <section className="collection-card"><h2 id="collection-reschedule-title">Change day</h2><p><strong>{rescheduling?.customerName}</strong></p><p>Dates stay unchanged until staff reschedule. Choose today or later. Tuesday, Friday and Saturday are the usual days; for any other day your reason explains the extra pickup. The assigned driver stays assigned.</p>
        {editChanged && <p role="alert">Another update arrived. Your unsaved date and reason are preserved.</p>}<form onSubmit={rescheduleCollection}><fieldset disabled={rescheduleBusy}><legend className="sr-only">Collection reschedule</legend><p>Current service date · {rescheduling && dubaiDateKey(rescheduling.scheduledTime)}</p>
          {rescheduling && <CollectionDatePicker today={dubaiDateKey()} excluded={dubaiDateKey(rescheduling.scheduledTime)} value={rescheduleDate} onChange={setRescheduleDate}/>}
          <label htmlFor="collection-reschedule-reason">Reschedule reason (required)</label><textarea id="collection-reschedule-reason" required maxLength={rescheduleDate && !isCollectionDay(rescheduleDate) ? 500 : 1000} value={rescheduleReason} onChange={event => setRescheduleReason(event.target.value)} />
          {rescheduleError && <p role="alert" className="collection-error">{rescheduleError}</p>}
          <div className="collection-refund-filters"><button type="submit" className="collection-primary">{rescheduleBusy ? 'Saving…' : 'Save new day'}</button><button type="button" className="collection-secondary" onClick={() => setRescheduling(null)}>Cancel</button></div>
        </fieldset></form>
      </section>
    </Dialog>
    <Dialog open={!!assigning} onClose={() => { if (!assignmentBusy) setAssigning(null); }} disableEscapeKeyDown={assignmentBusy} fullWidth maxWidth="sm" aria-labelledby="collection-assignment-title">
      <section className="collection-card"><h2 id="collection-assignment-title">{assigning?.driver ? 'Change driver' : 'Assign a driver'}</h2><p><strong>{assigning?.customerName}</strong></p>{editChanged && <p role="alert">Another update arrived. Review the current record before assigning.</p>}<form onSubmit={assignDriver}><fieldset disabled={assignmentBusy}><legend className="sr-only">Driver assignment</legend>
        <label htmlFor="collection-assign-driver">Driver</label><select id="collection-assign-driver" required value={assignmentDriver} onChange={event => setAssignmentDriver(event.target.value)}><option value="">Choose a driver</option>{people.drivers.map(person => <option key={person._id} value={person._id}>{person.name}</option>)}</select>
        <label htmlFor="collection-assign-note">Note (optional)</label><input id="collection-assign-note" maxLength={300} placeholder="For example: Ali is off sick" value={assignmentNote} onChange={event => setAssignmentNote(event.target.value)} />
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
    {area!=='Refunds' && !emptyDay && <section className="collection-register-db" aria-label={area+' register'}>
        {selectedRows.length > 0 && <section aria-label="Bulk assignment" className="collection-bulk">
          <div><strong>{selectedRows.length} selected pickups</strong><small>{quantities.known} known expected bags · {quantities.unknown} with unknown quantities</small></div>
          <select aria-label="Driver for selected pickups" value={bulkDriver} disabled={bulkBusy} onChange={e => setBulkDriver(e.target.value)}><option value="">Choose a driver</option>{people.drivers.map(person => <option key={person._id} value={person._id}>{person.name}</option>)}</select>
          <input aria-label="Note for selected pickups (optional)" placeholder="Note (optional)" maxLength={300} value={bulkNote} disabled={bulkBusy} onChange={e => setBulkNote(e.target.value)} />
          <button type="button" className="collection-secondary" disabled={!bulkDriver || bulkBusy} onClick={assignSelected}>{bulkBusy ? 'Assigning…' : 'Assign selected'}</button>
          <button type="button" className="collection-secondary" disabled={bulkBusy} onClick={() => { setSelected(new Map()); setBulkFailures([]); }}>Clear selection</button>
        </section>}
        {bulkFailures.length > 0 && <ul role="alert" className="collection-error">{bulkFailures.map(item => <li key={item.id}>{item.name} · {item.id} · {item.message}</li>)}</ul>}
        {(listError || actionError) && <p role="alert" className="collection-error">{listError || actionError} {list && 'Showing the last loaded records.'}</p>}
        {loading && !list && <p role="status" className="collection-loading">Loading pickups…</p>}
        {list && !listError && !records.length && (filtersOn
          ? <div className="collection-empty"><p>No pickups match these filters.</p><button type="button" className="outlined" onClick={() => { clearFilters(); setAddedByMe(false); }}>Clear filters</button></div>
          : <p className="collection-empty">No pickups in this view.</p>)}
        {!!records.length && view === 'no_bags' && <NoBagsTable rows={records.map(attemptSummary)} onSchedule={setNoBagAttempt}
          onDetails={setDetailRow} disabled={bulkBusy || !!listError || !people.drivers.length} />}
        {!!records.length && view !== 'no_bags' && (bulkMode
          ? <CollectionPickupTable rows={records} selected={selected} onSelect={chooseRows} onDetails={setDetailRow} onAssign={beginAssign}
              onSchedule={row=>setNoBagAttempt(attemptSummary(row))} disabled={bulkBusy || !!listError} canLoadDrivers={people.drivers.length>0}/>
          : <CollectionRegisterTable rows={records} view={view} onDetails={setDetailRow} onAssign={people.drivers.length && !listError ? beginAssign : undefined}
              onReschedule={listError ? undefined : beginReschedule} onCancel={listError ? undefined : setCancelling}/>)}
        {list && <footer><div>{records.length>0 && 'Showing '+((page-1)*pageSize+1)+'–'+((page-1)*pageSize+records.length)+' of '+list.total+' pickups'}
          </div>
          {pages>1 && <nav className="pages" aria-label="Collection pages"><button aria-label="Previous page" disabled={page===1||loading} onClick={()=>setPage(page-1)}><ChevronLeft/></button>
            <span>Page {page} of {pages}</span><button aria-label="Next page" disabled={page>=pages||loading} onClick={()=>setPage(page+1)}><ChevronRight/></button></nav>}</footer>}
      </section>}
      {area==='Refunds' && <CollectionRefundTracker search={search} dateFrom={dateFrom} dateTo={dateTo} owners={people.owners}
        resetKey={filterResetKey} refreshKey={refundRefreshKey} onUpdated={load} onCancelRefund={canEditRefundRequest ? record=>editRefundRequest(record,true):undefined}/>}
    <AssignDriversSheet open={assignOpen} date={serviceDate} drivers={people.drivers} onClose={() => setAssignOpen(false)}
      onSaved={(saved, tried) => { setNotice(saved === tried ? saved + ' pickup' + (saved === 1 ? '' : 's') + ' assigned.' : saved + ' of ' + tried + ' pickups assigned. Check the ones marked in red.'); load(); }}
/>
    {cancelling && <CancelPickupDialog key={'cancel-' + cancelling._id} record={cancelling} onCancel={cancelPickup} onClose={() => setCancelling(null)}/>}
    {noBagAttempt && <NoBagScheduleDialog key={'schedule-' + noBagAttempt._id} attempt={noBagAttempt}
      today={dubaiDateKey()} drivers={people.drivers} onSave={scheduleFollowUp} onClose={() => setNoBagAttempt(null)} />}
    {detailRow && <CollectionPickupDetail key={detailRow._id} row={detailRow} detail={detail} error={detailError} loading={loading} onClose={() => setDetailRow(null)} refresh={load} canManage={canEditRefundRequest} archiveBusy={archiveBusy} onRestore={restoreCollection} onEditRefund={editRefundRequest} onReschedule={beginReschedule}
      onCancel={setCancelling} onReopen={reopenPickup}
      onAssign={people.drivers.length && !listError ? beginAssign : undefined}
      onSchedule={people.drivers.length && !listError ? row=>setNoBagAttempt(attemptSummary(row)) : undefined} onHistory={setHistoricalRecord} />}
    <div className="toast-stack" aria-live="polite">
      {newPickups.length > 0 && <div className="toast new-pickup-banner" role="status">
        <span>{newPickups.length === 1 ? newPickups[0].name + ' added for ' + dayLabel(newPickups[0].date) : newPickups.length + ' new pickups added'} · needs a driver</span>
        <button type="button" className="toast-action" onClick={() => { const day = newPickups[0].date; setNewPickups([]); navigate('Collections'); selectDates('Service day', day, day); setAssignOpen(true); }}>Assign</button>
        <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => setNewPickups([])}><X size={14}/></button></div>}
      {undo && <div className="toast collection-notice" role="status"><span>{undo.message}</span>
        <button type="button" className="toast-action" onClick={runUndo}>Undo</button>
        <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => setUndo(null)}><X size={14}/></button></div>}
      {!formOpen && notice && <div className="toast collection-notice" role="status"><span>{notice}</span>
        <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => setNotice('')}><X size={14}/></button></div>}
    </div>
  </section></div>;
}
