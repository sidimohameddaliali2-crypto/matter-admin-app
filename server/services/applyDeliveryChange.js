import Delivery from '../models/Delivery.js';
import DeliveryChange from '../models/DeliveryChange.js';
import { detectAreaFromAddress } from '../config/areas.js';
import { getBusinessDayBounds, setBusinessTimeOfDay } from '../utils/businessDate.js';
import {
  deliveryHistoryError, deliveryRelationId, editableDeliveryFields, recordDeliveryHistoryReporting,
  updateDeliveryWithHistory, withDeliveryHistoryTransaction,
} from './deliveryHistory.js';

export function deliveryChangeFields(delivery, changes, { alwaysDetectZone = false } = {}) {
  const raw = changes instanceof Map ? Object.fromEntries(changes) : changes;
  const fields = editableDeliveryFields(raw);
  if (typeof fields.location === 'string' && !fields.address) fields.address = fields.location;
  delete fields.location;
  if (Object.hasOwn(fields, 'scheduledTime')) {
    // Time-of-day amendments stay on the delivery's Dubai business date.
    fields.scheduledTime = setBusinessTimeOfDay(delivery.scheduledTime, fields.scheduledTime);
  }
  if (fields.address && (alwaysDetectZone || fields.zone === undefined)) {
    fields.zone = detectAreaFromAddress(fields.address, delivery.zone, {
      company: fields.company || delivery.company || '',
    });
  }
  return fields;
}

export async function saveDeliveryChangeInSession(change, deliveries, { session, enqueue, actor, alwaysDetectZone }) {
  const at = new Date();
  const ids = deliveries.map(delivery => delivery._id);
  const updatedDeliveries = [];
  const values = {};
  for (const delivery of deliveries) {
    const fields = deliveryChangeFields(delivery, change.changes, { alwaysDetectZone });
    if (!Object.keys(fields).length) throw deliveryHistoryError(400, 'No editable delivery fields provided');
    const updated = await updateDeliveryWithHistory(delivery, fields, {
      session, actor, kind: 'delivery_change_applied', at, operationId: `change:${change._id}`,
      changeId: change._id, recordNoOp: true,
    });
    values[String(delivery._id)] = { oldValues: updated.oldValues, newValues: updated.newValues };
    updatedDeliveries.push(updated.delivery);
  }
  if (ids.length) {
    change.status = 'applied';
    change.appliedAt = at;
    change.appliedToDelivery = ids[0];
    change.appliedOrderIds = ids;
    change.appliedValues = values;
  }
  await change.save({ session });
  await recordDeliveryHistoryReporting(session, enqueue, ids);
  return { change, updatedDeliveries };
}

export async function applyStoredDeliveryChange(changeId, { actor, deliveryId, alwaysDetectZone, allowAppliedReplay = false } = {}) {
  const result = await withDeliveryHistoryTransaction(async (session, enqueue) => {
    const change = await DeliveryChange.findById(changeId).select('+appliedOrderIds').session(session);
    if (!change) throw deliveryHistoryError(404, 'Change not found');
    const linkedIds = [change.appliedToDelivery, ...(change.appliedOrderIds || [])]
      .map(deliveryRelationId).filter(Boolean);
    if (change.status === 'applied' && linkedIds.length) {
      if (deliveryId && !linkedIds.includes(deliveryRelationId(deliveryId))) {
        throw deliveryHistoryError(409, 'Change is already linked to another delivery');
      }
      if (!deliveryId && !allowAppliedReplay) throw deliveryHistoryError(400, 'Changes already applied');
      const delivery = await Delivery.findById(deliveryId || linkedIds[0]).session(session);
      if (actor?.role === 'driver' && (!delivery || deliveryRelationId(actor) !== deliveryRelationId(delivery.driver))) {
        throw deliveryHistoryError(403, 'Access denied');
      }
      return { change, updatedDeliveries: delivery ? [delivery] : [], replayed: true };
    }
    if (change.status !== 'pending' && !(change.status === 'applied' && deliveryId)) {
      throw deliveryHistoryError(400, 'Change is not pending');
    }

    const { startOfDay, endOfDayExclusive } = getBusinessDayBounds(change.scheduledDate);
    const delivery = await Delivery.findOne({
      ...(deliveryId ? { _id: deliveryId } : {}),
      customerId: change.customerId,
      scheduledTime: { $gte: startOfDay, $lt: endOfDayExclusive },
    }).sort({ scheduledTime: 1, _id: 1 }).session(session);
    if (!delivery) throw deliveryHistoryError(404, 'No delivery found for this date');
    if (actor?.role === 'driver' && deliveryRelationId(actor) !== deliveryRelationId(delivery.driver)) {
      throw deliveryHistoryError(403, 'Access denied');
    }
    return saveDeliveryChangeInSession(change, [delivery], { session, enqueue, actor, alwaysDetectZone });
  });
  result.change.$session(null);
  for (const delivery of result.updatedDeliveries) delivery.$session(null);
  return result;
}
