import crypto from 'node:crypto';
import MatterImportJob from '../models/MatterImportJob.js';
import TrackerSyncLease from '../models/TrackerSyncLease.js';
import { importMatterDeliveriesForDate } from './matterDeliveryImportService.js';
import { reviewMatterDeliveries } from './matterDeliveryReviewService.js';

const LEASE_MS = 2 * 60 * 1000;
const LOCK = 'matter-delivery-import-worker';
export function publicImportJob(job) {
  if (!job) return null;
  const { _id, date, kind, scope, status, progress, result, message, createdAt, startedAt, finishedAt } = job;
  return { id: String(_id), date, kind, scope, status, progress, result, message, createdAt, startedAt, finishedAt };
}

export function createMatterImportJobs({ Job = MatterImportJob, Lease = TrackerSyncLease,
  runImport = importMatterDeliveriesForDate, runReview = reviewMatterDeliveries, clock = () => new Date() } = {}) {
  let working = false;
  const recover = async () => {
    await Job.updateMany({ status: 'running', leaseUntil: { $lte: clock() } }, {
      $set: { status: 'failed', finishedAt: clock(), message: 'Import worker was interrupted. Review the saved progress and retry; existing deliveries will be checked.' },
      $unset: { activeKey: 1, owner: 1, leaseUntil: 1 }
    });
  };
  return {
    async enqueue(date, requestedBy, { scope = 'date', kind = 'import', scheduleKey } = {}) {
      if (!['date', 'all_future'].includes(scope) || !['import', 'review'].includes(kind)) throw new Error('Invalid import scope or kind');
      if (kind === 'review' && !scheduleKey) throw new Error('Scheduled reviews require a durable slot key');
      const activeKey = kind === 'review' ? `review:${date}:${scheduleKey}` : scope === 'all_future' ? 'all_future' : date;
      await Job.init();
      if (scope === 'all_future') await Job.collection.createIndex({ scope: 1, createdAt: -1 });
      if (scheduleKey) await Job.collection.createIndex({ scheduleKey: 1 }, { unique: true, sparse: true });
      try { return publicImportJob((await Job.create({ date, kind, scope, ...(scheduleKey && { scheduleKey }), activeKey, status: 'queued', requestedBy,
        progress: { phase: 'queued', completed: 0, total: 0 } })).toObject()); }
      catch (error) {
        if (error.code !== 11000) throw error;
        const existing = await Job.findOne(scheduleKey ? { scheduleKey } : { activeKey }).lean();
        if (!existing) throw error;
        return publicImportJob(existing);
      }
    },
    async latest(date, { scope = 'date' } = {}) {
      return publicImportJob(await Job.findOne(scope === 'all_future' ? { scope, kind: { $ne: 'review' } }
        : { date, scope: { $ne: 'all_future' }, kind: { $ne: 'review' } }).sort({ createdAt: -1 }).lean());
    },
    async get(id) { return publicImportJob(await Job.findById(id).lean()); },
    async tick({ io } = {}) {
      if (working) return;
      working = true;
      const owner = crypto.randomUUID();
      let acquired = false;
      let job;
      let heartbeat;
      let lost = false;
      const interrupted = () => Object.assign(new Error('Import ownership lost'), { code: 'MATTER_IMPORT_INTERRUPTED' });
      const guard = async () => {
        if (lost) throw interrupted();
        const lease = await Lease.updateOne({ _id: LOCK, owner, expiresAt: { $gt: clock() } },
          { $set: { expiresAt: new Date(+clock() + LEASE_MS) } });
        if (lease.matchedCount !== 1) { lost = true; throw interrupted(); }
        const saved = await Job.updateOne({ _id: job._id, owner, status: 'running' },
          { $set: { leaseUntil: new Date(+clock() + LEASE_MS) } });
        if (saved.matchedCount !== 1) { lost = true; throw interrupted(); }
      };
      try {
        const actionableJob = await Job.exists({ $or: [
          { status: 'queued' },
          { status: 'running', leaseUntil: { $lte: clock() } },
        ] });
        if (!actionableJob) return;
        let lease;
        try { lease = await Lease.findOneAndUpdate({ _id: LOCK, expiresAt: { $lte: clock() } },
          { $set: { owner, expiresAt: new Date(+clock() + LEASE_MS) } }, { upsert: true, new: true }); }
        catch (error) { if (error.code === 11000) return; throw error; }
        if (lease?.owner !== owner) return;
        acquired = true;
        await recover();
        job = await Job.findOneAndUpdate({ status: 'queued' }, { $set: { status: 'running', owner,
          startedAt: clock(), leaseUntil: new Date(+clock() + LEASE_MS), progress: { phase: 'listing', completed: 0, total: 0 } } },
        { sort: { createdAt: 1 }, new: true }).lean();
        if (!job) return;
        heartbeat = setInterval(() => { guard().catch(() => { lost = true; }); }, 15000);
        heartbeat.unref?.();
        let progressQueue = Promise.resolve();
        const onProgress = progress => {
          if (progress.phase === 'checking' && progress.completed % 10 !== 0 && progress.completed !== progress.total) return progressQueue;
          progressQueue = progressQueue.then(async () => {
            await guard();
            const saved = await Job.updateOne({ _id: job._id, owner, status: 'running' }, { $set: { progress } });
            if (saved.matchedCount !== 1) { lost = true; throw interrupted(); }
          });
          return progressQueue;
        };
        const run = job.kind === 'review' ? runReview : runImport;
        const result = await run(job.date, { onProgress, assertActive: guard, scope: job.scope || 'date', clock, io });
        await guard();
        await Job.updateOne({ _id: job._id, owner, status: 'running' }, {
          $set: { status: result.complete === false ? 'incomplete' : 'completed', result, finishedAt: clock(),
            progress: { phase: 'finished', completed: result.total, total: result.total },
            message: result.complete === false ? 'Import incomplete. Review the failures before retrying.' : 'Import finished.' },
          $unset: { activeKey: 1, owner: 1, leaseUntil: 1 }
        });
      } catch (error) {
        if (job && !lost) await Job.updateOne({ _id: job._id, owner, status: 'running' }, {
          $set: { status: 'failed', finishedAt: clock(), message: 'Import failed. Review saved progress and retry. If it repeats, contact an administrator.' },
          $unset: { activeKey: 1, owner: 1, leaseUntil: 1 }
        });
        if (!job) throw error;
      } finally {
        clearInterval(heartbeat);
        try { if (acquired) await Lease.deleteOne({ _id: LOCK, owner }); }
        finally { working = false; }
      }
    }
  };
}

export const matterImportJobs = createMatterImportJobs();
