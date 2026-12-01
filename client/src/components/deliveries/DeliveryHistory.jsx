import React from 'react';
import { parseDeliveryInstant } from './popupDeliveryWindow';
import { deliveryClock, deliveryDay, deliveryFullClock, deliveryShortDay } from './deliveryEvidenceFormatting';

const labels = {
  assigned: 'Assigned',
  driver_assigned: 'Assigned',
  driver_reassigned: 'Driver reassigned',
  driver_unassigned: 'Driver unassigned',
  on_route: 'On route',
  picked_up: 'Picked up',
  delivered: 'Marked delivered',
  completed: 'Marked completed',
  collected: 'Marked collected',
  failed: 'Marked failed',
  cancelled: 'Cancelled',
  pending: 'Pending',
  delivery_edited: 'Delivery edited',
  delivery_change_applied: 'Delivery change applied',
};
const fieldLabels = {
  address: 'Address', zone: 'Saved area', scheduledTime: 'Deadline', status: 'Status',
  customerName: 'Customer name', customerPhone: 'Customer phone', customerEmail: 'Customer email',
  customerId: 'Customer ID', company: 'Company', otherCompany: 'Company name', type: 'Job type',
  taskType: 'Task type', notes: 'Notes', changeType: 'Change type', addressId: 'Saved address',
  addressDetails: 'Address details', gpsLocation: 'Address pin',
};

function driverName(driver) {
  if (typeof driver === 'string') return driver;
  return driver?.name || (driver?.id ? 'driver ' + driver.id : null);
}

function labelFor(event) {
  const formerDriver = driverName(event.oldValues?.driver);
  const newDriver = driverName(event.newValues?.driver);
  const defaultLabel = labels[event.kind] || event.kind?.replaceAll('_', ' ') || 'Delivery event';
  if (event.kind === 'assigned' || event.kind === 'driver_assigned') {
    if (newDriver) return 'Assigned to ' + newDriver;
    if (/^Assigned to .+$/i.test(event.notes?.trim())) return event.notes.trim();
  }
  if (event.kind === 'driver_reassigned' && newDriver) {
    return formerDriver ? `Reassigned from ${formerDriver} to ${newDriver}` : `Reassigned to ${newDriver}`;
  }
  if (event.kind === 'driver_unassigned' && formerDriver) return 'Unassigned ' + formerDriver;
  return defaultLabel;
}

function differences(event) {
  const oldValues = event.oldValues || {};
  const newValues = event.newValues || {};
  return Object.entries(fieldLabels).flatMap(([key, label]) => {
    const hasOld = Object.hasOwn(oldValues, key);
    const hasNew = Object.hasOwn(newValues, key);
    if (!hasOld && !hasNew) return event.changedFields?.includes(key) ? [label + ' updated'] : [];
    const describe = value => {
      if (value == null || value === '') return 'Not recorded';
      if (key === 'scheduledTime') {
        const ms = parseDeliveryInstant(value);
        if (ms !== null) return deliveryFullClock(ms);
      }
      if (key === 'status') return labels[value] || value;
      return typeof value === 'object' ? null : String(value);
    };
    const before = describe(oldValues[key]);
    const after = describe(newValues[key]);
    if (before === null || after === null) return [label + ' updated'];
    if (hasOld && hasNew) return before !== after ? [`${label}: ${before} → ${after}`] : [];
    if (hasNew) return [`${label}: ${after}`];
    return [`${label} updated`];
  });
}

function displayedNote(event, label) {
  const note = event.notes?.trim();
  const compare = value => value?.toLowerCase().replace(/\.$/, '');
  const status = event.newValues?.status || event.kind;
  if (compare(note) === compare(label) || compare(note) === compare(`Status updated to ${status}`)
      || compare(note) === compare(`Status updated to ${status?.replaceAll('_', ' ')}`)) return null;
  return note;
}

function historyDays(events, serviceTime) {
  const days = new Map();
  const serviceYear = serviceTime === null ? null : deliveryDay(serviceTime).split(' ').at(-1);
  for (const event of events) {
    const occurred = parseDeliveryInstant(event.occurredAt);
    const recorded = parseDeliveryInstant(event.recordedAt);
    const time = occurred ?? recorded;
    const key = time === null ? 'Date unknown' : deliveryDay(time);
    if (!days.has(key)) {
      const sameYear = time !== null && serviceYear === key.split(' ').at(-1);
      days.set(key, { key, label: sameYear ? deliveryShortDay(time) : key, entries: [] });
    }
    days.get(key).entries.push({ event, time, recorded, occurred });
  }
  return [...days.values()];
}

function HistoryEntry({ entry }) {
  const { event, time, recorded, occurred } = entry;
  const label = labelFor(event);
  const note = displayedNote(event, label);
  const exact = time === null ? undefined : `${occurred === null ? 'Recorded' : 'Occurred'} ${deliveryFullClock(time)}`;
  return <li className="delivery-history-event">
    <time dateTime={time === null ? undefined : new Date(time).toISOString()} title={exact}>
      {time === null ? 'Time unknown' : deliveryClock(time)}
    </time>
    <div><strong>{label}</strong>
      {event.actor?.name && <p className="delivery-history-context">By {event.actor.name}</p>}
      {occurred !== null && recorded !== null && recorded !== occurred &&
        <p className="delivery-history-context">Recorded {deliveryFullClock(recorded)}</p>}
      {differences(event).map(detail => <p key={detail} className="delivery-history-context">{detail}</p>)}
      {note && <p className="delivery-history-context">{note}</p>}
    </div>
  </li>;
}

export default function DeliveryHistory({ history, serviceTime }) {
  const { status, events, coverage, pageInfo, reload, loadMore } = history;
  const incomplete = Object.values(coverage || {}).includes('error');
  const missingTimeline = coverage?.timeline === 'unavailable';
  const groups = historyDays(events, serviceTime);
  return <div className="delivery-history-body">
    {status === 'loading' && <p role="status">Loading history…</p>}
    {(status === 'error' || status === 'unavailable') && <p role="status">
      {status === 'unavailable' ? 'History unavailable for this delivery.' : 'History could not be retrieved.'}{' '}
      <button type="button" className="delivery-text-button" onClick={reload}>Retry</button>
    </p>}
    {status === 'worker-unavailable' && <p role="status">History is waiting for this tab’s service worker to update. <button type="button" className="delivery-text-button" onClick={reload}>Retry</button></p>}
    {missingTimeline && <p role="status">No saved delivery timeline is available.</p>}
    {incomplete && <p role="status">Some history could not be retrieved. <button type="button" className="delivery-text-button" onClick={reload}>Retry</button></p>}
    {status === 'ready' && !incomplete && !missingTimeline && events.length === 0 && <p>No history recorded.</p>}
    {groups.map(({ key, label, entries }) => <div key={key} className="delivery-history-day">
      <p className="delivery-history-date">{label}</p>
      <ol className="delivery-history-list">
        {entries.map(entry => <HistoryEntry key={entry.event.id} entry={entry} />)}
      </ol>
    </div>)}
    {status === 'page-error' && <p role="status">More history could not be retrieved. <button type="button" className="delivery-text-button" onClick={reload}>Reload history</button></p>}
    {pageInfo?.nextCursor && status !== 'page-error' && <button type="button" className="delivery-text-button" onClick={loadMore} disabled={status === 'loading-more'}>
      {status === 'loading-more' ? 'Loading more history…' : 'Load more history'}
    </button>}
  </div>;
}
