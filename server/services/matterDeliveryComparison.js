import { hasMatterCompletionEvidence } from './matterSubscriptionContract.js';

export function compareMatterDelivery(delivery, proposed, { date, fetchedAt, addressResolution } = {}) {
  const conflicts = [];
  const fields = ['addressId', 'address', 'scheduledTime', 'zone', 'gpsLocation', 'addressDetails'];
  const normalized = (field, value) => {
    if (field === 'scheduledTime') return value ? new Date(value).toISOString() : null;
    if (field === 'gpsLocation') return value?.lat != null && value?.lng != null ? { lat: value.lat, lng: value.lng } : null;
    if (field === 'addressDetails') return Object.fromEntries(Object.keys(proposed.addressDetails || {}).sort().map((key) => [key, value?.[key] ?? null]));
    return value ?? null;
  };
  for (const field of fields) {
    const before = normalized(field, delivery[field]);
    const after = normalized(field, proposed[field]);
    if (JSON.stringify(before) !== JSON.stringify(after)) conflicts.push({ field, before, after, source: 'matter', disposition: 'review', reason: 'Review the date-specific proposal and internal overrides before applying.' });
  }
  return {
    deliveryId: String(delivery._id), subscriptionId: proposed.matterSubscriptionId,
    serviceDate: date, fetchedAt, source: 'matter', effectiveState: addressResolution?.reason === 'dated-schedule' && proposed.scheduledTime ? 'dated-schedule' : 'UNKNOWN',
    addressResolution, protected: !['pending', 'assigned'].includes(delivery.status) || hasMatterCompletionEvidence(delivery),
    action: 'review-only', conflicts,
  };
}
