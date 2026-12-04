import { matterImportJobs } from '../services/matterImportJobService.js';
import { addDaysToDateKey, businessDayStart, toBusinessDateKey } from '../utils/businessDate.js';

export function dueMatterReviews(now = new Date()) {
  const today = toBusinessDateKey(now);
  const midnight = +businessDayStart(today);
  return [9, 20].filter(hour => +now >= midnight + hour * 3600000).map(hour => ({
    date: addDaysToDateKey(today, 1), scheduleKey: `matter-review:${today}:${hour}`,
  }));
}

// Persist each slot before considering it queued. Unique keys deduplicate PM2/restart catch-up.
export function createMatterReviewScheduler({ enqueue = (...args) => matterImportJobs.enqueue(...args), clock = () => new Date() } = {}) {
  const saved = new Set();
  let busy = false;
  return async function tick() {
    if (busy) return;
    busy = true;
    try {
      const today = toBusinessDateKey(clock());
      for (const key of saved) if (!key.includes(`:${today}:`)) saved.delete(key);
      for (const slot of dueMatterReviews(clock())) {
        if (saved.has(slot.scheduleKey)) continue;
        await enqueue(slot.date, undefined, { kind: 'review', scope: 'date', scheduleKey: slot.scheduleKey });
        saved.add(slot.scheduleKey);
      }
    } finally { busy = false; }
  };
}

export function startMatterDeliveryReviewsJob() {
  if (process.env.MATTER_DELIVERY_REVIEWS_ENABLED === '0' || !process.env.MATTER_API_BASE_URL || !process.env.MATTER_API_TOKEN) return;
  const tick = createMatterReviewScheduler();
  const run = () => tick().catch(() => console.error('[MatterReview] Could not queue review; will retry the same service date.'));
  run();
  const timer = setInterval(run, 60000);
  timer.unref();
  return timer;
}
