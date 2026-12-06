import React, { useRef, useState } from 'react';
import { addedByText } from './CollectionRegisterTable';
import {resolveDeliveryPhotoUrl} from '../deliveries/deliveryEvidenceFormatting';
import NoBagPhoto from './NoBagPhoto';
import Drawer from '@mui/material/Drawer';
import { Link } from 'react-router-dom';
import api from '../../utils/api';
import { canCancelPickup, canChangeDay, canReopenPickup, collectionIsOpen } from '../../utils/collectionOperations';
import { canAssign, pickupOutcome, timestamp } from './CollectionPickupTable';

const pickupDay = key => new Date(key + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const formatDate = value => new Date(value).toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', dateStyle: 'medium' });
const historyLabels = { collection_rescheduled: 'Day changed', collection_cancelled: 'Cancelled', collection_reopened: 'Restored', collection_change_undone: 'Change undone', driver_assigned: 'Driver assigned', driver_reassigned: 'Driver changed', driver_unassigned: 'Driver removed' };
const historyLabel = status => historyLabels[status] || String(status || 'Update').replaceAll('_', ' ');

export default function CollectionPickupDetail({ row, detail, error, loading, onClose, refresh, canManage, archiveBusy, onRestore, onEditRefund, onReschedule, onHistory, onAssign, onSchedule, onCancel, onReopen }) {
  const record = { ...row, ...detail };
  const pickup = record.pickup || {};
  const savedPhotos = [record.proof?.photoUrl, ...(record.proof?.images || [])]
    .map(image => typeof image === 'string' ? image : image?.url)
    .filter(url => url && /^(?:https?:\/\/|\/(?!\/))/.test(url) && url !== record.collectionDetails?.collectedPhotoUrl)
    .map(resolveDeliveryPhotoUrl).filter(Boolean);
  const driverName = record.driver ? [record.driver.profile?.firstName, record.driver.profile?.lastName].filter(Boolean).join(' ') : '';
  const phone = record.collectionRequest?.phone || record.phone || '';
  const evidenceRecorded = [pickup.reportedQuantity, pickup.validatedLabelCount, pickup.occurredAt, pickup.evidenceMethod].some(value => value != null && value !== '');
  const proofPhotos = pickup.outcome === 'no_bags' ? [] : [...new Set(savedPhotos)];
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [editError, setEditError] = useState('');
  const saving = useRef(false);
  const concurrent = edit && edit.revision !== record.updatedAt;
  const beginEdit = () => {
    setEdit({ value: pickup.expectedQuantity ?? '', revision: record.updatedAt,
      eventId: globalThis.crypto?.randomUUID?.() || 'quantity-' + Date.now() + '-' + Math.random().toString(36).slice(2) });
    setEditError('');
  };
  const save = async event => {
    event.preventDefault();
    if (saving.current || concurrent) return;
    saving.current = true;
    setBusy(true); setEditError('');
    try {
      await api.patch('/collections/' + record._id + '/expected-quantity', {
        expectedQuantity: edit.value === '' ? null : Number(edit.value), expectedUpdatedAt: edit.revision, eventId: edit.eventId,
      });
      setEdit(null); await refresh();
    } catch (cause) {
      setEditError(cause.response?.data?.message || 'Could not save expected bags. Your entry is still here.');
    } finally { setBusy(false); saving.current = false; }
  };

  return <Drawer anchor="right" open onClose={busy ? undefined : onClose} PaperProps={{ role: 'dialog', 'aria-modal': true, 'aria-labelledby': 'pickup-detail-title', className: 'collection-drawer-paper' }}>
    <section className="collection-page collection-card collection-drawer">
      <header className="collection-modal-heading"><h2 id="pickup-detail-title">{record.customerName}</h2><button type="button" className="collection-secondary" disabled={busy} onClick={onClose}>Close details</button></header>
      {error && <p role="alert" className="collection-error">{error} {detail && 'Showing the last loaded detail.'} <button type="button" onClick={refresh}>Retry</button></p>}
      {loading && !detail && <p role="status">Loading detail…</p>}
      <div className="detail-actions" aria-label="Change this pickup">
        {onAssign && canAssign(record) && <button type="button" className={record.driver ? 'collection-secondary' : 'collection-primary'} onClick={()=>onAssign(record)}>{record.driver ? 'Change driver':'Assign a driver'}</button>}
        {onReschedule && canChangeDay(record) && <button type="button" className="collection-secondary" onClick={() => onReschedule(record)}>Change day</button>}
        {onCancel && canCancelPickup(record) && <button type="button" className="collection-secondary danger" onClick={() => onCancel(record)}>Cancel pickup</button>}
        {onReopen && canReopenPickup(record) && <button type="button" className="collection-secondary" onClick={() => onReopen(record)}>Restore pickup</button>}
        {onSchedule && pickup.outcome==='no_bags' && !record.collectionRequest?.followUpId && !record.collectionArchive?.archivedAt && <button type="button" className="collection-secondary" onClick={()=>onSchedule(record)}>Schedule pickup</button>}
      </div>
      <dl className="collection-evidence detail-facts">
        {record.status === 'cancelled' && <><dt>Cancelled</dt><dd>{record.collectionRequest?.cancellation ? record.collectionRequest.cancellation.reason + ' · ' + record.collectionRequest.cancellation.actorName : 'Reason not recorded'}</dd></>}
        <dt>Pickup day</dt><dd>{pickup.serviceDate ? pickupDay(pickup.serviceDate) : 'Not scheduled'}</dd>
        <dt>Status</dt><dd>{pickupOutcome(record)}</dd>
        <dt>Driver</dt><dd>{driverName || 'No driver yet'}</dd>
        <dt>Phone</dt><dd>{phone ? <a href={`tel:${phone}`}>{phone}</a> : 'Not recorded'}</dd>
        <dt>Address</dt><dd>{record.address || 'Address not recorded'}</dd>
        <dt>User ID</dt><dd>{pickup.user_id || 'User ID unavailable'}</dd>
        <dt>Added by</dt><dd>{record.addedBy ? addedByText(record).replace(/^Added by /, '') : 'Not recorded'}</dd>
        <dt>Refund</dt><dd>{record.collectionRequest?.refundRequestedAfterCollection === true ? 'Requested after collection' : record.collectionRequest?.refundRequestedAfterCollection === false ? 'Not requested' : 'Not recorded'}</dd>
      </dl>
      <div className="detail-actions">
        {canManage && collectionIsOpen(record.status) && <button type="button" className="collection-secondary" onClick={() => onHistory(record)}>Record historical result</button>}
        {canManage && record.collectionRefund?.status !== 'refunded' && <button type="button" className="collection-secondary" onClick={() => onEditRefund(record)}>Edit refund request</button>}
      </div>
      <details className="detail-evidence" open={evidenceRecorded}><summary>Bags and evidence{evidenceRecorded ? '' : ' · nothing recorded yet'}</summary>
      <dl className="collection-evidence">
        <dt>Expected bags</dt><dd>{pickup.expectedQuantity ?? 'Not confirmed'}{pickup.expectedQuantitySource && ' · ' + pickup.expectedQuantitySource.replaceAll('_', ' ')}</dd>
        <dt>Driver-reported bags</dt><dd>{pickup.reportedQuantity ?? 'Not recorded'}</dd>
        <dt>Validated labels</dt><dd>{pickup.validatedLabelCount ?? 'Not recorded'}</dd>
        <dt>Reconciliation</dt><dd>Not verified. Bag balances are not checked against driver counts yet.</dd>
        <dt>Occurred · Dubai</dt><dd>{timestamp(pickup.occurredAt)}</dd><dt>Received · Dubai</dt><dd>{timestamp(pickup.receivedAt)}</dd>
        <dt>Evidence method</dt><dd>{pickup.evidenceMethod || 'Not recorded'}</dd>
      </dl>
      {collectionIsOpen(record.status) && !record.collectionArchive?.archivedAt && (edit ? <form onSubmit={save}>
        <label htmlFor="edit-pickup-quantity">Expected bags</label><input id="edit-pickup-quantity" type="number" min="0" max="100" step="1" disabled={busy} value={edit.value} onChange={event => setEdit({ ...edit, value: event.target.value })} />
        {concurrent && <p role="alert" className="collection-error">Another update arrived while you were editing. Your draft is preserved. <button type="button" onClick={beginEdit}>Use latest record</button></p>}
        {editError && <p role="alert">{editError}</p>}
        <button className="collection-secondary" type="submit" disabled={busy || concurrent}>Save expected bags</button> <button className="collection-secondary" type="button" disabled={busy} onClick={() => setEdit(null)}>Cancel edit</button>
      </form> : <button type="button" className="collection-secondary" disabled={!detail || !record.updatedAt} onClick={beginEdit}>Edit expected bags</button>)}
      </details>
      {record.collectionRequest?.followUpId && <p><Link to={'/deliveries/'+record.collectionRequest.followUpId}>Follow-up scheduled · view linked pickup</Link></p>}
      {record.collectionRequest?.previousAttemptId && <p><Link to={'/deliveries/'+record.collectionRequest.previousAttemptId}>View original no-bag attempt</Link></p>}
      {record.collectionRequest?.offScheduleReason && <p><strong>Extra pickup day</strong><br />{record.collectionRequest.offScheduleReason}</p>}
      {record.notes && <p><strong>Collection notes</strong><br />{record.notes}</p>}
      {proofPhotos.map((url, i) => <p key={url}><a href={url} target="_blank" rel="noreferrer">View proof photo {i + 1}</a></p>)}
          {record.collectionArchive?.archivedAt && <p>Archived {formatDate(record.collectionArchive.archivedAt)} by {record.collectionArchive.archivedByName}: {record.collectionArchive.reason}</p>}
          {canManage && record.collectionArchive?.archivedAt && <button type="button" className="collection-secondary" disabled={archiveBusy} onClick={() => onRestore(record)}>Restore collection</button>}
          {record.possibleDuplicateId && <p className="collection-duplicate-warning"><strong>Possible duplicate request.</strong> A matching customer or phone has another open collection on this date. <Link to={`/deliveries/${record.possibleDuplicateId}`}>Review the other request</Link> before dispatch. This is not a confirmed duplicate.</p>}
          {!!record.collectionRequest?.editHistory?.length && <details><summary>Refund-request edit history</summary>{record.collectionRequest.editHistory.map(event => <p key={event.eventId}>{event.previousRefundRequested === true ? 'Requested' : event.previousRefundRequested === false ? 'Not requested' : 'Not recorded'} → {event.refundRequested ? 'Requested' : 'Not requested'} · {event.actorName} · {new Date(event.timestamp).toLocaleString('en-GB', { timeZone: 'Asia/Dubai' })} Dubai<br />{event.reason}</p>)}</details>}
          {record.collectionDetails?.manualReport && <p>Historical report: {record.collectionDetails.manualReport.businessDate} · {record.collectionDetails.noBagsAvailable ? 'No bag outside' : 'Bag collected'} · {record.collectionDetails.manualReport.timePrecision === 'date_only' ? 'Time not supplied' : `${formatDate(record.collectionDetails.manualReport.occurredAt)} · ${new Date(record.collectionDetails.manualReport.occurredAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' })} Dubai`}<br />Entered by {record.collectionDetails.manualReport.recordedByName} · {formatDate(record.collectionDetails.manualReport.recordedAt)}{record.collectionDetails.manualReport.photoMissingReason && <><br />{record.collectionDetails.manualReport.photoMissingReason}</>}</p>}
          {pickup.outcome === 'no_bags' ? <NoBagPhoto photoUrl={record.collectionDetails?.collectedPhotoUrl} visit={record}/> : record.collectionDetails?.collectedPhotoUrl && <a href={record.collectionDetails.collectedPhotoUrl} target="_blank" rel="noreferrer">View collection photo</a>}
          {record.collectionRequest?.duplicateReason && <p>Additional request reason: {record.collectionRequest.duplicateReason}</p>}
          <Link to={`/deliveries/${record._id}`}>View collection →</Link>
      <details><summary>Collection event history</summary>
        {detail && (record.timeline?.length ? <ol>{record.timeline.map((event, i) => <li key={event._id || i}>{historyLabel(event.status)} · {timestamp(event.timestamp)}{event.actor?.name && ' · ' + event.actor.name}{event.notes && <p>{event.notes}</p>}</li>)}</ol> : <p>No history recorded.</p>)}
        {!detail && <p>History unavailable until detail loads.</p>}
      </details>
    </section>
  </Drawer>;
}
