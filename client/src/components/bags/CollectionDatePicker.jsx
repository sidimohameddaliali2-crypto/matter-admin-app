import React from 'react';
import {DayPicker} from 'react-day-picker';
import {isCollectionDay} from '../../utils/collectionOperations';
import './CollectionCalendar.css';

function dateKey(date) {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
}

export default function CollectionDatePicker({today, earliest=today, excluded, value, onChange, usualOnly=false}) {
  const first = new Date(earliest+'T12:00:00');
  const selected = value ? new Date(value+'T12:00:00') : undefined;
  const initialMonth = selected || (excluded && excluded>earliest ? new Date(excluded+'T12:00:00') : first);
  function disabled(date) {
    const key = dateKey(date);
    return key<earliest || key===excluded || (usualOnly && !isCollectionDay(key));
  }
  return <div className="pickup-calendar">
    <DayPicker mode="single" required aria-label="Pickup date in Dubai" weekStartsOn={1}
      today={new Date(today+'T12:00:00')} startMonth={first} defaultMonth={initialMonth}
      selected={selected} onSelect={date=>onChange(dateKey(date))} disabled={disabled}
      modifiers={{usual: date => isCollectionDay(dateKey(date))}} modifiersClassNames={{usual:'usual-day'}}/>
    <output aria-live="polite">{selected ? selected.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'})+' · Dubai'+(isCollectionDay(value) ? '' : ' · extra pickup day') : 'Choose a collection date'}</output>
  </div>;
}
