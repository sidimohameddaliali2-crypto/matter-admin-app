import { refundError } from './collectionRefund.js';
import { noBagAttemptDate, pickupOutcome } from './collectionPickup.js';
import { collectionScheduledTime, isUsualCollectionDay } from './collectionRequest.js';
import { isDateKey } from '../utils/businessDate.js';

export function existingFollowUp(record, input, actor) {
  const event = record.timeline?.find(entry => entry.operationId === input.eventId);
  if (event) {
    const values = event.newValues || {};
    if (event.status === 'collection_follow_up_scheduled' && String(event.actor?.id) === String(actor._id)
        && values.driverId === input.driverId && values.collectionDate === input.collectionDate
        && values.reason === (input.reason || '').trim() && record.collectionRequest?.followUpId
        && String(record.collectionRequest.followUpId) === String(values.followUpId)) return values.followUpId;
    throw refundError('This operation ID was used for a different update.', 409);
  }
  if (record.collectionRequest?.followUpId) throw refundError('A follow-up is already scheduled for this attempt. Refresh its history.', 409);
  return null;
}

export function followUpRequest(record, input, actor, customer, now = new Date()) {
  if (record.type !== 'Collection' || record.collectionArchive?.archivedAt || pickupOutcome(record) !== 'no_bags') {
    throw refundError('Only an unarchived no-bag attempt can have a follow-up.', 409);
  }
  if (!input.expectedUpdatedAt || Date.parse(input.expectedUpdatedAt) !== new Date(record.updatedAt).getTime()) {
    throw refundError('The attempt changed. Refresh before scheduling a follow-up.', 409);
  }
  const attemptDate = noBagAttemptDate(record);
  if (isDateKey(input.collectionDate) && !isUsualCollectionDay(input.collectionDate)) throw refundError('Follow-up pickups go on a Tuesday, Friday or Saturday. Use Add collection for an extra pickup day.');
  const scheduledTime = collectionScheduledTime(input.collectionDate, now);
  if (!isDateKey(attemptDate) || input.collectionDate <= attemptDate) throw refundError('Choose a follow-up service day after the original attempt.');
  const request = record.collectionRequest || {};
  const directory = customer?.customerId === record.customerId && request.customerSource === 'internal' ? customer : null;
  const priorAddress = record.address?.trim();
  const address = priorAddress || directory?.address?.trim();
  if (!address) throw refundError('This attempt has no collection address. Confirm the customer address before scheduling.', 409);
  return {
    type: 'Collection', taskType: 'Bag Collection', status: 'assigned', company: record.company || 'Matter',
    customerId: record.customerId, customerName: record.customerName, matterCustomerId: record.matterCustomerId,
    address, ...(priorAddress && { addressId: record.addressId, addressDetails: record.addressDetails,
      gpsLocation: record.gpsLocation, zone: record.zone }),
    scheduledTime, driver: input.driverId,
    notes: record.notes, customerPhone: record.customerPhone || directory?.phone,
    collectionRequest: {
      previousAttemptId: record._id, cohortTracked: true, assignedServiceDates: [input.collectionDate],
      customerSource: request.customerSource, phone: request.phone || record.customerPhone || directory?.phone,
      refundRequestedAfterCollection: request.refundRequestedAfterCollection === true,
      recordedBy: actor._id, recordedAt: now,
    },
  };
}
