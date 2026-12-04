import React, { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, X } from 'lucide-react';
import { getDeliveryLatLng, haversineKm } from '../../utils/deliveryCoords';
import { deliveryPhotoUrls, deliveryWindow, parseDeliveryInstant, timingDuration } from '../../utils/deliveryWindow';
import DeliveryHistory from './DeliveryHistory';
import useDeliveryHistory from './useDeliveryHistory';
import { deliveryClock, deliveryDay, deliveryExactClock, deliveryFullClock, fullEvidenceTime, resolveDeliveryPhotoUrl, visibleEvidenceTime } from './deliveryEvidenceFormatting';
import './DeliveryDetailModal.css';

const finalStatuses = ['delivered', 'completed', 'collected'];
const pendingStatuses = { pending: 'Pending', assigned: 'Assigned', on_route: 'On route',
  picked_up: 'Picked up', failed: 'Failed', cancelled: 'Cancelled' };
const emirates = ['Abu Dhabi', 'Dubai', 'Sharjah', 'Ajman', 'Fujairah', 'Ras Al Khaimah', 'Umm Al Quwain'];
const trackerStates = {
  assignment_unverified: 'Historical vehicle assignment unconfirmed',
  inside_window: 'Photo within recorded tracker visit',
  outside_window: 'Photo outside recorded tracker visit',
  pending_exit: 'Waiting for tracker departure',
  awaiting_events: 'Tracker visit unavailable for this time',
  missing_pin: 'Address pin missing for tracker check',
  missing_photo_time: 'Camera capture time unverified',
  uploaded_photo: 'File upload has no verified capture time',
  incomplete_events: 'Tracker evidence incomplete or conflicting',
  gps_visit_observed: 'GPS visit estimated around photo capture',
  gps_window_review: 'Sampled GPS visit needs review',
  tracker_error: 'Tracker data unavailable',
  verification_error: 'Tracker check failed',
};
const trackerSources = {
  truckoom_alerts: 'Truckoom alerts',
  truckoom_gps_samples: 'Truckoom GPS samples',
};

export function Dialog({ children, onClose, name, className }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog.showModal();
    dialog.querySelector('[data-dialog-close]')?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      else dialog.parentElement?.closest('dialog[open]')?.querySelector('[data-dialog-close]')?.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} className={'delivery-dialog ' + className} aria-label={name}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}
    onKeyDown={event => {
      if (event.key !== 'Tab' || event.target.closest('dialog') !== ref.current) return;
      const controls = Array.from(ref.current.querySelectorAll('button:not(:disabled), a[href], summary'))
        .filter(control => control.closest('dialog') === ref.current && control.getClientRects().length);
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

function Photo({ url, index, alt }) {
  const [failed, setFailed] = useState(false);
  return failed ? <span role="status">Photo {index + 1} could not be loaded.</span>
    : <img src={url} alt={alt || 'Delivery proof ' + (index + 1)} referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

const photoSourceNames = { camera: 'Driver device camera', upload: 'File upload', unknown: 'Unknown' };

export function Photos({ proof, primaryProofUrl, referenceTime = null, urls, title, photoAlt, showSource = false }) {
  const [selected, setSelected] = useState(null);
  const index = urls.indexOf(selected);
  const captured = primaryProofUrl ? parseDeliveryInstant(proof?.photoCapturedAt) : null;
  const received = primaryProofUrl ? parseDeliveryInstant(proof?.receivedAt) : null;
  const captureLabel = captured === null ? 'Capture' : proof.photoSource === 'camera' ? 'Taken' : 'Capture reported';
  const captureTitle = primaryProofUrl && urls.length > 1 ? 'Primary photo ' + captureLabel.toLowerCase() : captureLabel;
  return <section className="delivery-photos" aria-label="Photo evidence">
    <div className="delivery-section-heading"><h3>{title || (urls.length > 1 ? 'Photos' : 'Photo')}</h3>
      {urls.length > 0 && <button type="button" className="delivery-text-button" onClick={() => setSelected(urls[0])}>Enlarge</button>}
    </div>
    {urls.length ? <>
      <div className={'delivery-gallery' + (urls.length > 1 ? ' delivery-gallery-many' : '')}>
        {urls.map((url, i) => <button key={url} type="button" onClick={() => setSelected(url)}
          aria-label={photoAlt ? 'Enlarge '+photoAlt : 'Enlarge delivery photo ' + (i + 1)}><Photo url={url} index={i} alt={photoAlt} /></button>)}
      </div>
      <dl className="delivery-photo-times">
        {showSource && <div><dt>Photo source</dt><dd>{(primaryProofUrl && photoSourceNames[proof?.photoSource]) || 'Not recorded'}</dd></div>}
        <div><dt>{captureTitle}</dt><dd>{visibleEvidenceTime(captured, referenceTime)}</dd></div>
        {received !== null && <div><dt>Received</dt><dd>{visibleEvidenceTime(received, referenceTime)}</dd></div>}
      </dl>
    </> : <p className="delivery-muted">No delivery photo recorded.</p>}
    {proof?.notes && <p className="delivery-note"><strong>Proof notes</strong> {proof.notes}</p>}
    {index !== -1 && <Dialog name={photoAlt ? 'Enlarged '+photoAlt : 'Enlarged delivery photo'} className="delivery-lightbox" onClose={() => setSelected(null)}>
      <header className="delivery-section-heading"><h3>Photo {index + 1} of {urls.length}</h3>
        <button type="button" data-dialog-close className="delivery-text-button" onClick={() => setSelected(null)}>Close photo</button></header>
      <Photo key={selected} url={selected} index={index} alt={photoAlt} />
      <div className="delivery-section-heading">
        <a href={selected} target="_blank" rel="noreferrer">Open original photo</a>
        {urls.length > 1 && <div className="delivery-photo-navigation">
          <button type="button" className="delivery-text-button" onClick={() => setSelected(urls[(index + urls.length - 1) % urls.length])}>Previous</button>
          <button type="button" className="delivery-text-button" onClick={() => setSelected(urls[(index + 1) % urls.length])}>Next</button>
        </div>}
      </div>
    </Dialog>}
  </section>;
}

function addressArea(delivery) {
  const addressAreas = (delivery.address || '').split(/[,\n]/).map(part => part.trim());
  const explicitAreas = emirates.filter(area => addressAreas.some(part => part.toLowerCase() === area.toLowerCase()));
  if (explicitAreas.length === 1) return { area: explicitAreas[0], label: 'Address says ' };
  if (explicitAreas.length > 1) return null;
  const city = delivery.addressDetails?.city?.trim().toLowerCase();
  const area = emirates.find(area => area.toLowerCase() === city);
  return area ? { area, label: 'Address city: ' } : null;
}

const metres = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
function formatMetres(value) {
  return value > 0 && value < .1 ? '<0.1 m' : metres.format(value) + ' m';
}

function Address({ delivery, phone, phoneGpsFix }) {
  const savedArea = delivery.zone?.trim();
  const address = addressArea(delivery);
  const conflict = savedArea && address && savedArea.toLowerCase() !== address.area.toLowerCase() &&
    emirates.some(area => area.toLowerCase() === savedArea.toLowerCase());
  const pin = getDeliveryLatLng(delivery) || getDeliveryLatLng({ gpsLocation: delivery.addressDetails?.coordinates });
  const distance = pin && phone ? 1000 * haversineKm(pin.lat, pin.lng, phone.lat, phone.lng) : null;
  const driver = delivery.driver;
  const name = [driver?.profile?.firstName || driver?.firstName, driver?.profile?.lastName || driver?.lastName]
    .filter(Boolean).join(' ') || driver?.name || driver?.email;
  return <section aria-label="Address and driver">
    <dl className="delivery-fields">
      <dt>Driver</dt><dd>{name || (driver ? 'Assigned driver name unavailable' : 'Unassigned')}</dd>
      <dt>Address</dt><dd>{delivery.address || 'Not recorded'}</dd>
      <dt>Phone GPS</dt><dd>{phone ? <>{distance !== null ? formatMetres(distance) + ' from address pin' : 'Address pin unavailable'}
        {' · '}{phoneGpsFix ? 'Reported accuracy ' + formatMetres(phoneGpsFix.accuracyMetres) : 'Accuracy unavailable'}
        {' '}<a href={`https://www.google.com/maps?q=${phone.lat},${phone.lng}`} target="_blank" rel="noreferrer">View map</a></> : 'Not recorded'}</dd>
      {delivery.notes && <><dt>Notes</dt><dd className="delivery-note">{delivery.notes}</dd></>}
    </dl>
    {conflict && <p className="delivery-conflict">Saved area: {savedArea} · {address.label}{address.area}</p>}
  </section>;
}

function Timing({ delivery, timing }) {
  const { start, end, completed, status, difference, significantConflict } = timing;
  const overnight = end !== null && deliveryDay(start) !== deliveryDay(end);
  const differentDay = completed !== null && (end === null || deliveryDay(completed) !== deliveryDay(end));
  const windowTime = ms => ms % 60000 ? deliveryExactClock(ms) : deliveryClock(ms);
  const completionLabel = delivery.type === 'Collection' ? 'Marked collected' : delivery.type === 'Task' ? 'Marked completed' : 'Marked delivered';
  return <section className="delivery-timing" aria-label="Delivery timing">
    <div><h3>Delivery window</h3><strong>{end === null ? 'Unavailable' : windowTime(start) + '–' + windowTime(end)}</strong>
      {overnight && <small>{deliveryDay(start)} to {deliveryDay(end)}</small>}</div>
    <div><h3>{completionLabel}</h3>
      <strong title={completed === null ? undefined : deliveryFullClock(completed)}>
        {completed === null ? 'Not recorded' : difference > 0 && difference < 60000 ? deliveryExactClock(completed) : deliveryClock(completed)}
      </strong>
      {differentDay && <small>{deliveryDay(completed)}</small>}</div>
    <div><h3>{{ early: 'Early by', late: 'Late by' }[status] || 'Timing'}</h3>
      <strong className={'delivery-' + status}>{difference ? timingDuration(difference) : status === 'on-time' ? 'On time' : 'Unknown'}</strong></div>
    {significantConflict && <p className="delivery-conflict">Recorded completion times differ. See Details.</p>}
  </section>;
}

function Details({ delivery, timing, proof, trackerVisit, phone, phoneGpsFix }) {
  const visit = trackerVisit || {};
  const tracking = !delivery.type || delivery.type === 'Delivery';
  const { start, end, completion, alternatives } = timing;
  const trackerSource = trackerSources[visit.evidenceSource];
  const photoSource = photoSourceNames[proof?.photoSource];
  const photoCaptureLabel = proof?.photoSource === 'camera' ? 'Camera capture'
    : parseDeliveryInstant(proof?.photoCapturedAt) === null ? 'Photo capture' : 'Capture reported';
  return <details className="delivery-details">
    <summary className="delivery-text-button">Details</summary>
    <dl className="delivery-fields">
      <dt>Company</dt><dd>{delivery.otherCompany || delivery.company || 'Matter'}</dd>
      <dt>Job type</dt><dd>{delivery.taskType || delivery.type || 'Delivery'}</dd>
      <dt>Service date</dt><dd>{end === null ? 'Not recorded' : deliveryDay(end)}</dd>
      <dt>Window start</dt><dd>{fullEvidenceTime(start)}</dd>
      <dt>Deadline</dt><dd>{fullEvidenceTime(end)}</dd>
      {completion && <><dt>{completion.source} used</dt><dd>{fullEvidenceTime(completion.time)}</dd></>}
      {alternatives.map(({ source, time }) => <React.Fragment key={source}><dt>{source}</dt><dd>{fullEvidenceTime(time)}</dd></React.Fragment>)}
      <dt>Saved area</dt><dd>{delivery.zone || 'Not recorded'}</dd>
      {delivery.addressDetails?.city && <><dt>Address city</dt><dd>{delivery.addressDetails.city}</dd></>}
      {phone && proof?.location?.address && <><dt>Phone GPS address</dt><dd>{proof.location.address}</dd></>}
      {phone && <><dt>Phone GPS fix time</dt><dd>{fullEvidenceTime(phoneGpsFix?.observedAt)}</dd></>}
      <dt>{photoCaptureLabel}</dt><dd>{fullEvidenceTime(proof?.photoCapturedAt)}</dd>
      <dt>Server receipt</dt><dd>{fullEvidenceTime(proof?.receivedAt)}</dd>
      <dt>Photo source</dt><dd>{photoSource || 'Not recorded'}</dd>
      {tracking && <>
        <dt>Tracker radius</dt><dd>{Number.isFinite(visit.radiusMetres) ? visit.radiusMetres + ' m' : 'Not recorded'}</dd>
        <dt>Tracker arrival</dt><dd>{fullEvidenceTime(visit.arrivedAt)}</dd>
        <dt>Tracker departure</dt><dd>{fullEvidenceTime(visit.departedAt)}</dd>
        <dt>Last tracker check</dt><dd>{fullEvidenceTime(visit.checkedAt)}</dd>
        {visit.status !== 'no_tracker' && visit.vehicleNo && <><dt>Vehicle</dt><dd>{visit.vehicleNo}</dd></>}
        {trackerSource && <><dt>Tracker source</dt><dd>{trackerSource}</dd></>}
        {visit.evidenceSource === 'truckoom_gps_samples' &&
          <><dt>GPS time meaning</dt><dd>Visit times are estimates from sampled vehicle positions.</dd></>}
        {visit.errorCode && <><dt>Tracker issue</dt><dd>{visit.errorCode}</dd></>}
        {visit.gpsQualityReasons?.length > 0 &&
          <><dt>GPS data issues</dt><dd>{visit.gpsQualityReasons.map(reason => reason.replaceAll('_', ' ')).join(', ')}</dd></>}
      </>}
    </dl>
    <p className="delivery-muted">Times shown in Asia/Dubai (UTC+4).</p>
  </details>;
}

function VehicleVisitTimes({ visit, serviceDate }) {
  const source = visit?.evidenceSource;
  const sampled = visit?.status === 'gps_visit_observed' && (!source || source === 'truckoom_gps_samples');
  const alerts = (!source || source === 'truckoom_alerts') && ['inside_window', 'outside_window', 'pending_exit'].includes(visit?.status);
  if (!sampled && !alerts) return null;
  const arrived = parseDeliveryInstant(visit.arrivedAt);
  const departed = visit.status === 'pending_exit' ? null : parseDeliveryInstant(visit.departedAt);
  if ((arrived === null && departed === null) || (arrived !== null && departed !== null && departed <= arrived)) return null;
  const crossesMidnight = arrived !== null && departed !== null && deliveryDay(arrived) !== deliveryDay(departed);
  const reference = crossesMidnight ? null : serviceDate;
  return <dl className="delivery-visit-times">
    {arrived !== null && <div><dt>{sampled ? 'Estimated arrival' : 'Arrival'}</dt><dd>{visibleEvidenceTime(arrived, reference)}</dd></div>}
    {departed !== null && <div><dt>{sampled ? 'Estimated departure' : 'Departure'}</dt><dd>{visibleEvidenceTime(departed, reference)}</dd></div>}
  </dl>;
}

function Tracker({ visit, status, hasPhoto, serviceDate }) {
  const qualityIssues = visit?.gpsQualityReasons?.length;
  const noTrackerLabel = visit?.assignmentEvidence === 'dated_untracked' ? 'Vehicle confirmed without a tracker' : 'Tracker not linked to this delivery';
  const label = visit?.status === 'no_tracker' ? noTrackerLabel
    : visit?.status === 'incomplete_events' && qualityIssues ? 'GPS data incomplete or conflicting'
      : visit?.status === 'gps_window_review' && visit.gpsMethod === 'gps-observations-v2' ? 'Vehicle outside the saved radius at photo capture'
      : trackerStates[visit?.status] || (!hasPhoto && !finalStatuses.includes(status) ? 'Waiting for delivery photo' : 'Tracker evidence not recorded');
  return <section className="delivery-tracker" aria-label="Vehicle GPS">
    <MapPin size={19} aria-hidden="true" />
    <div><h3>Vehicle GPS</h3>
      <VehicleVisitTimes visit={visit} serviceDate={serviceDate} />
      <p className={visit?.needsReview ? 'delivery-conflict' : undefined}>{label}</p>
    </div>
  </section>;
}

function DeliveryPopup({ row, onClose }) {
  const history = useDeliveryHistory(row, { watchEvidence: true });
  const { currentDelivery: delivery, proof, trackerVisit, phoneGpsFix, evidenceStale } = history;
  const timing = deliveryWindow(delivery);
  const proofUrls = deliveryPhotoUrls(proof).map(resolveDeliveryPhotoUrl).filter(Boolean);
  const [primaryPhoto] = deliveryPhotoUrls({ photoUrl: proof?.photoUrl || proof?.images?.[0] });
  const resolvedPrimaryPhoto = primaryPhoto && resolveDeliveryPhotoUrl(primaryPhoto);
  const primaryProofUrl = proofUrls.includes(resolvedPrimaryPhoto) ? resolvedPrimaryPhoto : null;
  const collectionPhoto = delivery.type === 'Collection' && delivery.collectionDetails?.collectedPhotoUrl;
  const photoUrls = [...new Set([...proofUrls, collectionPhoto && resolveDeliveryPhotoUrl(collectionPhoto)].filter(Boolean))];
  const name = delivery.customerName || 'Customer';
  const company = delivery.otherCompany || delivery.company;
  const jobType = delivery.taskType || (delivery.type !== 'Delivery' ? delivery.type : null);
  const orderState = finalStatuses.includes(delivery.status) ? null : pendingStatuses[delivery.status] || 'Status unknown';
  const count = history.pageInfo?.total;
  const context = [company && company.toLowerCase() !== 'matter' ? company : null, jobType, orderState].filter(Boolean);
  const phone = getDeliveryLatLng({ gpsLocation: proof?.location });
  return <Dialog className="delivery-detail" name={'Delivery details for ' + name} onClose={onClose}>
    <div className="delivery-scroll">
      <header className="delivery-header">
        <div><h2>{name}</h2>
          {delivery.customerId && <p>{delivery.customerId}</p>}
          {context.length > 0 && <p className="delivery-context">{context.join(' · ')}</p>}
        </div>
        <div className="delivery-header-actions">
          <Link to={'/deliveries/' + row._id} target="_blank" rel="noreferrer">Open full page</Link>
          <button type="button" aria-label="Close delivery details" data-dialog-close className="delivery-x" onClick={onClose}><X size={27} aria-hidden="true" /></button>
        </div>
      </header>
      <Timing delivery={delivery} timing={timing} />
      <div className="delivery-columns">
        <div className="delivery-main-facts">
          <Address delivery={delivery} phone={phone} phoneGpsFix={phoneGpsFix} />
          <div className="delivery-tracker-row">
            {(!delivery.type || delivery.type === 'Delivery') && <Tracker visit={trackerVisit} status={delivery.status} hasPhoto={photoUrls.length > 0} serviceDate={timing.end} />}
            <Details delivery={delivery} timing={timing} proof={proof} trackerVisit={trackerVisit} phone={phone} phoneGpsFix={phoneGpsFix} />
          </div>
          {evidenceStale && <p role="status" className="delivery-muted">Showing last saved evidence. <button type="button" className="delivery-text-button" onClick={history.reload}>Retry refresh</button></p>}
        </div>
        <Photos proof={proof} primaryProofUrl={primaryProofUrl} urls={photoUrls} referenceTime={timing.completed ?? timing.end} />
        <section className="delivery-history-panel">
          <div className="delivery-section-heading">
            <h3>History</h3>{Number.isInteger(count) && <span className="delivery-muted">{count} {count === 1 ? 'event' : 'events'}</span>}
          </div>
          <DeliveryHistory history={history} serviceTime={timing.end} variant="compact" />
        </section>
      </div>
    </div>
  </Dialog>;
}

export default function DeliveryDetailModal({ delivery, onClose }) {
  return delivery ? <DeliveryPopup key={delivery._id} row={delivery} onClose={onClose} /> : null;
}
