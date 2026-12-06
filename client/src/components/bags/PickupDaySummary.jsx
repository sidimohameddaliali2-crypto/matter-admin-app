import React from 'react';

const dayName = key => new Date(key + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');

// Shows only what someone has to act on for the selected day. Zeros are hidden.
// The numbers come from the same day counts as the day strip, so the two always agree.
export default function PickupDaySummary({ date, today, day, next, onView, onAssign, onSelectDay }) {
  const past = today && date < today;
  if (!day) return <section className="pickup-summary line" aria-label="Pickup progress" aria-busy="true"><span>Loading pickups for {dayName(date)}…</span></section>;
  const open = day.inProgress + day.needDriver;
  if (!day.booked) return <section className="pickup-summary line" aria-label="Pickup progress">
    <span>No pickups on {dayName(date)}.</span>
    {next && <button type="button" className="link" onClick={() => onSelectDay(next.date)}>Next: {dayName(next.date)} · {plural(next.booked, 'pickup')}</button>}
  </section>;
  if (!open) return <section className="pickup-summary line" aria-label="Pickup progress">
    <b>All {day.booked} done.</b>
    <span>{day.completed} collected</span>
    {!!day.handled && <span>· {day.handled} rebooked or closed</span>}
    {!!day.followUp && <button type="button" className="link follow" onClick={() => onView('follow_up')}>· {day.followUp} need{day.followUp === 1 ? 's' : ''} follow-up</button>}
  </section>;
  return <section className="pickup-summary tiles" aria-label="Pickup progress">
    <article><strong>Collected</strong><b>{day.completed} of {day.booked}</b>
      <progress aria-label="Pickups collected" value={day.completed} max={Math.max(day.booked, 1)}/></article>
    {!!day.needDriver && <article className="urgent"><strong>{past ? 'Missed, no driver' : 'Need a driver'}</strong><b>{plural(day.needDriver, 'pickup')}</b>
      {past ? <button type="button" className="link" onClick={() => onView('to_assign')}>Show them</button> : onAssign ? <button type="button" className="link" onClick={onAssign}>Assign now</button> : <span>Dispatch will assign a driver</span>}</article>}
    {!!day.inProgress && <article className={past ? 'warn' : ''}><strong>{past ? 'Not collected' : 'With a driver'}</strong><b>{plural(day.inProgress, 'pickup')}</b>
      <button type="button" className="link" onClick={() => onView('in_progress')}>Show them</button></article>}
    {!!day.followUp && <article className="warn"><strong>Need follow-up</strong><b>{plural(day.followUp, 'pickup')}</b>
      <button type="button" className="link" onClick={() => onView('follow_up')}>Show them</button></article>}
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
