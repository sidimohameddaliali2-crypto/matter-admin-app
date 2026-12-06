import React, {useEffect, useRef} from 'react';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {addDaysToKey, isCollectionDay, pickupDayText, pickupDayTone} from '../../utils/collectionOperations';

const label = (key, options) => new Date(key+'T12:00:00Z').toLocaleDateString('en-GB', {timeZone:'UTC', ...options});

export default function CollectionDayStrip({start, length=14, days, selected, today, error, loaded, onSelect, onShift, onRetry, tools}) {
  const keys = Array.from({length}, (_, index) => addDaysToKey(start, index));
  const list = useRef(null);
  useEffect(() => {
    const tile = list.current?.querySelector('[aria-pressed="true"]');
    if (tile && list.current.scrollWidth > list.current.clientWidth) list.current.scrollLeft = tile.offsetLeft - list.current.offsetLeft - 72;
  }, [selected, start]);
  return <section className="day-strip" aria-label="Pickup days">
    <header>
      <button type="button" aria-label="Previous week" onClick={() => onShift(-7)}><ChevronLeft/></button>
      <strong className="range">{label(keys[0], {day:'numeric', month:'short'})} – {label(keys[keys.length-1], {day:'numeric', month:'short'})}</strong>
      <button type="button" aria-label="Next week" onClick={() => onShift(7)}><ChevronRight/></button>
      {tools}
    </header>
    {error && <p className="collection-error strip-error" role="alert">Pickup days could not load. <button type="button" className="link" onClick={onRetry}>Retry</button></p>}
    <ol ref={list}>{keys.map(key => {
      const day = days[key];
      const usual = isCollectionDay(key);
      const ready = loaded && day;
      const {line} = ready ? pickupDayText(day, today) : {line: ''};
      const tone = ready ? pickupDayTone(day, today) : 'empty';
      const name = key === today ? 'Today' : label(key, {weekday:'short'});
      const extra = !usual && day?.booked > 0;
      const classes = ['day', key === today ? 'today' : ''].filter(Boolean).join(' ');
      return <li key={key}><button type="button" className={classes} aria-pressed={key === selected}
        aria-label={[label(key, {weekday:'long', day:'numeric', month:'long'}), key === today ? 'today' : '', usual ? 'usual pickup day' : extra ? 'extra pickup day' : '', ready ? line : error ? 'count unavailable' : 'loading'].filter(Boolean).join(', ')}
        onClick={() => onSelect(key)}>
        <span className="weekday">{name}{usual ? <i className="usual-dot" aria-hidden="true"/> : extra ? <em className="extra-tag" aria-hidden="true">Extra</em> : null}</span>
        <b>{label(key, {day:'numeric'})}</b>
        {ready ? <span className={'count '+tone}>{line}</span> : error ? <span className="count empty">—</span> : <span className="count skeleton" aria-hidden="true"/>}
      </button></li>;
    })}</ol>
  </section>;
}
