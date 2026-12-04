export function resolveMatterDeliveryAddress(addresses) {
  const list = Array.isArray(addresses) ? addresses : [];
  const current = list.filter((address) => address?.current_delivery_address === true);
  if (current.length === 1) return { status: 'resolved', reason: 'current', address: current[0] };
  if (current.length > 1) return { status: 'unresolved', reason: 'multiple-current-addresses', address: null };
  const active = list.filter((address) => address?.status === 'active');
  if (active.length === 1) return { status: 'resolved', reason: 'single-active-address', address: active[0] };
  return { status: 'unresolved', reason: active.length ? 'multiple-active-addresses' : 'no-active-address', address: null };
}

// The subscription-level address/window describe the route day, not an arbitrary booking.
export function resolveMatterDeliveryForDate(subscription, date) {
  const entries = (subscription?.delivery_schedule || []).filter(row => String(row?.date).slice(0, 10) === date);
  const entry = entries.length === 1 ? entries[0] : null;
  const unresolved = reason => ({ status: 'unresolved', reason, address: null, window: null, entry });
  if (!entry) return unresolved(entries.length ? 'duplicate-service-date' : 'missing-service-date');
  if (!['active', 'paused'].includes(entry.status)) return unresolved('unknown-service-status');
  if (entry.address_id == null) return unresolved('missing-dated-address');
  const addresses = (subscription.customer_addresses || []).filter(address => String(address.id) === String(entry.address_id));
  if (addresses.length !== 1) return unresolved(addresses.length ? 'duplicate-address-id' : 'dated-address-not-found');
  // Deleted addresses are valid when the provider explicitly references them on this date.
  return { status: 'resolved', reason: 'dated-schedule', address: addresses[0],
    window: entry.delivery_window?.timezone === 'Asia/Dubai' ? entry.delivery_window : null, entry };
}

export function hasMatterCompletionEvidence(delivery) {
  return Boolean(delivery.deliveredTime || delivery.completedAt || delivery.proof?.receivedAt || delivery.proof?.timestamp
    || delivery.proof?.photoCapturedAt || delivery.proof?.photoUrl || delivery.proof?.images?.length);
}

export function isValidMatterPin(pin) {
  return Number.isFinite(pin?.lat) && Number.isFinite(pin?.lng) && Math.abs(pin.lat) <= 90 && Math.abs(pin.lng) <= 180;
}

export function unrecordedMatterEvidenceFilter() {
  return { deliveredTime: null, completedAt: null, 'proof.receivedAt': null, 'proof.timestamp': null,
    'proof.photoCapturedAt': null, 'proof.photoUrl': { $in: [null, ''] }, 'proof.images.0': { $exists: false } };
}

export function matterMealContract(subscription) {
  const count = subscription?.plan?.meal_frequency;
  const snacks = subscription?.snacks_per_day;
  return {
    source: 'matter', subscriptionId: subscription?.subscription_id == null ? null : String(subscription.subscription_id),
    mealsPerDay: Number.isInteger(count) && count > 0 ? count : null,
    snacksPerDay: Number.isInteger(snacks) && snacks >= 0 ? snacks : null,
    breakfastIncluded: typeof subscription?.breakfast_included === 'boolean' ? subscription.breakfast_included : null,
    planName: subscription?.plan?.name ?? null,
    units: String(subscription?.plan?.name || '').trim().toLowerCase() === 'matter core' ? 'food-weight-grams' : 'nutrient-grams',
    effectiveState: 'current-snapshot-only',
  };
}

export function matterDoubleDeliveryDates(subscription) {
  if (!Array.isArray(subscription?.delivery_schedule)) return null;
  const active = subscription.delivery_schedule.filter(row => row.status === 'active');
  if (!active.every(row => typeof row.is_double === 'boolean' || [1, 2].includes(row.food_days))) return null;
  return active.filter(row => row.food_days === 2 || (row.food_days !== 1 && row.is_double === true))
    .map(row => String(row.date).slice(0, 10)).sort();
}

export function matterWeekendEnabled(subscription, fallback = false) {
  if (!Array.isArray(subscription?.delivery_schedule)) return !!fallback;
  return subscription.delivery_schedule.some((entry) => {
    if (!['active', 'paused'].includes(entry.status)) return false;
    const weekday = new Date(`${String(entry.date).slice(0, 10)}T00:00:00Z`).getUTCDay();
    return weekday === 0 || weekday === 6;
  });
}
