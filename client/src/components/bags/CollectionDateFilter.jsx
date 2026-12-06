import React, {useCallback, useEffect, useRef, useState} from 'react';
import {DayButton, DayPicker} from 'react-day-picker';
import {CalendarDays, ChevronDown, Check, ArrowLeft} from 'lucide-react';
import {dubaiDateKey, isCollectionDay, pickupDayText, pickupDayTone} from '../../utils/collectionOperations';
import useCollectionCalendar from '../../hooks/useCollectionCalendar';

const calendarDate = key => new Date(key+'T12:00:00');
const dayKey = date => [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
const shortDate = day => calendarDate(day).toLocaleDateString('en-GB',{day:'numeric',month:'short'});
export function dateRanges(today) {
  const offset = days => {
    const date = calendarDate(today);
    date.setDate(date.getDate()+days);
    return dayKey(date);
  };
  const monday = (calendarDate(today).getDay()+6)%7;
  return [
    ['Today',today,today], ['Tomorrow',offset(1),offset(1)],
    ['This week',offset(-monday),offset(6-monday)], ['Last 7 days',offset(-6),today],
    ['Next 7 days',today,offset(6)], ['Upcoming',offset(1),''],
    ['Past dates','',offset(-1)], ['All dates','','']
  ];
}
const custom = 'Custom date range';
export function includesDate(day, period, date, endDate, today) {
  if (period==='Service day') return day===date;
  if (period===custom) return day>=date && day<=endDate;
  const [,start,end]=dateRanges(today).find(([name])=>name===period);
  return (!start || day>=start) && (!end || day<=end);
}

function monthBounds(month) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const last = new Date(month.getFullYear(), month.getMonth()+1, 0);
  return [dayKey(first), dayKey(last)];
}

function CountedDay({day, modifiers, counts, today, ...props}) {
  const key = dayKey(day.date);
  const summary = counts[key];
  const booked = !modifiers.outside && summary?.booked;
  const text = booked ? pickupDayText(summary, today) : null;
  return <DayButton {...props} day={day} modifiers={modifiers} aria-label={[props['aria-label'], text?.line, text?.detail].filter(Boolean).join(', ')}>
    {props.children}{booked ? <span className={'day-count '+pickupDayTone(summary, today)}>{summary.booked}</span> : null}
  </DayButton>;
}

export default function DateFilter({date,endDate,period,onSelect,today=dubaiDateKey(),refreshKey=0}) {
  const ranges = dateRanges(today);
  const anchor = date || today;
  const container=useRef(null);
  const trigger=useRef(null);
  const [panel,setPanel]=useState('');
  const [month,setMonth]=useState(()=>calendarDate(anchor));
  const [draft,setDraft]=useState({});
  const [monthStart, monthEnd] = monthBounds(month);
  const calendar = useCollectionCalendar(monthStart, monthEnd, refreshKey, panel==='presets');
  const dayButton = useCallback(props => <CountedDay {...props} counts={calendar.days} today={today}/>, [calendar.days, today]);
  const preset=ranges.find(([name])=>name===period);
  const formatDay=day=>calendarDate(day).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  const caption=period===custom ? formatDay(date)+(date===endDate?'':' – '+formatDay(endDate)) :
    preset ? period + (preset[1] && preset[2] ? ' · '+shortDate(preset[1])+(preset[1]!==preset[2]?' – '+shortDate(preset[2]):'') : '') : formatDay(anchor);

  useEffect(()=>{
    if(!panel) return;
    function outside(event) {if(!container.current.contains(event.target)) setPanel('');}
    function escape(event) {if(event.key==='Escape'){setPanel('');trigger.current.focus();}}
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',escape);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('focusin',outside);
      document.removeEventListener('keydown',escape);
    };
  },[panel]);
  function apply(name,start,end) {
    onSelect(name,start,end);
    setPanel('');
    trigger.current.focus();
  }
  function openCalendar() {
    setDraft(period===custom ? {from:calendarDate(date),to:calendarDate(endDate)} : {});
    setMonth(calendarDate(anchor));
    setPanel('calendar');
  }
  function pick(day) {
    if (!draft.from || draft.to) setDraft({from:day});
    else setDraft(day<draft.from ? {from:day,to:draft.from} : {from:draft.from,to:day});
  }
  return <div className="date-filter" ref={container}>
    <button className="date" ref={trigger} aria-haspopup="dialog" aria-expanded={!!panel}
      aria-label={'Choose date range, '+caption} onClick={()=>{ if(!panel) setMonth(calendarDate(anchor)); setPanel(panel?'':'presets'); }}><CalendarDays/>{caption}<ChevronDown/></button>
    {panel&&<div className="date-dropdown" role="dialog" aria-label="Collection dates">
      {panel==='presets'?<div className="date-pick"><div className="day-calendar">
        <DayPicker mode="single" weekStartsOn={1} today={calendarDate(today)} month={month} onMonthChange={setMonth}
          selected={period==='Service day' ? calendarDate(date) : undefined} onSelect={(_,day)=>apply('Service day',dayKey(day),dayKey(day))}
          modifiers={{usual: day => isCollectionDay(dayKey(day))}} modifiersClassNames={{usual:'usual-day'}} components={{DayButton: dayButton}}/>
        <p className="day-calendar-note">{calendar.error || 'Numbers show pickups booked that day. Tue, Fri and Sat are shaded as usual days.'}</p>
      </div><div className="date-presets">
        {ranges.map(([name,start,end])=><button key={name} aria-pressed={period===name} onClick={()=>apply(name,start,end)}>{name}{name===period&&<Check/>}</button>)}
        <button className="custom-option" onClick={openCalendar}>Select custom date range <CalendarDays/></button>
      </div></div>:<>
        <header><button aria-label="Back to time frames" onClick={()=>setPanel('presets')}><ArrowLeft/></button><h2>Custom date range</h2></header>
        <DayPicker mode="range" weekStartsOn={1} today={calendarDate(today)} month={month} onMonthChange={setMonth}
          selected={draft.from?draft:undefined} onSelect={(_,day)=>pick(day)} autoFocus/>
        <div className="range-actions"><span role="status">{!draft.from?'Choose a start date':!draft.to?'Choose an end date':shortDate(dayKey(draft.from))+' – '+shortDate(dayKey(draft.to))}</span>
          <button disabled={!draft.to} onClick={()=>apply(custom,dayKey(draft.from),dayKey(draft.to))}>Apply range</button></div>
      </>}
    </div>}
  </div>;
}
