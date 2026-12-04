import Delivery from '../models/Delivery.js';
import { ensureMatterDeliveryIdempotency, insertMatterDelivery } from './matterDeliveryInsert.js';
import matterApiService from './matterApiService.js';
import { resolveCustomerMatch, createCustomerFromMatterSubscription } from './customerMatchService.js';
import { detectAreaFromAddress } from '../config/areas.js';
import { getBusinessDayBounds } from '../utils/businessDate.js';
import { displayMatterName } from '../utils/matterName.js';
import { resolveMatterDeliveryAddress } from './matterSubscriptionContract.js';
import { compareMatterDelivery } from './matterDeliveryComparison.js';
import { capturePendingMatterRevenue } from './matterSalesService.js';
import { appendWebsiteDeadline } from './matterBookingCapture.js';
import { recordReportingDeliveryChanges, reportingCaptureEnabled, withReportingEvents } from './reportingOutbox.js';

const EDITABLE_STATUSES = new Set(['pending', 'assigned']);


const LOCAL_TZ_OFFSET_MINUTES = parseInt(process.env.LOCAL_TIMEZONE_OFFSET_MINUTES || '240', 10);
const LOCAL_TZ_OFFSET_MS = LOCAL_TZ_OFFSET_MINUTES * 60 * 1000;
const DEFAULT_WINDOW_HOUR = 6;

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
  const useAddr = resolveMatterDeliveryAddress(sub.customer_addresses).address;
  if (!useAddr) return null;
  const subscriptionId = String(sub.subscription_id);
  const hour = parseWindowHour(sub.delivery_window);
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
    zone: resolveEnglishArea(useAddr) || detectAreaFromAddress(addressLine) || '',
    gpsLocation: manualPin ? { lat: manualPin.lat, lng: manualPin.lng } : (useAddr.coordinates && Number.isFinite(useAddr.coordinates.lat) && Number.isFinite(useAddr.coordinates.lng))
      ? { lat: useAddr.coordinates.lat, lng: useAddr.coordinates.lng }
      : undefined,
    matterSource: { fetchedAt: sub.source_fetched_at || new Date(), updatedAt: sub.source_updated_at ?? null, effectiveState: 'current-snapshot-only', pinSource: manualPin ? 'internal-manual-same-address' : 'matter' },
    matterSubscriptionId: subscriptionId,
    matterCustomerId: sub.customer_id == null ? null : String(sub.customer_id),
    addressId: useAddr.id != null ? String(useAddr.id) : null
  };
}

export async function importMatterDeliveriesForDate(dateKey, { onProgress, assertActive } = {}) {
  let matches;
  try {
    matches = await matterApiService.findSubscriptionsWithDeliveryOnDate(dateKey, { onProgress, includeBookingEvidence: reportingCaptureEnabled() });
  } catch (error) {
    if (error.code !== 'INCOMPLETE_DELIVERY_ROSTER') throw error;
    return { date: dateKey, complete: false, total: error.discovery.candidates, created: 0, alreadyExisted: 0, alreadyHadOtherDelivery: 0, customersCreated: 0, noCurrentAddress: 0, failed: error.discovery.failed, discoveryFailed: error.discovery.failed, writeFailed: 0, errors: error.discovery.errors };
  }
  const summary = { date: dateKey, complete: true, discoveryFailed: 0, writeFailed: 0, total: matches.length, created: 0, alreadyExisted: 0, alreadyHadOtherDelivery: 0, customersCreated: 0, noCurrentAddress: 0, noDeliveryWindow: 0, failed: 0, errors: [], comparisons: [] };

  let processed = 0;
  let idempotencyReady = false;
  const progressSnapshot = phase => ({ phase, completed: processed, total: matches.length,
    created: summary.created, failed: summary.failed, alreadyExisted: summary.alreadyExisted,
    alreadyHadOtherDelivery: summary.alreadyHadOtherDelivery, noCurrentAddress: summary.noCurrentAddress,
    noDeliveryWindow: summary.noDeliveryWindow, customersCreated: summary.customersCreated,
    discoveryFailed: summary.discoveryFailed, writeFailed: summary.writeFailed });
  await onProgress?.(progressSnapshot('importing'));
  for (const sub of matches) {
    await assertActive?.();
    try {
      const subscriptionId = String(sub.subscription_id);
      const { startOfDay, endOfDayExclusive } = getBusinessDayBounds(sub.delivery_date || dateKey);

      const existingFromThisImport = await Delivery.findOne({
        matterSubscriptionId: subscriptionId,
        scheduledTime: { $gte: startOfDay, $lt: endOfDayExclusive }
      }).select('_id customerName customerId matterCustomerId matterSubscriptionId matterImportKey status addressId address addressDetails zone gpsLocation scheduledTime');
      if (existingFromThisImport) {
        summary.alreadyExisted += 1;
        if (reportingCaptureEnabled() && sub.bookingObservation && existingFromThisImport.matterImportKey === dateKey + ':' + subscriptionId) {
          await assertActive?.();
          await appendWebsiteDeadline(existingFromThisImport, sub.bookingObservation);
        }
        const proposed = buildMatterDeliverySnapshot(sub, dateKey);
        summary.comparisons.push(proposed
          ? compareMatterDelivery(existingFromThisImport, proposed, { date: dateKey, fetchedAt: sub.source_fetched_at, addressResolution: resolveMatterDeliveryAddress(sub.customer_addresses) })
          : { deliveryId: String(existingFromThisImport._id), action: 'review-only', effectiveState: 'UNKNOWN', addressResolution: resolveMatterDeliveryAddress(sub.customer_addresses) });
        const matterName = displayMatterName(sub.name);
        if (matterName && existingFromThisImport.customerName !== matterName && EDITABLE_STATUSES.has(existingFromThisImport.status) && startOfDay >= getBusinessDayBounds(new Date()).startOfDay) {
          await assertActive?.();
          await withReportingEvents(async (session, enqueue) => {
            const filter = { _id: existingFromThisImport._id, status: { $in: ['pending', 'assigned'] } };
            const update = { $set: { customerName: matterName } };
            const result = await Delivery.updateOne(filter, update, session ? { session } : undefined);
            if (result.modifiedCount) {
              await recordReportingDeliveryChanges(session, enqueue, [existingFromThisImport._id], Delivery.collection);
            }
          });
          summary.namesRefreshed = (summary.namesRefreshed || 0) + 1;
        }
        continue;
      }

      const resolution = resolveMatterDeliveryAddress(sub.customer_addresses);
      const useAddr = resolution.address;
      if (!useAddr) {
        summary.noCurrentAddress += 1;
        summary.comparisons.push({ subscriptionId, serviceDate: dateKey, addressResolution: resolution, action: 'review-only', effectiveState: 'UNKNOWN' });
        continue;
      }

      if (parseWindowHour(sub.delivery_window) == null) {
        summary.noDeliveryWindow += 1;
        summary.comparisons.push({ subscriptionId, serviceDate: dateKey, windowResolution: 'unresolved', action: 'review-only', effectiveState: 'UNKNOWN' });
        continue;
      }

      if (!idempotencyReady) {
        await assertActive?.();
        await ensureMatterDeliveryIdempotency();
        idempotencyReady = true;
      }
      let customer = (await resolveCustomerMatch({
        email: sub.email,
        phone: sub.phone,
        name: sub.name,
        subscriptionId: sub.subscription_id
      })).customer;

      if (!customer) {
        await assertActive?.();
        customer = await createCustomerFromMatterSubscription(sub);
        summary.customersCreated += 1;
      } else {
        const existingOtherDelivery = await Delivery.findOne({
          customerId: customer.customerId,
          type: 'Delivery',
          scheduledTime: { $gte: startOfDay, $lt: endOfDayExclusive }
        }).select('_id status addressId address addressDetails zone gpsLocation scheduledTime');
        if (existingOtherDelivery) {
          summary.alreadyHadOtherDelivery += 1;
          summary.comparisons.push(compareMatterDelivery(existingOtherDelivery, buildMatterDeliverySnapshot(sub, dateKey), { date: dateKey, fetchedAt: sub.source_fetched_at, addressResolution: resolution }));
          continue;
        }
      }

      const snapshot = buildMatterDeliverySnapshot(sub, dateKey, customer);
      if (reportingCaptureEnabled() && sub.bookingObservation && snapshot.customerId
        && (!customer.matterCustomerId || String(customer.matterCustomerId) === snapshot.matterCustomerId)) {
        snapshot.matterBookingObservations = [{ ...sub.bookingObservation, customerId: String(snapshot.customerId) }];
      }
      snapshot.customerName = displayMatterName(sub.name)
        || [customer.firstName, customer.lastName].filter(Boolean).join(' ').trim() || 'Matter Customer';
      await assertActive?.();
      if (await insertMatterDelivery(snapshot, sub.delivery_date || dateKey)) summary.created += 1;
      else summary.alreadyExisted += 1;
    } catch (err) {
      if (err.code === 'MATTER_IMPORT_INTERRUPTED') throw err;
      summary.failed += 1;
      summary.writeFailed += 1;
      summary.complete = false;
      summary.errors.push({ subscription_id: sub.subscription_id, message: err.message });
    } finally {
      processed++;
      await onProgress?.(progressSnapshot('importing'));
    }
  }

  if (summary.created) {
    await onProgress?.(progressSnapshot('finalizing'));
    try { await capturePendingMatterRevenue(); }
    catch { summary.pricingCapturePending = true; }
  }
  summary.requiresReview = summary.noCurrentAddress > 0 || summary.noDeliveryWindow > 0 || summary.comparisons.some((item) => item.conflicts?.length || item.addressResolution?.status === 'unresolved');
  return summary;
}
