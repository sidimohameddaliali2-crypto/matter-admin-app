import mongoose from 'mongoose';
import Customer from '../models/Customer.js';
import { MATCH_PROJECTION } from './customerMatchService.js';


export class LinkTargetNotFoundError extends Error {
  constructor(customerId) {
    super(`Customer "${customerId}" not found`);
    this.name = 'LinkTargetNotFoundError';
  }
}

const LOCK_COLLECTION = 'subscriptionlinklocks';

const isTransactionUnsupported = (err) =>
  err?.code === 20 ||
  err?.codeName === 'IllegalOperation' ||
  /Transaction numbers are only allowed|replica set|transactions are not supported/i.test(String(err?.message || ''));

async function ensureLockDoc(subId) {
  try {
    await Customer.db.collection(LOCK_COLLECTION).updateOne({ _id: subId }, { $setOnInsert: { version: 0 } }, { upsert: true });
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }
}

async function runTransactional(subId, customerId) {
  await ensureLockDoc(subId);
  const session = await mongoose.startSession();
  try {
    let customer = null;
    await session.withTransaction(async () => {
      await Customer.db.collection(LOCK_COLLECTION).updateOne({ _id: subId }, { $inc: { version: 1 } }, { session });
      await Customer.updateMany(
        { matterSubscriptionId: subId, customerId: { $ne: customerId } },
        { $set: { matterSubscriptionId: null } },
        { session }
      );
      customer = await Customer.findOneAndUpdate(
        { customerId },
        { $set: { matterSubscriptionId: subId } },
        { new: true, session }
      ).select(MATCH_PROJECTION);
      if (!customer) throw new LinkTargetNotFoundError(customerId);
    });
    return customer;
  } finally {
    await session.endSession();
  }
}

async function runCompensating(subId, customerId) {
  const previousOwners = await Customer.find({ matterSubscriptionId: subId, customerId: { $ne: customerId } })
    .select('_id')
    .lean();
  const previousIds = previousOwners.map((c) => c._id);
  if (previousIds.length > 0) {
    await Customer.updateMany({ _id: { $in: previousIds } }, { $set: { matterSubscriptionId: null } });
  }
  try {
    const customer = await Customer.findOneAndUpdate(
      { customerId },
      { $set: { matterSubscriptionId: subId } },
      { new: true }
    ).select(MATCH_PROJECTION);
    if (!customer) throw new LinkTargetNotFoundError(customerId);
    return customer;
  } catch (err) {
    if (previousIds.length > 0) {
      await Customer.updateMany({ _id: { $in: previousIds } }, { $set: { matterSubscriptionId: subId } })
        .catch((restoreErr) => console.error('Failed to restore previous subscription owner:', restoreErr.message));
    }
    throw err;
  }
}

export async function relinkSubscription({ subId, customerId }) {
  const target = await Customer.findOne({ customerId }).select('_id');
  if (!target) throw new LinkTargetNotFoundError(customerId);

  try {
    return await runTransactional(subId, customerId);
  } catch (err) {
    if (!isTransactionUnsupported(err)) throw err;
    return runCompensating(subId, customerId);
  }
}
