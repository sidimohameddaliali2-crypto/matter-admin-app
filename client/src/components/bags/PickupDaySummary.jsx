import React from 'react';
import { isCollectionDay } from '../../utils/collectionOperations';

const dayName = key => new Date(key + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const longDay = key => new Date(key + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const weekday = key => new Date(key + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long' });
const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');

export default function PickupDaySummary({ date, today, day, onView, onAssign }) {
  if (!day?.booked) return null;
  const past = today && date < today;
  const open = day.inProgress + day.needDriver;
  if (!past && day.needDriver) return <section className="day-action attention" aria-label="Needs action">
    <p><b>{plural(day.needDriver, 'pickup')} on {dayName(date)} {day.needDriver === 1 ? 'needs' : 'need'} a driver.</b> The driver's app shows a pickup on its day, and from 4 PM the day before.</p>
    {onAssign && <button type="button" className="strong" onClick={onAssign}>Assign drivers</button>}
  </section>;
  if (past && open) return <section className="day-action late" aria-label="Needs action">
    <p><b>{plural(open, 'pickup')} on {dayName(date)} {open === 1 ? 'was' : 'were'} not collected.</b> Reschedule {open === 1 ? 'it' : 'them'} or record what happened.</p>
    <button type="button" onClick={() => onView('not_collected')}>Show {open === 1 ? 'it' : 'them'}</button>
  </section>;
  if (day.followUp) return <section className="day-action late" aria-label="Needs action">
    <p><b>{plural(day.followUp, 'pickup')} {day.followUp === 1 ? 'needs' : 'need'} follow-up.</b> Bags were left or labels did not match.</p>
    <button type="button" onClick={() => onView('follow_up')}>Show {day.followUp === 1 ? 'it' : 'them'}</button>
  </section>;
  return null;
}

export function EmptyDay({ date, today, next, cancelled = 0, onAdd, onSelectDay, onCancelled }) {
  const past = date < today;
  const reason = past ? 'Nothing was booked for this day.'
    : isCollectionDay(date) ? weekday(date) + ' is a usual pickup day. Nothing is booked yet.'
      : weekday(date) + ' is not a usual pickup day. Add one if a customer needs an extra pickup, with a reason.';
  return <section className="empty-day" aria-label="No pickups">
    <h2>No pickups on {longDay(date)}</h2>
    <p>{reason}</p>
    <div className="empty-actions">
      {!past && <button type="button" className="add" onClick={onAdd}>+ Add pickup for {date === today ? 'today' : dayName(date)}</button>}
      {next && <button type="button" className="outlined" onClick={() => onSelectDay(next.date)}>Next pickups: {dayName(next.date)} · {next.booked}</button>}
      {cancelled > 0 && onCancelled && <button type="button" className="outlined" onClick={onCancelled}>{cancelled === 1 ? 'View 1 cancelled pickup' : 'View ' + cancelled + ' cancelled pickups'}</button>}
    </div>
  </section>;
}

export function PeriodSummary({ counts, onView, scope = 'in this view' }) {
  const parts = [['completed', 'collected'], ['to_assign', 'need a driver'], ['in_progress', 'with a driver'], ['follow_up', 'need follow-up']]
    .filter(([key]) => counts[key] > 0);
  return <section className="pickup-summary line" aria-label="Pickup progress">
    <b>{counts.all != null ? plural(counts.all, 'pickup') : '—'} {scope}</b>
    {parts.map(([key, label]) => <button key={key} type="button" className={'link' + (key === 'to_assign' ? ' urgent' : key === 'follow_up' ? ' follow' : '')} onClick={() => onView(key)}>· {counts[key]} {label}</button>)}
  </section>;
}
