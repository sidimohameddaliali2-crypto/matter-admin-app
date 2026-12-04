import Delivery from '../models/Delivery.js';
import Customer from '../models/Customer.js';
import { ensureMatterDeliveryIdempotency, insertMatterDelivery } from './matterDeliveryInsert.js';
import matterApiService from './matterApiService.js';
import { resolveCustomerMatch, createCustomerFromMatterSubscription, MATCH_PROJECTION } from './customerMatchService.js';
import { detectAreaFromAddress } from '../config/areas.js';
import { applyZoneRules } from '../config/zoneRules.js';
import { getBusinessDayBounds, toBusinessDateKey, isDateKey, addDaysToDateKey } from '../utils/businessDate.js';
import { displayMatterName } from '../utils/matterName.js';
import { resolveMatterDeliveryForDate, hasMatterCompletionEvidence, unrecordedMatterEvidenceFilter } from './matterSubscriptionContract.js';
import { compareMatterDelivery } from './matterDeliveryComparison.js';
import { capturePendingMatterRevenue } from './matterSalesService.js';
import { appendWebsiteDeadline } from './matterBookingCapture.js';
import { recordReportingDeliveryChanges, reportingCaptureEnabled, withReportingEvents } from './reportingOutbox.js';

const EDITABLE_STATUSES = new Set(['pending', 'assigned']);


const LOCAL_TZ_OFFSET_MINUTES = parseInt(process.env.LOCAL_TIMEZONE_OFFSET_MINUTES || '240', 10);
const LOCAL_TZ_OFFSET_MS = LOCAL_TZ_OFFSET_MINUTES * 60 * 1000;

export function parseWindowHour(deliveryWindow) {
  const label = deliveryWindow?.label;
  if (!label) return null;
  const match = String(label).match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
  if (!match) return null;
  let hour = parseInt(match[1], 10);
  if (Number.isNaN(hour) || hour < 1 || hour > 12) return null;
  const minutes = Number(match[2] || 0);
  if (minutes > 59) return null;
  const isPM = /PM/i.test(match[3]);
  if (isPM && hour !== 12) hour += 12;
  if (!isPM && hour === 12) hour = 0;
  return hour + minutes / 60;
}

export function scheduledTimeFor(dateKey, hour) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, Math.round(hour * 60), 0, 0) - LOCAL_TZ_OFFSET_MS);
}


const ARABIC_SCRIPT = /[؀-ۿ]/;
function resolveEnglishArea(addr) {
  const rawArea = addr.area || '';
  if (rawArea && !ARABIC_SCRIPT.test(rawArea)) return rawArea;
  const fallbackText = [addr.street, addr.additional_details, addr.building].filter(Boolean).join(' ');
  return detectAreaFromAddress(fallbackText) || '';
}

export function buildAddressLine(addr) {
  return [addr.building, addr.unit ? `Unit ${addr.unit}` : null, addr.floor, resolveEnglishArea(addr), addr.emirate]
    .filter(Boolean)
    .join(', ');
}

export function buildMatterDeliverySnapshot(sub, dateKey, customer = null) {
  const dated = resolveMatterDeliveryForDate(sub, sub.delivery_date || dateKey);
  const useAddr = dated.address;
  if (!useAddr) return null;
  const subscriptionId = String(sub.subscription_id);
  const hour = parseWindowHour(dated.window);
  const addressLine = buildAddressLine(useAddr) || sub.address || '';
  const savedPin = customer?.gpsLocation;
  const manualPin = savedPin?.source === 'manual' && useAddr.id != null
    && String(savedPin.addressId || '') === String(useAddr.id)
    && String(savedPin.address || '').trim() === addressLine.trim()
    && Number.isFinite(savedPin.lat) && Number.isFinite(savedPin.lng) ? savedPin : null;
  return {
    customerId: customer?.customerId,
    customerName: displayMatterName(sub.name),
    scheduledTime: hour == null ? null : scheduledTimeFor(sub.delivery_date || dateKey, hour),
    company: 'Matter',
    type: 'Delivery',
    address: addressLine,
    addressDetails: {
      label: useAddr.label ?? null,
      city: useAddr.emirate ?? null,
      area: useAddr.area ?? null,
      street: useAddr.street ?? null,
      additionalDetails: useAddr.additional_details ?? null,
      sourceCategory: useAddr.category ?? null,
      category: useAddr.category ?? null,
      unit: useAddr.unit ?? null,
      additional_details: useAddr.additional_details ?? null,
      coordinates: useAddr.coordinates ?? undefined,
      locationType: ['villa', 'apartment'].includes(String(useAddr.category || '').toLowerCase())
        ? (String(useAddr.category).toLowerCase() === 'villa' ? 'Villa' : 'Apartment') : null,
      building: useAddr.building ?? null,
      floor: useAddr.floor ?? null,
      apartment: useAddr.unit ?? null,
      addressStatus: useAddr.status ?? null
    },
    zone: applyZoneRules({ zone: resolveEnglishArea(useAddr) || detectAreaFromAddress(addressLine) || '', city: useAddr.emirate }),
    gpsLocation: manualPin ? { lat: manualPin.lat, lng: manualPin.lng } : (useAddr.coordinates && Number.isFinite(useAddr.coordinates.lat) && Number.isFinite(useAddr.coordinates.lng))
      ? { lat: useAddr.coordinates.lat, lng: useAddr.coordinates.lng }
      : undefined,
    matterSource: { fetchedAt: sub.source_fetched_at || new Date(), updatedAt: sub.source_updated_at ?? null, effectiveState: 'dated-schedule', pinSource: manualPin ? 'internal-manual-same-address' : 'matter' },
    matterSubscriptionId: subscriptionId,
    matterCustomerId: sub.customer_id == null ? null : String(sub.customer_id),
    addressId: useAddr.id != null ? String(useAddr.id) : null
  };
}

export async function importMatterDeliveriesForDate(dateKey, { onProgress, assertActive, scope = 'date', clock = () => new Date() } = {}) {
  if (!isDateKey(dateKey) || !['date', 'all_future'].includes(scope)) throw new Error('Invalid Matter import date or scope');
  const discoveryStart = scope === 'all_future' ? [dateKey, addDaysToDateKey(toBusinessDateKey(clock()), 1)].sort().at(-1) : dateKey;
  let matches;
  try {
    const options = { onProgress, includeBookingEvidence: reportingCaptureEnabled() };
    matches = scope === 'all_future'
      ? await matterApiService.findSubscriptionsWithDeliveryInRange(discoveryStart, '9999-12-31', options)
      : await matterApiService.findSubscriptionsWithDeliveryOnDate(dateKey, options);
  } catch (error) {
    if (error.code !== 'INCOMPLETE_DELIVERY_ROSTER') throw error;
    return { date: dateKey, complete: false, total: error.discovery.candidates, created: 0, alreadyExisted: 0, alreadyHadOtherDelivery: 0, customersCreated: 0, noCurrentAddress: 0, failed: error.discovery.failed, discoveryFailed: error.discovery.failed, writeFailed: 0, errors: error.discovery.errors };
  }
  const summary = { date: dateKey, complete: true, discoveryFailed: 0, writeFailed: 0, total: matches.length, created: 0, alreadyExisted: 0, alreadyHadOtherDelivery: 0, customersCreated: 0, noCurrentAddress: 0, noDeliveryWindow: 0, failed: 0, errors: [], comparisons: [] };
  summary.scope = scope;
  summary.discoveryStart = discoveryStart;
  summary.dates = [...new Set(matches.map(sub => sub.delivery_date || dateKey))].sort();
  summary.unresolvedExamples = [];
  const unresolvedExample = (sub, reason) => {
    if (summary.unresolvedExamples.length < 100) summary.unresolvedExamples.push({
      subscriptionId: String(sub.subscription_id), serviceDate: sub.delivery_date || dateKey, reason,
    });
  };
  const addComparison = comparison => {
    if (comparison.conflicts?.length || comparison.addressResolution?.status === 'unresolved') summary.requiresReview = true;
    if (summary.comparisons.length < 100) summary.comparisons.push(comparison);
    else summary.comparisonsTruncated = true;
  };

  let processed = 0;
  let idempotencyReady;
  const customerCache = new Map();
  let customerQueue = Promise.resolve();
  const customerFor = sub => {
    const key = scope === 'all_future' && sub.customer_id != null ? `${sub.subscription_id}:${sub.customer_id}` : null;
    if (key && customerCache.has(key)) return Promise.resolve({ customer: customerCache.get(key), created: false });
    // Keep heuristic customer matching/creation serial even while independent calendars import together.
    const operation = customerQueue.then(async () => {
      if (key && customerCache.has(key)) return { customer: customerCache.get(key), created: false };
      const match = await resolveCustomerMatch({ email: sub.email, phone: sub.phone, name: sub.name, subscriptionId: sub.subscription_id,
        matterCustomerId: sub.customer_id, replacesSubscriptionId: sub.replaces_subscription_id });
      let customer = match.customer;
      if (customer && !customer.matterCustomerId && sub.customer_id != null && match.matchedBy !== 'matterCustomerId') {
        if (!['manual', 'email'].includes(match.matchedBy)) throw new Error('Verify the permanent Matter customer link; phone/name matching alone cannot establish it.');
        await assertActive?.();
        customer = await Customer.findOneAndUpdate({ customerId: customer.customerId, matterCustomerId: { $in: [null, ''] },
          matterSubscriptionId: customer.matterSubscriptionId ?? null, email: customer.email ?? null },
        { $set: { matterCustomerId: String(sub.customer_id) } }, { new: true, runValidators: true }).select(MATCH_PROJECTION);
        if (!customer) throw new Error('Customer identity changed while saving the permanent Matter link; review before retrying.');
      }
      const created = !customer;
      if (created) {
        await assertActive?.();
        customer = await createCustomerFromMatterSubscription(sub);
        summary.customersCreated++;
      }
      if (key) customerCache.set(key, customer);
      return { customer, created };
    });
    customerQueue = operation.catch(() => {});
    return operation;
  };
  const progressSnapshot = phase => ({ phase, completed: processed, total: matches.length,
    created: summary.created, failed: summary.failed, alreadyExisted: summary.alreadyExisted,
    alreadyHadOtherDelivery: summary.alreadyHadOtherDelivery, noCurrentAddress: summary.noCurrentAddress,
    noDeliveryWindow: summary.noDeliveryWindow, customersCreated: summary.customersCreated,
    discoveryFailed: summary.discoveryFailed, writeFailed: summary.writeFailed });
  await onProgress?.(progressSnapshot('importing'));
  const assertWritableDate = (serviceDate, nameRefresh = false) => {
    const today = toBusinessDateKey(clock());
    if ((scope === 'all_future' && serviceDate <= today) || (nameRefresh && serviceDate < today)) {
      throw Object.assign(new Error('Delivery date is no longer eligible for this import.'), { code: 'MATTER_IMPORT_DATE_EXPIRED' });
    }
  };
  const processSubscriptionDate = async sub => {
    await assertActive?.();
    try {
      const subscriptionId = String(sub.subscription_id);
      const serviceDate = sub.delivery_date || dateKey;
      if (scope === 'all_future' && serviceDate <= toBusinessDateKey(clock())) {
        summary.skippedPast = (summary.skippedPast || 0) + 1;
        return;
      }
      const { startOfDay, endOfDayExclusive } = getBusinessDayBounds(sub.delivery_date || dateKey);

      const existingFromThisImport = await Delivery.findOne({
        type: 'Delivery', company: /^matter$/i,
        matterSubscriptionId: subscriptionId,
        scheduledTime: { $gte: startOfDay, $lt: endOfDayExclusive }
      }).select('_id customerName customerId matterCustomerId matterSubscriptionId matterImportKey status addressId address addressDetails zone gpsLocation scheduledTime updatedAt driver deliveredTime completedAt proof.photoUrl proof.images proof.receivedAt proof.timestamp proof.photoCapturedAt');
      if (existingFromThisImport) {
        summary.alreadyExisted += 1;
        if (reportingCaptureEnabled() && sub.bookingObservation && existingFromThisImport.matterImportKey === serviceDate + ':' + subscriptionId) {
          await assertActive?.();
          await appendWebsiteDeadline(existingFromThisImport, sub.bookingObservation);
        }
        const proposed = buildMatterDeliverySnapshot(sub, dateKey);
        addComparison(proposed
          ? compareMatterDelivery(existingFromThisImport, proposed, { date: serviceDate, fetchedAt: sub.source_fetched_at, addressResolution: resolveMatterDeliveryForDate(sub, serviceDate) })
          : { deliveryId: String(existingFromThisImport._id), action: 'review-only', effectiveState: 'UNKNOWN', addressResolution: resolveMatterDeliveryForDate(sub, serviceDate) });
        const matterName = displayMatterName(sub.name);
        if (matterName && existingFromThisImport.customerName !== matterName && EDITABLE_STATUSES.has(existingFromThisImport.status)
          && !hasMatterCompletionEvidence(existingFromThisImport) && serviceDate >= toBusinessDateKey(clock())) {
          await assertActive?.();
          const refreshed = await withReportingEvents(async (session, enqueue) => {
            await assertActive?.();
            assertWritableDate(serviceDate, true);
            const filter = { _id: existingFromThisImport._id, status: existingFromThisImport.status,
              customerId: existingFromThisImport.customerId, customerName: existingFromThisImport.customerName,
              matterCustomerId: existingFromThisImport.matterCustomerId ?? null, matterSubscriptionId: existingFromThisImport.matterSubscriptionId,
              updatedAt: existingFromThisImport.updatedAt ?? null, scheduledTime: existingFromThisImport.scheduledTime,
              driver: existingFromThisImport.driver ?? null, ...unrecordedMatterEvidenceFilter() };
            const update = { $set: { customerName: matterName } };
            const result = await Delivery.updateOne(filter, update, session ? { session } : undefined);
            if (result.modifiedCount) {
              await recordReportingDeliveryChanges(session, enqueue, [existingFromThisImport._id], Delivery.collection);
            }
            return result.modifiedCount;
          });
          if (refreshed) summary.namesRefreshed = (summary.namesRefreshed || 0) + 1;
          else { summary.nameRefreshConflicts = (summary.nameRefreshConflicts || 0) + 1; summary.requiresReview = true; }
        }
        return;
      }

      const resolution = resolveMatterDeliveryForDate(sub, serviceDate);
      const useAddr = resolution.address;
      if (!useAddr) {
        summary.noCurrentAddress += 1;
        unresolvedExample(sub, resolution.reason);
        addComparison({ subscriptionId, serviceDate, addressResolution: resolution, action: 'review-only', effectiveState: 'UNKNOWN' });
        return;
      }

      if (parseWindowHour(resolution.window) == null) {
        summary.noDeliveryWindow += 1;
        unresolvedExample(sub, 'missing-dated-delivery-window');
        addComparison({ subscriptionId, serviceDate, windowResolution: 'unresolved', action: 'review-only', effectiveState: 'UNKNOWN' });
        return;
      }

      if (!idempotencyReady) {
        await assertActive?.();
        idempotencyReady ??= ensureMatterDeliveryIdempotency();
      }
      await idempotencyReady;
      const { customer } = await customerFor(sub);
      // Legacy/manual stops may exist even when their old customer profile no longer matches.
      {
        const existingOtherDelivery = await Delivery.findOne({
          ...(sub.customer_id == null ? { customerId: customer.customerId } : {
            $or: [{ customerId: customer.customerId }, { matterCustomerId: String(sub.customer_id) }],
          }),
          type: 'Delivery',
          scheduledTime: { $gte: startOfDay, $lt: endOfDayExclusive }
        }).select('_id status addressId address addressDetails zone gpsLocation scheduledTime');
        if (existingOtherDelivery) {
          summary.alreadyHadOtherDelivery += 1;
          addComparison(compareMatterDelivery(existingOtherDelivery, buildMatterDeliverySnapshot(sub, serviceDate), { date: serviceDate, fetchedAt: sub.source_fetched_at, addressResolution: resolution }));
          return;
        }
      }

      const snapshot = buildMatterDeliverySnapshot(sub, dateKey, customer);
      if (reportingCaptureEnabled() && sub.bookingObservation && snapshot.customerId
        && (!customer.matterCustomerId || String(customer.matterCustomerId) === snapshot.matterCustomerId)) {
        snapshot.matterBookingObservations = [{ ...sub.bookingObservation, customerId: String(snapshot.customerId) }];
      }
      snapshot.customerName = displayMatterName(sub.name)
        || [customer.firstName, customer.lastName].filter(Boolean).join(' ').trim() || 'Matter Customer';
      if (await insertMatterDelivery(snapshot, serviceDate, { beforeWrite: async () => {
        await assertActive?.();
        assertWritableDate(serviceDate);
      } })) summary.created += 1;
      else summary.alreadyExisted += 1;
    } catch (err) {
      if (err.code === 'MATTER_IMPORT_INTERRUPTED') throw err;
      if (err.code === 'MATTER_IMPORT_DATE_EXPIRED') {
        summary.skippedPast = (summary.skippedPast || 0) + 1;
        return;
      }
      summary.failed += 1;
      summary.writeFailed += 1;
      summary.complete = false;
      if (summary.errors.length < 100) summary.errors.push({ subscription_id: sub.subscription_id, delivery_date: sub.delivery_date || dateKey, message: err.message });
    } finally {
      processed++;
      await onProgress?.(progressSnapshot('importing'));
    }
  };
  if (scope === 'all_future') {
    const calendars = new Map();
    for (const sub of matches) {
      const key = String(sub.customer_id ?? sub.subscription_id);
      if (!calendars.has(key)) calendars.set(key, []);
      calendars.get(key).push(sub);
    }
    const groups = [...calendars.values()];
    let next = 0, fatal;
    // Dates for one customer stay serial; independent customers use four bounded workers.
    // Drain every worker before surfacing lost ownership so no writes outlive the job.
    await Promise.all(Array.from({ length: Math.min(4, groups.length) }, async () => {
      while (!fatal && next < groups.length) {
        const group = groups[next++];
        try { for (const sub of group) { if (fatal) return; await processSubscriptionDate(sub); } }
        catch (error) { fatal ||= error; }
      }
    }));
    if (fatal) throw fatal;
  } else {
    for (const sub of matches) await processSubscriptionDate(sub);
  }

  if (summary.created) {
    await onProgress?.(progressSnapshot('finalizing'));
    try { await capturePendingMatterRevenue(); }
    catch { summary.pricingCapturePending = true; }
  }
  summary.requiresReview = summary.requiresReview || summary.noCurrentAddress > 0 || summary.noDeliveryWindow > 0;
  return summary;
}
