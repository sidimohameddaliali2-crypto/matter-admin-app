import React, { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getDeliveryLatLng, haversineKm } from '../../utils/deliveryCoords';
import { deliveryPhotoUrls, deliveryWindow, timingDuration } from '../../utils/deliveryWindow';
import { TrackerEvidence, useDeliveryEvidence } from './TrackerVisitCard';
import './DeliveryDetailModal.css';

const dateOptions = { timeZone: 'Asia/Dubai' };
const date = new Intl.DateTimeFormat('en-GB', { ...dateOptions, day: 'numeric', month: 'short', year: 'numeric' });
const clock = new Intl.DateTimeFormat('en-GB', { ...dateOptions, hour: '2-digit', minute: '2-digit' });
const exactClock = new Intl.DateTimeFormat('en-GB', { ...dateOptions, hour: '2-digit', minute: '2-digit', second: '2-digit' });
const preciseClock = new Intl.DateTimeFormat('en-GB', { ...dateOptions, hour: '2-digit', minute: '2-digit',
  second: '2-digit', fractionalSecondDigits: 3 });
const fullTime = ms => date.format(ms) + ' · ' + (ms % 1000 ? preciseClock : exactClock).format(ms);
const clockTime = ms => (ms % 60000 ? exactClock : clock).format(ms);
const labels = { delivered: 'Marked delivered', on_route: 'On route', picked_up: 'Picked up', assigned: 'Assigned' };
const statusLabel = value => labels[value] || (value ? value[0].toUpperCase() + value.slice(1).replace(/_/g, ' ') : 'Unknown');

function Dialog({ children, onClose, name, className }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} className={'delivery-dialog ' + className} aria-label={name}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}
    onKeyDown={event => {
      if (event.key !== 'Tab' || event.target.closest('dialog') !== ref.current) return;
      const controls = Array.from(ref.current.querySelectorAll('button:not(:disabled), a[href]'))
        .filter(control => control.closest('dialog') === ref.current);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }}
    onClick={event => {
      if (event.target !== ref.current) return;
      const bounds = ref.current.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
    }}>
    {children}
  </dialog>;
}

function Photo({ url, index }) {
  const [failed, setFailed] = useState(false);
  return failed ? <span role="status">Photo {index + 1} could not be loaded.</span>
    : <img src={url} alt={'Delivery proof ' + (index + 1)} onError={() => setFailed(true)} />;
}

function Photos({ proof }) {
  const urls = deliveryPhotoUrls(proof);
  const [selected, setSelected] = useState(null);
  const enlarged = urls.includes(selected);
  return <section className="delivery-photos">
    <div className="delivery-section-heading"><h3>{urls.length > 1 ? 'Photos' : 'Photo'}</h3>
      {urls.length === 1 && <button onClick={() => setSelected(urls[0])}>Enlarge</button>}
    </div>
    {urls.length ? <div className={'delivery-gallery' + (urls.length > 1 ? ' multiple' : '')}>
      {urls.map((url, index) => <button key={url} onClick={() => setSelected(url)}
        aria-label={'Enlarge delivery photo ' + (index + 1)}><Photo url={url} index={index} /></button>)}
    </div> : <p className="delivery-muted">No delivery photo recorded.</p>}
    {proof?.notes && <p className="delivery-note"><strong>Proof notes</strong> {proof.notes}</p>}
    {enlarged && <Dialog name="Enlarged delivery photo" className="delivery-lightbox" onClose={() => setSelected(null)}>
      <header><h3>Photo {urls.indexOf(selected) + 1} of {urls.length}</h3>
        <button onClick={() => setSelected(null)}>Close photo</button></header>
      <Photo key={selected} url={selected} index={urls.indexOf(selected)} />
      <a href={selected} target="_blank" rel="noreferrer">Open original photo</a>
    </Dialog>}
  </section>;
}

const emirates = /^(Abu Dhabi|Dubai|Sharjah|Ajman|Fujairah|Ras Al Khaimah|Umm Al Quwain)$/i;

function Address({ delivery }) {
  // Only call out an emirate explicitly written as a whole address component.
  const writtenEmirates = [...new Set((delivery.address || '').split(/[,\n]/)
    .map(part => part.trim().toLowerCase()).filter(part => emirates.test(part)))];
  const savedArea = delivery.zone?.trim().toLowerCase();
  const writtenCity = writtenEmirates.length === 1 && emirates.test(savedArea) && savedArea !== writtenEmirates[0]
    ? writtenEmirates[0].replace(/\b\w/g, char => char.toUpperCase()) : null;
  const pin = getDeliveryLatLng({ gpsLocation: delivery.gpsLocation });
  const phone = getDeliveryLatLng({ gpsLocation: delivery.proof?.location });
  const distance = pin && phone ? Math.round(1000 * haversineKm(pin.lat, pin.lng, phone.lat, phone.lng)) : null;
  const driver = delivery.driver;
  const name = [driver?.profile?.firstName || driver?.firstName, driver?.profile?.lastName || driver?.lastName]
    .filter(Boolean).join(' ') || driver?.name || driver?.email || (typeof driver === 'string' ? driver : null);
  return <section><h3>Address &amp; driver</h3>
    <dl className="delivery-fields">
      <dt>Driver</dt><dd>{name || 'Unassigned'}</dd>
      <dt>Address</dt><dd>{delivery.address || 'Not recorded'}</dd>
      <dt>Saved area</dt><dd>{delivery.zone || 'Not recorded'}
        {writtenCity && <small className="delivery-address-conflict">Address says {writtenCity}</small>}
        {delivery.addressDetails?.city && delivery.addressDetails.city !== delivery.zone && delivery.addressDetails.city !== writtenCity &&
          <small className="delivery-address-city">Address city: {delivery.addressDetails.city}</small>}</dd>
      <dt>Phone GPS</dt><dd>{phone ? <>{distance !== null ? distance + ' m from the address pin' : 'Address pin unavailable'}
        {' '}<a href={`https://www.google.com/maps?q=${phone.lat},${phone.lng}`} target="_blank" rel="noreferrer">View location</a></> : 'Not recorded'}</dd>
      {delivery.notes && <><dt>Notes</dt><dd className="delivery-note">{delivery.notes}</dd></>}
    </dl>
  </section>;
}

function Timing({ delivery }) {
  const { start, end, completed, alternate, status, difference } = deliveryWindow(delivery);
  const overnight = end !== null && date.format(start) !== date.format(end);
  const differentDay = completed !== null && (end === null || date.format(completed) !== date.format(end));
  return <section className="delivery-timing" aria-label="Delivery timing">
    <div><h3>Delivery window</h3><strong>{end === null ? 'Unavailable' : clockTime(start) + '–' + clockTime(end)}</strong>
      {overnight && <small>{date.format(start)} to {date.format(end)}</small>}</div>
    <div><h3>{delivery.type === 'Collection' ? 'Marked collected' : delivery.type === 'Task' ? 'Marked completed' : 'Marked delivered'}</h3>
      <strong title={completed === null ? undefined : fullTime(completed)}>{completed === null ? 'Not recorded' : (difference > 0 && difference < 60000 ? exactClock : clock).format(completed)}</strong>
      {differentDay && <small>{date.format(completed)}</small>}</div>
    <div><h3>{{ early: 'Early by', late: 'Late by' }[status] || 'Timing'}</h3>
      <strong className={'delivery-' + status}>{difference ? timingDuration(difference) : status === 'on-time' ? 'On time' : 'Unknown'}</strong>
      {status === 'unknown' && <small>{[end === null && 'Deadline missing', completed === null && 'Completion missing'].filter(Boolean).join(' · ')}</small>}</div>
    {alternate !== null && <p className="delivery-conflict">Completion used: {fullTime(completed)}. Separate delivered time: {fullTime(alternate)}.</p>}
  </section>;
}

function DeliveryPopup({ row, onClose }) {
  const { current: delivery, state } = useDeliveryEvidence(row);
  const timeline = Array.isArray(delivery.timeline) ? [...delivery.timeline].reverse() : [];
  const deadline = deliveryWindow(delivery).end;
  const name = delivery.customerName || 'Customer';
  return <Dialog className="delivery-detail" name={'Delivery details for ' + name} onClose={onClose}>
    <div className="delivery-scroll">
      <header className="delivery-header">
        <div><div className="delivery-title"><h2>{name}</h2><span>{statusLabel(delivery.status)}</span></div>
          <p>{[delivery.customerId, delivery.company, delivery.type || 'Delivery'].filter(Boolean).join(' · ')}</p></div>
        <div className="delivery-date"><b>{deadline !== null ? date.format(deadline) : 'Date unavailable'}</b><small>Dubai time (UTC+4)</small></div>
        <button type="button" aria-label="Close delivery details" className="delivery-x" onClick={onClose}>×</button>
      </header>
      <Timing delivery={delivery} />
      <div className="delivery-columns">
        <div><Address delivery={delivery} />
          {(!delivery.type || delivery.type === 'Delivery') && <section><h3>Vehicle check</h3><TrackerEvidence current={delivery} state={state} /></section>}
        </div>
        <div><Photos proof={delivery.proof} />
          <section><h3>History</h3>
            {timeline.length ? <ol className="delivery-history">{timeline.map((entry, i) => {
              const ms = Date.parse(entry.timestamp);
              return <li key={entry._id || i}><div><b>{statusLabel(entry.status)}</b>
                <time>{Number.isFinite(ms) ? date.format(ms) + ' · ' + clock.format(ms) : 'Time not recorded'}</time></div>
                {entry.notes && <p className="delivery-note">{entry.notes}</p>}</li>;
            })}</ol> : <p className="delivery-muted">No history recorded.</p>}
          </section>
        </div>
      </div>
    </div>
    <footer><Link to={'/deliveries/' + row._id} target="_blank" rel="noreferrer">Open full page</Link>
      <button className="delivery-close" onClick={onClose}>Close</button></footer>
  </Dialog>;
}

export default function DeliveryDetailModal({ delivery, onClose }) {
  return delivery ? <DeliveryPopup key={delivery._id} row={delivery} onClose={onClose} /> : null;
}
