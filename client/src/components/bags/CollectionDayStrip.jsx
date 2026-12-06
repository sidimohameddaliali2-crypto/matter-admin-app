import React from 'react';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {addDaysToKey, isCollectionDay, pickupDayText, pickupDayTone} from '../../utils/collectionOperations';

const label = (key, options) => new Date(key+'T12:00:00Z').toLocaleDateString('en-GB', {timeZone:'UTC', ...options});

export default function CollectionDayStrip({start, length=12, days, selected, today, error, onSelect, onShift}) {
  const keys = Array.from({length}, (_, index) => addDaysToKey(start, index));
  return <section className="day-strip" aria-label="Pickup days">
    <header>
      <button type="button" aria-label="Earlier days" onClick={() => onShift(-7)}><ChevronLeft/></button>
      <strong>{label(keys[0], {day:'numeric', month:'short'})} – {label(keys[keys.length-1], {day:'numeric', month:'short'})}</strong>
      <button type="button" aria-label="Later days" onClick={() => onShift(7)}><ChevronRight/></button>
      <span className="spacer"/>
      <span className="legend"><i className="usual-swatch"/>Usual day (Tue, Fri, Sat)<i className="tone done"/>Done<i className="tone assigned"/>Assigned<i className="tone attention"/>Needs a driver or follow-up</span>
    </header>
    {error && <p className="collection-error" role="alert">{error}</p>}
    <ol>{keys.map(key => {
      const day = days[key];
      const tone = pickupDayTone(day, today);
      const {line, detail} = day ? pickupDayText(day, today) : {line: '…', detail: ''};
      const name = label(key, {weekday:'short'});
      const classes = ['day', isCollectionDay(key) ? 'usual' : '', key === today ? 'today' : '', key === selected ? 'selected' : ''].filter(Boolean).join(' ');
      return <li key={key}><button type="button" className={classes} aria-pressed={key === selected}
        aria-label={[label(key, {weekday:'long', day:'numeric', month:'long'}), key === today ? 'today' : '', line, detail].filter(Boolean).join(', ')}
        onClick={() => onSelect(key)}>
        <span className="weekday">{key === today ? 'Today' : name}</span><b>{label(key, {day:'numeric'})}</b>
        <span className={'count '+tone}>{line}</span><small>{detail}</small>
      </button></li>;
    })}</ol>
  </section>;
}
