import { createHash } from 'node:crypto';
import Delivery from '../models/Delivery.js';
import { deliveryHistoryError, withDeliveryHistoryTransaction } from './deliveryHistory.js';

export async function runDeliveryAssignment(operationId, request, write) {
  if (!request) return withDeliveryHistoryTransaction(write);

  const fingerprint = createHash('sha256').update(JSON.stringify(request)).digest('hex');
  const receipts = Delivery.db.collection('deliveryassignmentoperations');
  const run = () => withDeliveryHistoryTransaction(async (session, enqueue) => {
    const receipt = await receipts.findOne({ _id: operationId }, { session });
    if (receipt) {
      if (receipt.fingerprint !== fingerprint) {
        throw deliveryHistoryError(409, 'Operation ID was already used for a different assignment');
      }
      const updatedDeliveries = await Delivery.find({ _id: { $in: receipt.deliveryIds } }).session(session);
      return { ...receipt.outcome, updatedDeliveries, changedDeliveries: [], replayed: true };
    }

    const result = await write(session, enqueue);
    const { driverName, selectedCount } = result;
    await receipts.insertOne({
      _id: operationId,
      fingerprint,
      deliveryIds: result.updatedDeliveries.map(delivery => delivery._id),
      outcome: { driverName, selectedCount },
      recordedAt: new Date(),
    }, { session });
    return result;
  });

  try {
    return await run();
  } catch (error) {
    // A simultaneous request can claim the same key on different documents.
    // The losing transaction rolls back before reading the committed receipt.
    if (error.code === 11000 && error.keyValue?._id === operationId) return run();
    throw error;
  }
}
