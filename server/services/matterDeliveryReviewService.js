import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import Delivery from '../models/Delivery.js';
import Customer from '../models/Customer.js';
import DeliveryChange from '../models/DeliveryChange.js';
import matterApiService from './matterApiService.js';
import { buildMatterDeliverySnapshot } from './matterDeliveryImportService.js';
import { resolveMatterDeliveryForDate, hasMatterCompletionEvidence, unrecordedMatterEvidenceFilter, isValidMatterPin } from './matterSubscriptionContract.js';
import { addDaysToDateKey, getBusinessDayBounds, toBusinessDateKey } from '../utils/businessDate.js';
import { recordReportingDeliveryChanges, withReportingEvents, reportingCaptureEnabled } from './reportingOutbox.js';
import { appendWebsiteDeadline } from './matterBookingCapture.js';

const editable = ['pending', 'assigned'];
const same = (left, right) => isDeepStrictEqual(JSON.parse(JSON.stringify(left ?? null)), JSON.parse(JSON.stringify(right ?? null)));

export function legacyManualPinForDelivery(delivery, receipt) {
  const pin = receipt?.changes?.gpsLocation?.newValue;
  if (!receipt || receipt.status !== 'applied' || String(receipt.appliedToDelivery) !== String(delivery._id)
    || !isValidMatterPin(pin) || pin.lat !== delivery.gpsLocation?.lat || pin.lng !== delivery.gpsLocation?.lng) return false;
  const index = (delivery.timeline || []).findIndex(event => String(event.changeId) === String(receipt._id));
  if (index < 0) return false;
  return !delivery.timeline.slice(index + 1).some(event => (event.changedFields || Object.keys(event.newValues || {}))
    .some(field => ['address', 'addressId'].includes(field)));
}

export function planMatterDeliveryReview(delivery, roster, date, customer, now = new Date(), { legacyManualPin = false } = {}) {
  if (date !== addDaysToDateKey(toBusinessDateKey(now), 1)
    || toBusinessDateKey(delivery.scheduledTime) !== date || !editable.includes(delivery.status)
    || delivery.type !== 'Delivery' || !/^matter$/i.test(delivery.company || '')
    || hasMatterCompletionEvidence(delivery)) return { reason: 'protected-delivery' };
  if (!delivery.matterCustomerId || !delivery.matterSubscriptionId
    || (customer?.matterCustomerId && String(customer.matterCustomerId) !== String(delivery.matterCustomerId))) return { reason: 'unverified-customer-link' };
  const matches = roster.filter(row => String(row.customer_id) === String(delivery.matterCustomerId) && row.delivery_date === date);
  if (matches.length !== 1) return { reason: 'missing-or-ambiguous-subscription' };
  const sub = matches[0];
  const renewal = String(sub.subscription_id) !== String(delivery.matterSubscriptionId);
  if (renewal && String(sub.replaces_subscription_id ?? '') !== String(delivery.matterSubscriptionId)) return { reason: 'missing-or-ambiguous-subscription' };
  const dated = resolveMatterDeliveryForDate(sub, date);
  const fields = renewal ? { matterSubscriptionId: String(sub.subscription_id) } : {};
  if (dated.entry?.status === 'paused') {
    fields.status = 'cancelled';
    fields.matterSource = { ...delivery.matterSource, fetchedAt: sub.source_fetched_at || now,
      updatedAt: sub.source_updated_at ?? null, effectiveState: 'dated-schedule-paused' };
  }
  else {
    if (dated.entry?.status !== 'active') return { reason: 'unverified-service-status' };
    const snapshot = buildMatterDeliverySnapshot(sub, date, customer);
    if (!snapshot?.scheduledTime) return { reason: 'unresolved-dated-address-or-window' };
    const source = delivery.matterSource;
    const boundManualPin = source?.pinSource === 'internal-manual-same-address'
      && (source.pinAddressId === undefined || String(source.pinAddressId ?? '') === String(delivery.addressId ?? ''))
      && (source.pinAddress === undefined || source.pinAddress === String(delivery.address || '').trim());
    if ((boundManualPin || legacyManualPin) && isValidMatterPin(delivery.gpsLocation)
      && delivery.addressId === snapshot.addressId && delivery.address === snapshot.address) {
      snapshot.gpsLocation = delivery.gpsLocation;
      snapshot.matterSource.pinSource = 'internal-manual-same-address';
      snapshot.matterSource.pinAddressId = delivery.addressId;
      snapshot.matterSource.pinAddress = String(delivery.address || '').trim();
      if (source?.pinRecordedAt) snapshot.matterSource.pinRecordedAt = source.pinRecordedAt;
    }
    for (const key of ['customerName', 'addressId', 'address', 'addressDetails', 'zone', 'gpsLocation', 'scheduledTime']) {
      if (key === 'customerName' && !snapshot.customerName) continue;
      if (!same(delivery[key], snapshot[key])) fields[key] = snapshot[key];
    }
    if (Object.keys(fields).length) fields.matterSource = snapshot.matterSource;
  }
  if (!Object.keys(fields).length) return { unchanged: true, sub };
  const changedFields = Object.keys(fields).filter(key => key !== 'matterSource');
  const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
  const unset = Object.fromEntries(Object.entries(fields).filter(([, value]) => value === undefined).map(([key]) => [key, 1]));
  const staleCoordinateKeys = changedFields.some(key => ['address', 'addressId', 'gpsLocation'].includes(key))
    ? ['lat', 'lng', 'location', 'coordinates', 'latitude', 'longitude', 'mapsUrl'] : [];
  for (const key of staleCoordinateKeys) unset[key] = 1;
  if (changedFields.some(key => ['address', 'addressId', 'gpsLocation', 'scheduledTime'].includes(key))) set.routeOptimizedAt = null;
  set.changeFlag = { active: true, changedAt: now, changedFields, note: fields.status === 'cancelled' ? 'Matter paused this delivery date.' : 'Matter date-specific delivery details updated.' };
  // Compare the operational revision and completion fields at the write boundary.
  const filter = { _id: delivery._id, updatedAt: delivery.updatedAt ?? null, status: delivery.status,
    type: 'Delivery', company: delivery.company, customerId: delivery.customerId,
    matterCustomerId: delivery.matterCustomerId, matterSubscriptionId: delivery.matterSubscriptionId,
    scheduledTime: delivery.scheduledTime, driver: delivery.driver ?? null,
    ...unrecordedMatterEvidenceFilter() };
  const oldValues = Object.fromEntries(changedFields.map(key => [key, delivery[key] ?? null]));
  const newValues = Object.fromEntries(changedFields.map(key => [key, fields[key] ?? null]));
  for (const key of staleCoordinateKeys) if (delivery[key] !== undefined) {
    oldValues[key] = delivery[key]; newValues[key] = null;
  }
  const update = { $set: set, ...(Object.keys(unset).length && { $unset: unset }), $push: { timeline: {
    status: fields.status || delivery.status, timestamp: now, timestampMeaning: 'matter_review_received_at',
    notes: set.changeFlag.note, actor: { name: 'Matter scheduled review' }, operationId: randomUUID(), changedFields, oldValues, newValues,
  } } };
  const lineage = renewal ? {
    source: 'matter-direct-renewal-v1', serviceDate: date, customerId: String(delivery.customerId),
    matterCustomerId: String(delivery.matterCustomerId), fromSubscriptionId: String(delivery.matterSubscriptionId),
    toSubscriptionId: String(sub.subscription_id), observedAt: sub.bookingObservation?.observedAt || sub.source_fetched_at || now.toISOString(),
    recordedAt: now.toISOString(),
  } : null;
  return { filter, update, sub, lineage, cancelled: fields.status === 'cancelled' };
}

async function applyReviewPlan(plan, session, now) {
  if (toBusinessDateKey(plan.filter.scheduledTime) !== addDaysToDateKey(toBusinessDateKey(now), 1)) {
    throw Object.assign(new Error('Review date is no longer tomorrow; remaining deliveries unchanged.'), { code: 'MATTER_REVIEW_DATE_EXPIRED' });
  }
  // Controlled updates also clear legacy coordinate aliases outside the current schema.
  if (!plan.lineage) return Delivery.bulkWrite([{ updateOne: { filter: plan.filter, update: plan.update } }], { strict: false, ...(session && { session }) });
  // Cast the controlled operational fields, then append the server-only immutable
  // lineage with the identity change in one document write, even without capture.
  const cast = new Delivery({ ...plan.update.$set, timeline: [plan.update.$push.timeline] }).toObject({ transform: false });
  const update = { ...plan.update,
    $set: { ...Object.fromEntries(Object.keys(plan.update.$set).map(key => [key, cast[key]])), updatedAt: now },
    $push: { timeline: cast.timeline[0], matterBookingLineage: plan.lineage },
  };
  return Delivery.collection.updateOne(plan.filter, update, session ? { session } : undefined);
}

export async function reviewMatterDeliveries(date, { onProgress, assertActive, clock = () => new Date(), io } = {}) {
  if (date !== addDaysToDateKey(toBusinessDateKey(clock()), 1)) return { date, complete: false, total: 0, message: 'Review date is no longer tomorrow; no deliveries changed.' };
  // Discovery must finish successfully before any stop can be changed or cancelled.
  const roster = await matterApiService.findSubscriptionsWithDeliveryOnDate(date, { includePaused: true,
    includeBookingEvidence: reportingCaptureEnabled(), onProgress });
  const { startOfDay, endOfDayExclusive } = getBusinessDayBounds(date);
  const deliveries = await Delivery.find({ type: 'Delivery', company: /^matter$/i, status: { $in: editable },
    scheduledTime: { $gte: startOfDay, $lt: endOfDayExclusive } }).lean();
  const customers = await Customer.find({ customerId: { $in: deliveries.map(row => row.customerId) } })
    .select('customerId matterCustomerId gpsLocation').lean();
  const byId = new Map(customers.map(row => [row.customerId, row]));
  // Older dispatcher-map edits predate pin-source metadata, but have linked audit receipts.
  const receipts = await DeliveryChange.find({ status: 'applied', appliedToDelivery: { $in: deliveries.map(row => row._id) },
    'changes.gpsLocation.newValue': { $exists: true } })
    .select('_id status appliedToDelivery changes.gpsLocation').sort({ appliedAt: -1, _id: -1 }).lean();
  const latestPins = new Map();
  for (const receipt of receipts) if (!latestPins.has(String(receipt.appliedToDelivery))) latestPins.set(String(receipt.appliedToDelivery), receipt);
  const result = { date, complete: true, total: deliveries.length, updated: 0, cancelled: 0, unchanged: 0, conflicts: 0, failed: 0, errors: [] };
  let completed = 0;
  for (const delivery of deliveries) {
    await assertActive?.();
    try {
      let observedDelivery = delivery;
      const plan = planMatterDeliveryReview(delivery, roster, date, byId.get(delivery.customerId), clock(), {
        legacyManualPin: legacyManualPinForDelivery(delivery, latestPins.get(String(delivery._id))),
      });
      if (plan.unchanged) result.unchanged++;
      else if (!plan.update) { result.conflicts++; result.errors.push({ deliveryId: String(delivery._id), message: plan.reason }); }
      else {
        const changed = await withReportingEvents(async (session, enqueue) => {
          await assertActive?.();
          // Provider snapshots already contain the explicit dated pin/address ID. Bulk casting
          // avoids the free-text edit middleware clearing an unchanged, provider-confirmed pin.
          const saved = await applyReviewPlan(plan, session, clock());
          if (saved.modifiedCount) await recordReportingDeliveryChanges(session, enqueue, [delivery._id], Delivery.collection);
          return saved.modifiedCount;
        });
        if (changed) {
          result[plan.cancelled ? 'cancelled' : 'updated']++;
          const saved = await Delivery.findById(delivery._id);
          if (saved) { observedDelivery = saved; io?.emit('delivery:updated', saved); }
        } else result.conflicts++;
      }
      if (plan.sub?.bookingObservation && reportingCaptureEnabled()) await appendWebsiteDeadline(observedDelivery, plan.sub.bookingObservation);
    } catch (error) {
      if (error.code === 'MATTER_IMPORT_INTERRUPTED') throw error;
      result.complete = false; result.failed++;
      result.errors.push({ deliveryId: String(delivery._id), message: error.message });
      if (error.code === 'MATTER_REVIEW_DATE_EXPIRED') return { ...result, requiresReview: true, message: error.message };
    }
    await onProgress?.({ ...result, phase: 'reviewing', completed: ++completed });
  }
  result.requiresReview = result.conflicts > 0;
  return result;
}
