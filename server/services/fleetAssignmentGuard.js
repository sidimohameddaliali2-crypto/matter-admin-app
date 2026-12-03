import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { fleetChanged, fleetError, fleetUnavailable } from './fleetDispatch.js';

const guardId = 'assignment-writers';
const guardCollection = () => mongoose.connection.db.collection('fleet_assignment_guards');

export async function initializeFleetAssignmentGuard() {
  // Creates the guard without needing a schema change or a production backfill.
  try {
    await guardCollection().updateOne({ _id: guardId }, { $setOnInsert: { version: 0 } }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
}

export async function lockFleetAssignments(session) {
  if (!session?.inTransaction()) throw fleetUnavailable();
  // Write before reading ownership so concurrent transactions use fresh state.
  const result = await guardCollection().updateOne({ _id: guardId }, { $inc: { version: 1 } }, { session });
  if (result.matchedCount !== 1) throw fleetUnavailable();
}

export async function withFleetAssignmentWrite(write) {
  try {
    await initializeFleetAssignmentGuard();
    let result;
    await mongoose.connection.transaction(async session => {
      await lockFleetAssignments(session);
      result = await write(session);
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
    return result;
  } catch (error) {
    if ([20, 112, 251, 263].includes(error.code) || error.hasErrorLabel?.('UnknownTransactionCommitResult')
        || error.hasErrorLabel?.('TransientTransactionError')) throw fleetUnavailable();
    throw error;
  }
}

export async function saveTrackerAssignment({ operationId, actorId, input }, write) {
  if (operationId != null && (typeof operationId !== 'string' || !/^[a-z0-9-]{8,96}$/i.test(operationId))) {
    throw fleetError(400, 'Invalid tracker assignment operation.');
  }
  const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const id = operationId == null ? null : 'tracker:' + digest([actorId, operationId]);
  const fingerprint = id && digest(input);
  return withFleetAssignmentWrite(async session => {
    if (id) {
      const existing = await guardCollection().findOne({ _id: id }, { session });
      if (existing) {
        if (existing.fingerprint !== fingerprint) throw fleetChanged();
        return { result: existing.result, replayed: true };
      }
    }
    const result = await write(session);
    if (id) await guardCollection().insertOne({ _id: id, fingerprint, result, recordedAt: new Date() }, { session });
    return { result, replayed: false };
  });
}
