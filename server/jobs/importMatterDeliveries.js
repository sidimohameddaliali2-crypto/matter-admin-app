import { traceJob } from '../observability/telemetry.js';
import { importMatterDeliveriesForDate } from '../services/matterDeliveryImportService.js';
import { matterImportJobs } from '../services/matterImportJobService.js';
import { createScheduledImportEnqueuer } from './matterImportEnqueueRetry.js';


const RUN_HOUR = parseInt(process.env.MATTER_IMPORT_RUN_HOUR || '6', 10);
const TIMEZONE_OFFSET_MINUTES = parseInt(process.env.LOCAL_TIMEZONE_OFFSET_MINUTES || '240', 10);
const IMPORT_ENABLED = process.env.MATTER_IMPORT_ENABLED === '1';

function tomorrowDateKey() {
  const nowLocal = new Date(Date.now() + TIMEZONE_OFFSET_MINUTES * 60 * 1000);
  const tomorrowLocal = new Date(nowLocal.getTime() + 24 * 60 * 60 * 1000);
  return tomorrowLocal.toISOString().slice(0, 10);
}

export async function runImportMatterDeliveriesOnce(dateKey = tomorrowDateKey()) {
  return traceJob('matter-delivery-import', async () => {
    try {
      const summary = await importMatterDeliveriesForDate(dateKey);
      console.log(
        `[MatterImport] ${dateKey}: ${summary.created} created, ${summary.alreadyExisted} already imported, ` +
        `${summary.alreadyHadOtherDelivery} already had a delivery from elsewhere, ` +
        `${summary.customersCreated} new customer(s), ${summary.discoveryFailed || 0} discovery failure(s), ${summary.writeFailed || 0} write failure(s) (of ${summary.total} subscriptions); complete=${summary.complete !== false}.`
      );
      if (summary.failed > 0) {
        console.error('[MatterImport] Failures:', JSON.stringify(summary.errors.slice(0, 10)));
      }
      return summary;
    } catch (err) {
      console.error('[MatterImport] Error:', err.message);
      throw err;
    }
  });
}

export function startImportMatterDeliveriesJob() {
  if (!IMPORT_ENABLED) {
    console.log('[MatterImport] Disabled (set MATTER_IMPORT_ENABLED=1 to turn the nightly import back on).');
    return;
  }

  const retryQueue = createScheduledImportEnqueuer({ enqueue: date => matterImportJobs.enqueue(date) });
  const queueTomorrow = () => retryQueue.queue(tomorrowDateKey());
  queueTomorrow();

  const now = new Date();
  const nowLocal = new Date(now.getTime() + TIMEZONE_OFFSET_MINUTES * 60 * 1000);
  const nextRun = new Date(nowLocal);
  nextRun.setHours(RUN_HOUR, 0, 0, 0);
  if (nowLocal >= nextRun) nextRun.setDate(nextRun.getDate() + 1);
  const msUntilNextRun = nextRun - nowLocal;

  let dailyTimer;
  const firstTimer = setTimeout(() => {
    queueTomorrow();
    dailyTimer = setInterval(queueTomorrow, 24 * 60 * 60 * 1000);
  }, msUntilNextRun);
  return () => { clearTimeout(firstTimer); clearInterval(dailyTimer); retryQueue.stop(); };
}
