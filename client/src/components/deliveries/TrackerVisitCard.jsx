import { CUSTOMER_RADIUS_METRES } from '../../constants/customerGeofence';
import React, { useEffect, useState } from 'react';
import api from '../../utils/api';
import { BUSINESS_TZ_OFFSET_MINUTES } from '../../utils/businessTime';

const labels = {
  inside_window: 'Photo within tracker visit',
  outside_window: 'Review: photo outside tracker visit',
  pending_exit: 'Waiting for tracker departure',
  incomplete_events: 'Unverified: missing or conflicting tracker events',
  awaiting_events: 'Waiting for tracker entry/exit events',
  missing_photo_time: 'Unverified: camera capture time unavailable',
  uploaded_photo: 'Review: uploaded photo capture time unknown',
  missing_pin: 'Unverified: customer pin missing',
  no_tracker: 'Unverified: driver has no assigned tracker',
  assignment_unverified: 'Unverified: vehicle assignment at camera capture could not be confirmed',
  tracker_error: 'Unverified: Truckoom unavailable',
  verification_error: 'Unverified: tracker check failed',
  gps_visit_observed: 'Photo time matches sampled GPS visit (estimated)',
  gps_window_review: 'Review: photo outside sampled GPS visit (estimated)',
};

export function trackerTime(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Not recorded';
  return new Date(Date.parse(value) + BUSINESS_TZ_OFFSET_MINUTES * 60000)
    .toISOString().replace('T', ' ').slice(0, 19);
}

export function useDeliveryEvidence(delivery) {
  const id = delivery?._id;
  const [latest, setLatest] = useState(null);
  useEffect(() => {
    let cancelled = false;
    if (!id) return undefined;
    let timer;
    const refresh = async () => {
      try {
        const res = await api.get(`/deliveries/${id}`);
        const record = res.data?.data?.delivery;
        if (record?._id !== id) throw new Error('Delivery unavailable');
        if (!cancelled) setLatest({ id, record, state: 'ready' });
      } catch {
        if (!cancelled) setLatest(previous => ({
          id, record: previous?.id === id ? previous.record : null, state: 'error',
        }));
      } finally {
        if (!cancelled) timer = setTimeout(refresh, 60000);
      }
    };
    refresh();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [id]);
  const source = latest?.id === id ? latest : null;
  // Both endpoints return complete records. A missing optional field in a
  // newer snapshot can mean that a photo or tracker verdict was withdrawn.
  const detail = source?.record;
  const rowIsNewer = Date.parse(delivery?.updatedAt) > Date.parse(detail?.updatedAt);
  return { current: detail && !rowIsNewer ? detail : delivery,
    state: source?.state || (id ? 'loading' : 'idle') };
}

export default function TrackerVisitCard({ delivery }) {
  const { current, state } = useDeliveryEvidence(delivery);
  return <TrackerEvidence current={current} state={state} />;
}

export function TrackerEvidence({ current, state }) {
  if (!current || (current.type && current.type !== 'Delivery')) return null;
  const visit = current.trackerVisit || {};
  const proof = current.proof || {};
  const hasPhoto = Boolean(proof.photoUrl || proof.images?.length);
  const hasCaptureTime = Boolean(proof.photoCapturedAt && Number.isFinite(Date.parse(proof.photoCapturedAt)));
  const pendingPhoto = !hasPhoto && ['pending','assigned','on_route','picked_up'].includes(current.status);
  const label = pendingPhoto && !['missing_pin','no_tracker'].includes(visit.status)
    ? 'Waiting for delivery photo'
    : visit.status === 'missing_photo_time' && hasPhoto
      ? hasCaptureTime ? 'Photo saved · camera capture source not verified' : 'Photo saved · capture time not sent by driver app'
      : labels[visit.status] || 'Waiting for tracker verification';
  const style = visit.needsReview ? 'border-red-200 bg-red-50 text-red-900'
    : visit.status === 'inside_window' ? 'border-green-200 bg-green-50 text-green-900'
      : 'border-gray-200 bg-gray-50 text-gray-700';
  return (
    <section aria-label="Tracker visit verification" className={`rounded-lg border p-3 text-xs ${style}`}>
      <p className="tracker-verdict font-medium">{label}</p>
      <p className="mt-1">Customer radius: {visit.radiusMetres ?? CUSTOMER_RADIUS_METRES} m</p>
      {state === 'loading' && <p role="status">Checking latest evidence…</p>}
      {state === 'error' && <p role="status">Refresh unavailable. Showing last known evidence.</p>}
      {visit.errorCode && <p className="mt-1 opacity-80">Tracker check will retry automatically ({visit.errorCode}).</p>}
      <dl className="mt-2 space-y-1">
        <div><dt className="inline font-medium">Tracker arrival: </dt><dd className="inline">{trackerTime(visit.arrivedAt)}</dd></div>
        <div><dt className="inline font-medium">Camera capture time: </dt><dd className="inline">{hasPhoto && !hasCaptureTime ? 'Not sent by driver app' : trackerTime(proof.photoCapturedAt)}</dd></div>
        <div><dt className="inline font-medium">Photo received by server: </dt><dd className="inline">{trackerTime(proof.receivedAt)}</dd></div>
        <div><dt className="inline font-medium">Tracker departure: </dt><dd className="inline">{trackerTime(visit.departedAt)}</dd></div>
      </dl>
      {hasPhoto && !hasCaptureTime && <p className="mt-1 opacity-80">The photo is saved. Server receipt time cannot establish when the camera took it.</p>}
      {visit.evidenceSource === 'truckoom_gps_samples' && <p className="mt-1 font-medium">Visit times estimated from recorded vehicle GPS. {visit.errorCode ? 'Truckoom alert verification could not be completed.' : 'Truckoom returned no matching alert for this customer and vehicle.'}</p>}
      {visit.checkedAt && <p className="mt-1 opacity-70">Checked: {trackerTime(visit.checkedAt)}</p>}
      <p className="mt-2 opacity-80">Dubai time · Camera time reported by driver device. Tracker times are approximate.</p>
    </section>
  );
}
