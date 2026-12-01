// The list and popup historically display completedAt first. Some older driver
// paths only set deliveredTime, and collections can use collectedAt instead.
function instant(value) {
  if (typeof value !== 'string' && typeof value !== 'number' && !(value instanceof Date)) return null;
  if (typeof value === 'string' && !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(value)) return null;
  // Interpret a legacy offset-free clock as Dubai local, regardless of viewer TZ.
  const input = typeof value === 'string' && !/(Z|[+-]\d\d:?\d\d)$/i.test(value)
    ? value.replace(' ', 'T') + '+04:00' : value;
  const ms = new Date(input).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function getActualDeliveryTime(delivery) {
  return instant(delivery.completedAt) ?? instant(delivery.deliveredTime)
    ?? instant(delivery.collectionDetails?.collectedAt);
}

export function deliveryWindow(delivery) {
  const end = instant(delivery.scheduledTime);
  const start = end === null ? null : end - 3 * 60 * 60 * 1000;
  const completed = getActualDeliveryTime(delivery);
  const recorded = instant(delivery.deliveredTime);
  const alternate = recorded !== null && completed !== recorded ? recorded : null;
  let status = 'unknown';
  let difference = 0;
  if (completed !== null && end !== null) {
    if (completed < start) {
      status = 'early';
      difference = start - completed;
    } else if (completed > end) {
      status = 'late';
      difference = completed - end;
    } else {
      status = 'on-time';
    }
  }
  return { start, end, completed, alternate, status, difference };
}

export function timingDuration(ms) {
  if (ms < 60000) return 'Less than 1 min';
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return minutes + ' min';
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? hours + ' h ' + minutes % 60 + ' min' : hours + ' h';
}

export function deliveryPhotoUrls(proof) {
  const images = Array.isArray(proof?.images) ? proof.images : [];
  return [...new Set([proof?.photoUrl, ...images].map(image => image?.url || image?.path || image?.secureUrl || image?.location || image)
    .filter(url => typeof url === 'string').map(url => url.trim())
    .filter(url => url && (!/^[a-z][a-z0-9+.-]*:/i.test(url) || /^https?:|^data:image\//i.test(url))))];
}
