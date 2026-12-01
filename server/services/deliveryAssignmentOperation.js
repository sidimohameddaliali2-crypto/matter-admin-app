import { createHash } from 'node:crypto';
import Delivery from '../models/Delivery.js';
import { deliveryHistoryError, withDeliveryHistoryTransaction } from './deliveryHistory.js';

export async function withAssignmentReceipt(operationId, request, write, savedOutcome) {
  if (!request) return withDeliveryHistoryTransaction(write);

  const fingerprint = createHash('sha256').update(JSON.stringify(request)).digest('hex');
  const receipts = Delivery.db.collection('deliveryassignmentoperations');
  const run = () => withDeliveryHistoryTransaction(async (session, enqueue) => {
    const receipt = await receipts.findOne({ _id: operationId }, { session });
    if (receipt) {
      if (receipt.fingerprint !== fingerprint) {
        throw deliveryHistoryError(409, 'Operation ID was already used for a different assignment');
      }
      return { ...receipt.outcome, ...(receipt.deliveryIds && { deliveryIds: receipt.deliveryIds }), replayed: true };
    }

    const result = await write(session, enqueue);
    const outcome = savedOutcome(result);
    await receipts.insertOne({
      _id: operationId,
      fingerprint,
      outcome,
      recordedAt: new Date(),
    }, { session });
    return { ...outcome, ...result };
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

export async function runDeliveryAssignment(operationId, request, write) {
  const result = await withAssignmentReceipt(operationId, request, write, result => ({
    deliveryIds: result.updatedDeliveries.map(delivery => delivery._id),
    selectedCount: result.selectedCount ?? result.updatedDeliveries.length,
    driverName: result.driverName,
  }));
  if (!request) return result;

  // Delivery documents are a current display projection. The smaller saved
  // outcome stays available even if a delivery is reassigned or removed.
  const assignment = {
    operationId, driverId: request.driverId ?? null, driverName: result.driverName ?? null,
    deliveryIds: result.deliveryIds, selectedCount: result.selectedCount ?? result.deliveryIds.length,
  };
  if (!result.replayed) return { ...result, assignment };
  const updatedDeliveries = await Delivery.find({ _id: { $in: result.deliveryIds } });
  return { ...result, assignment, updatedDeliveries, changedDeliveries: [] };
}
