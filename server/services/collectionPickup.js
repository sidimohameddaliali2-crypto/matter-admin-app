import { addDaysToDateKey, businessDayStart, isDateKey, toBusinessDateKey } from '../utils/businessDate.js';

const open = ['pending', 'assigned', 'on_route', 'picked_up', 'failed'];
const followUp = ['partial', 'no_bags', 'review', 'unverified'];
const views = { to_assign: ['to_assign'], in_progress: ['in_progress'], completed: ['completed'], follow_up: followUp };

// Ordered conditions drive both the database filter and the response projection.
const rules = [
  ['cancelled', 'status', ['cancelled']],
  ['review', 'collectionDetails.syncReview.eventId', 'present'],
  ['no_bags', 'collectionDetails.noBagsAvailable', [true]],
  ['partial', 'collectionDetails.partialReturn', [true]],
  ['completed', 'status', ['collected']],
];

export function pickupOutcome(record) {
  for (const [outcome, path, values] of rules) {
    const value = path.split('.').reduce((obj, key) => obj?.[key], record);
    if (values === 'present' ? value != null : values.includes(value)) return outcome;
  }
  if (open.includes(record.status)) return record.driver ? 'in_progress' : 'to_assign';
  return 'unverified';
}

export function pickupViewFilter(view) {
  if (!Object.hasOwn(views, view)) return null;
  const branches = rules.map(([then, field, values]) => ({
    case: values === 'present' ? { $ne: [{ $ifNull: ['$' + field, null] }, null] } : { $in: ['$' + field, values] }, then,
  }));
  branches.push({ case: { $in: ['$status', open] }, then: { $cond: [{ $ifNull: ['$driver', false] }, 'in_progress', 'to_assign'] } });
  return { $expr: { $in: [{ $switch: { branches, default: 'unverified' } }, views[view]] } };
}

export function projectPickup(record, identities = new Map()) {
  const details = record.collectionDetails || {};
  const request = record.collectionRequest || {};
  const receipt = details.completionReceipt;
  const review = details.syncReview?.eventId ? details.syncReview : null;
  const manual = details.manualReport;
  const outcome = pickupOutcome(record);
  const identity = request.customerSource === 'manual' ? null : identities.get(record.customerId);
  const accepted = new Set((record.proof?.returnedBags || []).filter(Boolean)).size;
  const validated = details.validatedLabelCount ?? ((receipt?.fingerprint || review?.fingerprint) && accepted ? accepted : null);
  return { outcome, serviceDate: record.scheduledTime ? toBusinessDateKey(record.scheduledTime) : null,
    user_id: identity || null, identityState: identity ? 'verified_directory' : 'unavailable',
    expectedQuantity: request.expectedQuantity ?? null, expectedQuantitySource: request.expectedQuantitySource || null,
    reportedQuantity: outcome === 'no_bags' ? 0 : review?.reportedQuantity ?? details.reportedQuantity ?? null,
    validatedLabelCount: validated ?? (outcome === 'no_bags' ? 0 : null),
    occurredAt: review?.occurredAt || receipt?.occurredAt || manual?.occurredAt || details.collectedAt || null,
    receivedAt: review?.receivedAt || receipt?.receivedAt || manual?.recordedAt || null,
    evidenceMethod: review ? 'Driver evidence under review' : manual?.eventId ? 'Historical report' :
      receipt?.eventId ? 'Driver submission' : details.collectedPhotoUrl ? 'Collection photo' : null,
    reconciliation: 'not_verified' };
}

export function cohortQuery(date) {
  if (!isDateKey(date)) throw Object.assign(new Error('Choose a valid service date.'), { statusCode: 400 });
  const bounds = { $gte: businessDayStart(date), $lt: businessDayStart(addDaysToDateKey(date, 1)) };
  return { type: 'Collection', $or: [{ scheduledTime: bounds }, { 'collectionRequest.assignedServiceDates': date },
    { 'collectionDetails.manualReport.previousScheduledTime': bounds }, { 'timeline.oldValues.scheduledTime': bounds }] };
}

function hasHistoricalAssignment(record, date) {
  let serviceDate = record.scheduledTime ? toBusinessDateKey(record.scheduledTime) : null;
  let assigned = Boolean(record.driver);
  // Walk stored transitions backwards. An assignment event's recording day may precede the service day.
  for (const event of [...(record.timeline || [])].reverse()) {
    const before = event.oldValues || {};
    const after = event.newValues || {};
    if (Object.hasOwn(after, 'driver')) assigned = Boolean(after.driver?.id || (typeof after.driver === 'string' && after.driver));
    if (after.scheduledTime) serviceDate = toBusinessDateKey(after.scheduledTime);
    if (assigned && serviceDate === date) return true;
    if (Object.hasOwn(before, 'driver')) assigned = Boolean(before.driver?.id || (typeof before.driver === 'string' && before.driver));
    if (before.scheduledTime) serviceDate = toBusinessDateKey(before.scheduledTime);
    if (assigned && serviceDate === date) return true;
  }
  return false;
}

export async function summarizePickups(rows, date) {
  const counts = { assigned: 0, completed: 0, inProgress: 0, needDriver: 0, noBags: 0, held: 0, partial: 0,
    cancelled: 0, moved: 0, added: 0, unassignedAfterAssignment: 0, coverage: 'complete' };
  let seen = false;
  for await (const record of rows) {
    seen = true;
    const current = record.scheduledTime && toBusinessDateKey(record.scheduledTime) === date;
    const request = record.collectionRequest || {};
    const manual = record.collectionDetails?.manualReport;
    // Outside prospective tracking, a present driver is positive evidence. Lost or moved assignments may be absent.
    if (!request.cohortTracked) counts.coverage = 'limited';
    const assigned = request.assignedServiceDates?.includes(date) || (current && record.driver) || hasHistoricalAssignment(record, date) ||
      (manual?.previousDriver && manual.previousScheduledTime && toBusinessDateKey(manual.previousScheduledTime) === date);
    const outcome = pickupOutcome(record);
    if (current && record.createdAt && toBusinessDateKey(record.createdAt) === date) counts.added++;
    if (current && outcome === 'to_assign' && !record.collectionArchive?.archivedAt) counts.needDriver++;
    if (!assigned) continue;
    counts.assigned++;
    if (!current) { counts.moved++; continue; }
    const field = { completed: 'completed', partial: 'partial', no_bags: 'noBags', review: 'held',
      cancelled: 'cancelled', in_progress: 'inProgress', to_assign: 'unassignedAfterAssignment' }[outcome];
    if (field) counts[field]++;
    else counts.coverage = 'limited';
  }
  if (!seen) counts.coverage = 'limited';
  return counts;
}

export function expectedQuantity(value) {
  if (value == null || value === '') return null;
  if (!Number.isInteger(value) || value < 0 || value > 100) {
    throw Object.assign(new Error('Expected bags must be a whole number from 0 to 100.'), { statusCode: 400 });
  }
  return value;
}

export function rememberAssignedServiceDate(record) {
  if (record.type !== 'Collection' || !record.scheduledTime) return;
  const date = toBusinessDateKey(record.scheduledTime);
  if (!date) return;
  record.collectionRequest ??= {};
  const dates = record.collectionRequest.assignedServiceDates || [];
  if (!dates.includes(date)) record.collectionRequest.assignedServiceDates = [...dates, date];
}
