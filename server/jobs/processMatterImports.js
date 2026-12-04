import mongoose from 'mongoose';
import { matterImportJobs } from '../services/matterImportJobService.js';

export function startMatterImportWorker() {
  const tick = () => {
    if (mongoose.connection.readyState !== 1) return;
    matterImportJobs.tick().catch(() => console.error('[MatterImportWorker] Job queue unavailable; will retry.'));
  };
  tick();
  const timer = setInterval(tick, 5000);
  timer.unref();
  return timer;
}
