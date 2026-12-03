import React from 'react';
import { parseDeliveryInstant } from '../../utils/deliveryWindow';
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

function HistoryEntry({ entry, variant, latest }) {
  const { event, time, recorded, occurred } = entry;
  const label = labelFor(event);
  const note = displayedNote(event, label);
  const exact = time === null ? undefined : `${occurred === null ? 'Recorded' : 'Occurred'} ${deliveryFullClock(time)}`;
  const clock = (className) => <time className={className} dateTime={time === null ? undefined : new Date(time).toISOString()} title={exact}>
    {time === null ? 'Time unknown' : deliveryClock(time)}
  </time>;
  const detailClass = variant === 'compact' ? 'delivery-history-context' : 'text-sm text-gray-500 mt-0.5 whitespace-pre-wrap';
  const context = <>
    {event.actor?.name && <p className={detailClass}>By {event.actor.name}</p>}
    {occurred !== null && recorded !== null && recorded !== occurred &&
      <p className={detailClass}>Recorded {deliveryFullClock(recorded)}</p>}
    {differences(event).map(detail => <p key={detail} className={detailClass}>{detail}</p>)}
    {note && <p className={detailClass}>{note}</p>}
  </>;
  if (variant === 'compact') return <li className="delivery-history-event">{clock()}
    <div><strong>{label}</strong>{context}</div>
  </li>;

  const final = latest && ['delivered', 'completed', 'collected', 'failed'].includes(event.kind);
  if (variant === 'mobile') return <li className="relative">
    <div aria-hidden="true" className={`absolute -left-6 top-0 w-6 h-6 rounded-full flex items-center justify-center z-10 ${final ? 'bg-white border-2 border-blue-600' : 'bg-white border-2 border-gray-200'}`}>
      <div className={`w-2 h-2 rounded-full ${final ? 'bg-blue-600' : 'bg-gray-300'}`} />
    </div>
    <p className={`text-sm text-gray-900 ${final ? 'font-semibold' : 'font-medium'}`}>{label}</p>
    {context}
    {clock('block text-xs text-gray-400 mt-0.5')}
  </li>;

  return <li className="flex gap-4">
    <div aria-hidden="true" className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 ${final
      ? 'bg-blue-600 text-white ring-4 ring-blue-100' : 'bg-white border-2 border-blue-600'}`}>
      {final ? <span className="material-symbols-outlined text-[14px]">check</span>
        : <div className="w-2 h-2 rounded-full bg-blue-600" />}
    </div>
    <div className="pt-0.5">
      <p className={`text-sm text-gray-900 ${final ? 'font-bold' : 'font-medium'}`}>{label}</p>
      {clock(`block font-mono text-[11px] mt-0.5 ${final ? 'text-blue-600 font-medium' : 'text-gray-400'}`)}
      {context}
    </div>
  </li>;
}

const listClasses = {
  compact: 'delivery-history-list',
  mobile: "relative pl-6 flex flex-col gap-5 before:content-[''] before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-[2px] before:bg-gray-100",
  desktop: "relative space-y-6 before:content-[''] before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-0.5 before:bg-gray-200",
};

export default function DeliveryHistory({ history, serviceTime = null, variant = 'desktop' }) {
  const { status, events, coverage, pageInfo, reload, loadMore } = history;
  const compact = variant === 'compact';
  const incomplete = Object.values(coverage || {}).includes('error');
  const missingTimeline = coverage?.timeline === 'unavailable';
  const className = compact ? 'delivery-history-body' : 'space-y-4 text-sm text-gray-700';
  const linkClass = compact ? 'delivery-text-button' : 'text-blue-600 font-medium underline';
  const groups = historyDays(events, compact ? serviceTime : null);
  const empty = status === 'ready' && !incomplete && !missingTimeline && events.length === 0;

  return <div className={className}>
    {status === 'loading' && <p role="status">Loading history…</p>}
    {status === 'error' && <p role="status">History could not be retrieved. <button type="button" className={linkClass} onClick={reload}>Retry</button></p>}
    {status === 'unavailable' && <p role="status">History unavailable for this delivery. <button type="button" className={linkClass} onClick={reload}>Retry</button></p>}
    {status === 'worker-unavailable' && <p role="status">History is waiting for this tab’s service worker to update. <button type="button" className={linkClass} onClick={reload}>Retry</button></p>}
    {missingTimeline && <p role="status">No saved delivery timeline is available.</p>}
    {incomplete && <p role="status">Some history could not be retrieved. <button type="button" className={linkClass} onClick={reload}>Retry</button></p>}
    {empty && (compact ? <p>No history recorded.</p> : <div className={`text-center text-gray-400 ${variant === 'mobile' ? 'py-6' : 'py-8'}`}>
      <span className="material-symbols-outlined text-[32px] mb-1 block" aria-hidden="true">timeline</span>
      <p>No history recorded.</p>
    </div>)}
    {!compact && pageInfo?.total > 0 && <p className="text-xs text-gray-500">{pageInfo.total} {pageInfo.total === 1 ? 'event' : 'events'}</p>}
    {groups.map(({ key, label, entries }) => <div key={key} className={compact ? 'delivery-history-day' : undefined}>
      <p className={compact ? 'delivery-history-date' : 'mb-2 text-xs font-semibold text-gray-500'}>{label}</p>
      <ol className={listClasses[variant]}>
        {entries.map(entry => <HistoryEntry key={entry.event.id} entry={entry} variant={variant} latest={entry.event.id === events[0]?.id} />)}
      </ol>
    </div>)}
    {status === 'page-error' && <p role="status">More history could not be retrieved. <button type="button" className={linkClass} onClick={reload}>Reload history</button></p>}
    {pageInfo?.nextCursor && status !== 'page-error' && <button type="button" className={linkClass} onClick={loadMore} disabled={status === 'loading-more'}>
      {status === 'loading-more' ? 'Loading more history…' : 'Load more history'}
    </button>}
  </div>;
}
