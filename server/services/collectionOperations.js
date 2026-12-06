import { pickupViewFilter } from './collectionPickup.js';
import { businessDayStart, addDaysToDateKey, isDateKey, toBusinessDateKey } from '../utils/businessDate.js';

export const openCollectionStatuses = ['pending', 'assigned', 'on_route', 'picked_up', 'failed'];
export const collectionHistoryStatuses = ['collected', 'completed', 'delivered', 'cancelled'];
export const literalPattern = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function collectionCsv(headers, rows) {
  const cell = value => { const text = String(value ?? ''); return `"${(/^[\s]*[=+@-]/.test(text) ? "'" : '') + text.replace(/"/g, '""')}"`; };
  return '\uFEFF' + [headers, ...rows].map(row => row.map(cell).join(',')).join('\r\n');
}
const invalid = message => { throw Object.assign(new Error(message), { statusCode: 400 }); };
export function collectionSearchFilter(query = {}) {
  const filter = {};
  if (query.search) {
    if (typeof query.search !== 'string' || query.search.length > 120) invalid('Customer search must be at most 120 characters.');
    const pattern = literalPattern(query.search.trim());
    if (pattern) filter.$or = ['customerName', 'customerId', 'collectionRequest.phone'].map(key => ({ [key]: { $regex: pattern, $options: 'i' } }));
  }
  for (const key of ['dateFrom', 'dateTo']) if (query[key] && !isDateKey(query[key])) invalid('Choose valid collection dates.');
  if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo) invalid('End date must be on or after start date.');
  if (query.dateFrom || query.dateTo) {
    filter.scheduledTime = {};
    if (query.dateFrom) filter.scheduledTime.$gte = businessDayStart(query.dateFrom);
    if (query.dateTo) filter.scheduledTime.$lt = businessDayStart(addDaysToDateKey(query.dateTo, 1));
  }
  return filter;
}
function evidenceFilter(evidence) {
  if (!evidence) return null;
  if (evidence === 'photo') return { $or: ['collectionDetails.collectedPhotoUrl', 'proof.photoUrl', 'proof.images']
    .map(field => ({ [field]: { $regex: '^(https://|/uploads/)' } })) };
  if (evidence === 'qr') return { $or: [
    { 'proof.bagAcquisitions.method': 'qr' }, { 'collectionDetails.syncReview.bagAcquisitions.method': 'qr' },
  ] };
  if (evidence === 'unknown') return { $nor: [{
    'collectionDetails.noBagsAvailable': true, 'collectionDetails.syncReview.eventId': null, status: { $ne: 'cancelled' },
  }], 'collectionDetails.reportedQuantity': null, $or: [
    { 'collectionDetails.syncReview.eventId': null }, { 'collectionDetails.syncReview.reportedQuantity': null },
  ] };
  invalid('Choose a valid evidence filter.');
}

function serviceDayAssignmentFilter() {
  return { $or: [
    { driver: { $ne: null } },
    { $expr: { $in: [{ $dateToString: { date: '$scheduledTime', format: '%Y-%m-%d', timezone: 'Asia/Dubai', onNull: null } },
      { $ifNull: ['$collectionRequest.assignedServiceDates', []] }] } },
    { 'timeline.oldValues.driver.id': { $exists: true }, 'timeline.oldValues.scheduledTime': { $exists: false } },
  ] };
}

export function collectionListFilter(query = {}) {
  const view = query.view || 'open';
  const pickupFilter = pickupViewFilter(view);
  if (!pickupFilter && !['open', 'history', 'all', 'archived'].includes(view)) invalid('Choose Open, History, All or Archived collections.');
  const filter = { type: 'Collection', ...collectionSearchFilter(query) };
  if (view !== 'completed') filter['collectionArchive.archivedAt'] = view === 'archived' ? { $ne: null } : null;
  if (view === 'completed') filter.$and = [serviceDayAssignmentFilter()];

  const evidence = evidenceFilter(query.evidence);
  if (evidence) (filter.$and ||= []).push(evidence);
  if (pickupFilter) Object.assign(filter, pickupFilter);
  else if (!['all', 'archived'].includes(view)) filter.status = { $in: view === 'open' ? openCollectionStatuses : collectionHistoryStatuses };
  if (query.addedBy) {
    if (typeof query.addedBy !== 'string' || !/^[a-f\d]{24}$/i.test(query.addedBy)) invalid('Choose a valid person.');
    filter['collectionRequest.recordedBy'] = query.addedBy;
  }
  if (query.driver === 'unassigned') filter.driver = null;
  else if (query.driver) {
    if (typeof query.driver !== 'string' || !/^[a-f\d]{24}$/i.test(query.driver)) invalid('Choose a valid driver.');
    filter.driver = query.driver;
  }
  return filter;
}
export const collectionCountViews = ['all', 'booked', 'to_assign', 'in_progress', 'not_collected', 'completed', 'follow_up', 'no_bags', 'cancelled'];

export function collectionCountFacets(view) {
  const views = new Set([...collectionCountViews, view]);
  const facets = Object.fromEntries([...views].map(key => [key, [
    { $match: collectionListFilter({ view: key }) }, { $count: 'count' },
  ]]));
  facets.assigned = [{ $match: serviceDayAssignmentFilter() }, { $count: 'count' }];
  facets.awaitingFollowUp = [{ $match: { 'collectionArchive.archivedAt': null, 'collectionRequest.followUpId': null,
    status: { $ne: 'cancelled' }, $or: [{ 'collectionDetails.noBagsAvailable': true },
      { 'collectionDetails.partialReturn': true }, { 'collectionDetails.syncReview.eventId': { $ne: null } }] } }, { $count: 'count' }];
  return facets;
}

export function collectionDuplicateFilter(data) {
  const day = toBusinessDateKey(data.scheduledTime);
  const name = String(data.customerName || '').trim();
  const matches = name ? [{ customerName: { $regex: `^${literalPattern(name).replace(/\s+/g, '\\s+')}\\s*$`, $options: 'i' } }] : [];
  if (data.customerId && data.collectionRequest.customerSource !== 'manual') matches.push({ customerId: data.customerId });
  if (data.collectionRequest.phone) matches.push({ 'collectionRequest.phone': data.collectionRequest.phone });
  return { type: 'Collection', status: { $in: openCollectionStatuses }, scheduledTime: { $gte: businessDayStart(day), $lt: businessDayStart(addDaysToDateKey(day, 1)) }, $or: matches.length ? matches : [{ _id: { $exists: false } }] };
}

export function buildRefundAssignment(record, input, owner, actor, now = new Date()) {
  if (!['super_admin', 'admin', 'manager'].includes(actor?.role)) invalid('Management access is required.');
  if (!Number.isInteger(input.version) || input.version !== (record.collectionRefund?.version || 0)) throw Object.assign(new Error('This refund changed. Refresh before updating it.'), { statusCode: 409 });
  if (record.collectionRefund?.status === 'refunded') invalid('A completed refund cannot be reassigned.');
  if (!owner) invalid('Choose an active refund owner.');
  if (input.dueDate && !isDateKey(input.dueDate)) invalid('Choose a valid follow-up date.');
  if (typeof input.eventId !== 'string' || !/^[a-zA-Z0-9:_-]{8,180}$/.test(input.eventId)) invalid('A valid update ID is required.');
  const ownerName = [owner.profile?.firstName, owner.profile?.lastName].filter(Boolean).join(' ') || owner.email;
  const actorName = [actor.profile?.firstName, actor.profile?.lastName].filter(Boolean).join(' ') || actor.email;
  return { $set: { 'collectionRefund.owner': owner._id, 'collectionRefund.ownerName': ownerName, 'collectionRefund.dueDate': input.dueDate || null }, $inc: { 'collectionRefund.version': 1 }, $push: { 'collectionRefund.assignmentHistory': { eventId: input.eventId, owner: owner._id, ownerName, dueDate: input.dueDate || null, actor: actor._id, actorName, timestamp: now } } };
}
