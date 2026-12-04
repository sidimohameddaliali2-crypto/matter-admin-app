import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { guardCollectionEdit, guardCollectionProgress } from './collectionTransitionGuards.js';
import mongoose from 'mongoose';
import Delivery from '../models/Delivery.js';
import DeliveryChange from '../models/DeliveryChange.js';
import User, { effectivePermissions } from '../models/User.js';
import { buildChangeNote, CHANGE_TRACKED_FIELDS } from './deliveryChangeFlag.js';
import { fleetProofForReporting } from './fleetProofReceipt.js';
import { recordReportingDeliveryChanges, reportingCaptureEnabled, withReportingEvents } from './reportingOutbox.js';
import { isValidMatterPin } from './matterSubscriptionContract.js';

const editableFields = new Set([
  'customerName', 'customerId', 'customerPhone', 'company', 'otherCompany', 'type', 'taskType',
  'address', 'addressId', 'addressDetails', 'zone', 'scheduledTime', 'driver', 'status', 'notes',
  'gpsLocation', 'lat', 'lng', 'location', 'coordinates', 'latitude', 'longitude', 'mapsUrl',
]);
const eventFields = [...editableFields].filter(field =>
  !['lat', 'lng', 'location', 'coordinates', 'latitude', 'longitude', 'mapsUrl'].includes(field));
const mongoId = /^[0-9a-f]{24}$/i;

export function deliveryHistoryError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

export function editableDeliveryFields(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  return Object.fromEntries(Object.entries(input).filter(([key]) => editableFields.has(key)));
}

export function deliveryRelationId(value) {
  const id = typeof value?.toHexString === 'function' ? value.toHexString() : value?._id ?? value?.id ?? value;
  if (typeof id?.toHexString === 'function') return id.toHexString();
  return typeof id === 'string' && mongoId.test(id) ? id.toLowerCase() : null;
}

export function deliveryHistoryActor(user) {
  const id = deliveryRelationId(user);
  if (!id) return null;
  const profile = user?.profile || user;
  const name = user?.name || [profile?.firstName, profile?.lastName].filter(Boolean).join(' ');
  return { id, ...(name ? { name } : {}) };
}

function plainValue(value) {
  return value?.toObject ? value.toObject({ minimize: true }) : value;
}

export function deliveryFieldChanges(before, after) {
  const oldValues = {};
  const newValues = {};
  for (const field of eventFields) {
    const oldValue = field === 'driver' ? deliveryHistoryActor(before[field]) : plainValue(before[field]);
    const newValue = field === 'driver' ? deliveryHistoryActor(after[field]) : plainValue(after[field]);
    const unchanged = field === 'driver'
      ? oldValue?.id === newValue?.id
      : isDeepStrictEqual(oldValue ?? null, newValue ?? null);
    if (unchanged) continue;
    oldValues[field] = oldValue ?? null;
    newValues[field] = newValue ?? null;
  }
  return { oldValues, newValues };
}

export function assignmentHistoryKind(oldDriver, newDriver) {
  return newDriver ? (oldDriver ? 'driver_reassigned' : 'driver_assigned') : 'driver_unassigned';
}

export function deliveryOperationId(actor, scope, requestedKey) {
  if (requestedKey == null || requestedKey === '') return `${scope}:${randomUUID()}`;
  if (typeof requestedKey !== 'string' || requestedKey.length > 160 || !requestedKey.trim()) {
    throw deliveryHistoryError(400, 'Invalid delivery operation ID');
  }
  const digest = createHash('sha256').update(JSON.stringify([deliveryRelationId(actor), requestedKey])).digest('hex');
  return `${scope}:${digest}`;
}

export function cameraDeliveryOperationKey(proof) {
  const capturedAt = proof?.cameraBinding?.capturedAt;
  const photo = proof?.photoUrl || proof?.images?.[0];
  if (!capturedAt || typeof photo !== 'string' || !photo) return null;
  const digest = createHash('sha256').update(JSON.stringify([capturedAt, photo])).digest('hex');
  return `camera:${digest}`;
}

export function deliveryHistoryEvent(kind, { at = new Date(), actor, oldValues, newValues, operationId, notes, changeId, changedFields } = {}) {
  return {
    status: kind, timestamp: at, timestampMeaning: 'recorded_action',
    actor: deliveryHistoryActor(actor), oldValues, newValues, operationId, notes, changeId, changedFields,
  };
}

export function assignmentHistoryEvent(previous, next, meta) {
  const before = deliveryHistoryActor(previous);
  const after = deliveryHistoryActor(next);
  if (before?.id === after?.id) return null;
  return deliveryHistoryEvent(assignmentHistoryKind(before, after), {
    ...meta, oldValues: { driver: before }, newValues: { driver: after },
  });
}

export async function withDeliveryHistoryTransaction(write) {
  if (reportingCaptureEnabled()) return withReportingEvents(write);
  let result;
  await mongoose.connection.transaction(async session => {
    result = await write(session, null);
  }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  return result;
}

export async function recordDeliveryHistoryReporting(session, enqueue, deliveryIds) {
  if (enqueue) await recordReportingDeliveryChanges(session, enqueue, deliveryIds, Delivery.collection);
}

export async function updateDeliveryWithHistory(original, fields, { session, actor, operationId, kind, notes, changeId, recordNoOp = false, at = new Date() }) {
  guardCollectionEdit(original, fields, actor);
  const updated = await Delivery.findByIdAndUpdate(original._id, { $set: fields }, {
    new: true, runValidators: true, session,
  });
  if (!updated) throw deliveryHistoryError(409, 'Delivery changed. Refresh and try again.');
  const { oldValues, newValues } = deliveryFieldChanges(original, updated);
  const changedFields = Object.keys(newValues);
  if (!changedFields.length && !recordNoOp) return { delivery: updated, oldValues, newValues };

  const driverChanged = changedFields.includes('driver');
  if (driverChanged) {
    const identities = [oldValues.driver?.id, newValues.driver?.id].filter(Boolean);
    const drivers = await User.find({ _id: { $in: identities } }).select('profile.firstName profile.lastName').session(session).lean();
    const byId = new Map(drivers.map(driver => [deliveryRelationId(driver), deliveryHistoryActor(driver)]));
    if (oldValues.driver) oldValues.driver = byId.get(oldValues.driver.id) || oldValues.driver;
    if (newValues.driver) newValues.driver = byId.get(newValues.driver.id) || newValues.driver;
  }
  const eventKind = driverChanged ? assignmentHistoryKind(oldValues.driver, newValues.driver) : kind;
  const event = deliveryHistoryEvent(eventKind, {
    at, actor, operationId, notes: changeId ? undefined : notes, changeId, changedFields,
    oldValues: changeId ? (driverChanged ? { driver: oldValues.driver } : undefined) : oldValues,
    newValues: changeId ? (driverChanged ? { driver: newValues.driver } : undefined) : newValues,
  });
  updated.timeline.push(event);
  const flaggedFields = changedFields.filter(field => CHANGE_TRACKED_FIELDS.includes(field));
  const update = { $push: { timeline: updated.timeline.at(-1).toObject() } };
  if (flaggedFields.length) {
    const flag = { active: true, changedAt: at, changedFields: flaggedFields, note: buildChangeNote(flaggedFields),
      acknowledgedAt: null, acknowledgedBy: null };
    updated.changeFlag = flag;
    update.$set = { changeFlag: flag };
  }
  await Delivery.updateOne({ _id: original._id }, update, { session, timestamps: false });
  return { delivery: updated, oldValues, newValues };
}

export async function editDeliveryWithHistory(deliveryId, fields, { actor, operationId, notes }) {
  if (!deliveryRelationId(deliveryId)) throw deliveryHistoryError(400, 'Invalid delivery ID');
  const result = await withDeliveryHistoryTransaction(async (session, enqueue) => {
    const originalDelivery = await Delivery.findById(deliveryId).session(session);
    if (!originalDelivery) throw deliveryHistoryError(404, 'Delivery not found');
    guardCollectionEdit(originalDelivery, fields, actor);
    if (originalDelivery.timeline.some(entry => entry.operationId === operationId)) {
      return { originalDelivery, delivery: originalDelivery, newValues: {}, replayed: true };
    }
    const changeId = new mongoose.Types.ObjectId();
    const at = new Date();
    const { delivery, oldValues, newValues } = await updateDeliveryWithHistory(originalDelivery, fields, {
      session, actor, operationId, kind: 'delivery_edited', changeId, at,
    });
    const explicitPin = Object.hasOwn(fields, 'gpsLocation');
    const addressChanged = String(originalDelivery.addressId ?? '') !== String(delivery.addressId ?? '')
      || String(originalDelivery.address || '').trim() !== String(delivery.address || '').trim();
    if (explicitPin || (addressChanged && delivery.matterSource?.pinSource === 'internal-manual-same-address')) {
      const source = { ...plainValue(delivery.matterSource) };
      if (explicitPin && isValidMatterPin(delivery.gpsLocation)) {
        Object.assign(source, { pinSource: 'internal-manual-same-address', pinAddressId: delivery.addressId ?? null,
          pinAddress: String(delivery.address || '').trim(), pinRecordedAt: at });
      } else {
        source.pinSource = 'unknown';
        delete source.pinAddressId; delete source.pinAddress; delete source.pinRecordedAt;
      }
      delivery.set('matterSource', source);
      await Delivery.updateOne({ _id: delivery._id }, { $set: { matterSource: source } }, { session, timestamps: false });
    }
    if (Object.keys(newValues).length) {
      const changes = Object.fromEntries(Object.entries(newValues)
        .map(([field, newValue]) => [field, { oldValue: oldValues[field], newValue }]));
      await new DeliveryChange({
        _id: changeId,
        customerId: delivery.customerId || 'UNKNOWN',
        customerName: delivery.customerName || 'Unknown Customer',
        customerPhone: '',
        scheduledDate: delivery.scheduledTime || at,
        appliedToDelivery: delivery._id,
        appliedOrderIds: [delivery._id],
        uploadedBy: deliveryRelationId(actor),
        changes,
        reason: notes || 'Delivery updated',
        status: 'applied',
        appliedAt: at,
      }).save({ session });
      await recordDeliveryHistoryReporting(session, enqueue, [delivery._id]);
    }
    return { originalDelivery, delivery, newValues, replayed: false };
  });
  result.originalDelivery.$session(null);
  result.delivery.$session(null);
  return result;
}

export function replayDeliveryAction(delivery, operationId, status) {
  const saved = delivery?.timeline?.find(entry => entry.operationId === operationId);
  if (!saved) return null;
  if (saved.status !== status || delivery.status !== status) {
    throw deliveryHistoryError(409, 'A newer delivery status is already saved');
  }
  return delivery;
}

export async function saveDriverDeliveryAction(id, actor, operationId, status, write) {
  const result = await withDeliveryHistoryTransaction(async (session, enqueue) => {
    const delivery = await Delivery.findById(id).select('+fleetProofReceipt').session(session);
    if (!delivery) throw deliveryHistoryError(404, 'Delivery not found');
    const driverId = deliveryRelationId(delivery.driver);
    if (!driverId) throw deliveryHistoryError(400, 'Delivery has not been assigned to a driver yet');
    if (driverId !== deliveryRelationId(actor)) throw deliveryHistoryError(403, 'Access denied');
    guardCollectionProgress(delivery, status, actor);
    if (replayDeliveryAction(delivery, operationId, status)) return { delivery, replayed: true };

    await write(delivery, { session, enqueue });
    await recordDeliveryHistoryReporting(session, enqueue, [delivery._id]);
    return { delivery, replayed: false };
  });
  result.delivery.$session(null);
  return result;
}

function iso(value) {
  if (value == null || value === '') return null;
  const date = new Date(value);
  return Number.isFinite(+date) ? date.toISOString() : null;
}

function fromTimeline(entry, index) {
  const id = deliveryRelationId(entry._id) || `position-${index}`;
  return {
    id: `timeline:${id}`, kind: entry.status || 'recorded_action',
    source: { type: 'timeline', id }, actor: deliveryHistoryActor(entry.actor),
    oldValues: entry.oldValues || {}, newValues: entry.newValues || {},
    changedFields: entry.changedFields?.length ? entry.changedFields : Object.keys(entry.newValues || {}),
    occurredAt: iso(entry.occurredAt), recordedAt: iso(entry.timestamp),
    timestampMeaning: entry.timestampMeaning || 'recorded_status',
    operationId: entry.operationId || null, notes: entry.notes || null,
    changeId: deliveryRelationId(entry.changeId),
  };
}

function fromChange(change, deliveryId) {
  const id = deliveryRelationId(change._id);
  const exact = change.appliedValues?.[deliveryId];
  const oldValues = exact?.oldValues || {};
  const newValues = exact?.newValues || {};
  let recordedEdit = false;
  const changes = change.changes instanceof Map ? change.changes : Object.entries(change.changes || {});
  for (const [field, value] of exact ? [] : changes) {
    if (!eventFields.includes(field)) continue;
    const hasValues = value && typeof value === 'object'
      && ('oldValue' in value || 'newValue' in value);
    if (hasValues) {
      recordedEdit = true;
      const before = field === 'driver' ? deliveryHistoryActor(value.oldValue) : value.oldValue;
      const after = field === 'driver' ? deliveryHistoryActor(value.newValue) : value.newValue;
      if (field === 'driver' && before?.id === after?.id) continue;
      if (before !== undefined) oldValues[field] = before;
      if (after !== undefined) newValues[field] = after;
    } else {
      newValues[field] = field === 'driver' ? deliveryHistoryActor(value) : value;
    }
  }
  if (!Object.keys(oldValues).length && !Object.keys(newValues).length && recordedEdit) return null;
  const kind = Object.hasOwn(newValues, 'driver')
    ? assignmentHistoryKind(oldValues.driver, newValues.driver)
    : recordedEdit ? 'delivery_edited' : 'delivery_change_applied';
  return {
    id: `deliveryChange:${id}`, kind, source: { type: 'deliveryChange', id },
    actor: recordedEdit ? deliveryHistoryActor(change.uploadedBy) : null,
    oldValues, newValues, changedFields: Object.keys(newValues), occurredAt: null, recordedAt: iso(change.appliedAt),
    timestampMeaning: change.appliedAt ? 'recorded_application' : 'unknown',
    operationId: null, notes: change.reason || null,
  };
}

export function assembleDeliveryEvents(timeline, changes, through, deliveryId) {
  const linked = new Map(changes.map(row => [deliveryRelationId(row._id), fromChange(row, deliveryId)]));
  const events = timeline.map((entry, index) => entry && fromTimeline(entry, index)).filter(Boolean).map(({ changeId, ...event }) => {
    const change = linked.get(changeId);
    if (!change) return event;
    linked.delete(changeId);
    return {
      ...event,
      source: { ...event.source, linkedChangeId: changeId },
      actor: event.actor || change.actor,
      oldValues: { ...change.oldValues, ...event.oldValues },
      newValues: { ...change.newValues, ...event.newValues },
      notes: event.notes || change.notes,
    };
  });
  events.push(...[...linked.values()].filter(Boolean));
  return events
    .filter(event => !event.recordedAt || event.recordedAt <= through)
    .sort((a, b) => (b.recordedAt || '').localeCompare(a.recordedAt || '') || b.id.localeCompare(a.id));
}

function pageCursor(raw, deliveryId) {
  if (raw == null) return null;
  try {
    if (typeof raw !== 'string' || raw.length > 512 || !/^[a-zA-Z0-9_-]+$/.test(raw)) throw new Error();
    const cursor = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (cursor.id !== deliveryId || typeof cursor.through !== 'string' || iso(cursor.through) !== cursor.through
      || !Number.isSafeInteger(cursor.offset) || cursor.offset < 1 || !/^[0-9a-f]{64}$/.test(cursor.revision)) throw new Error();
    return cursor;
  } catch {
    throw deliveryHistoryError(400, 'Invalid delivery history cursor');
  }
}

export function canReadDeliveryChangeHistory(user) {
  return user?.role !== 'driver' && effectivePermissions(user).delivery_changes === true;
}

export async function readDeliveryHistory(id, user, query = {}, now = new Date()) {
  const permissions = effectivePermissions(user);
  if (!permissions.deliveries) throw deliveryHistoryError(403, 'Access denied');
  const deliveryId = deliveryRelationId(id);
  if (!deliveryId) throw deliveryHistoryError(400, 'Invalid delivery ID');
  const limit = query.limit == null ? 20 : Number(query.limit);
  if ((query.limit != null && (typeof query.limit !== 'string' || !/^\d+$/.test(query.limit)))
    || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw deliveryHistoryError(400, 'Invalid delivery history page size');
  }
  const cursor = pageCursor(query.cursor, deliveryId);
  const through = cursor?.through || now.toISOString();
  const delivery = await Delivery.findById(deliveryId)
    .select('driver timeline updatedAt customerId customerName scheduledTime deliveredTime completedAt status type taskType company otherCompany address zone addressDetails gpsLocation notes collectionDetails.collectedAt collectionDetails.collectedPhotoUrl proof.images proof.photoUrl proof.photoCapturedAt proof.receivedAt proof.photoSource proof.location proof.timestamp proof.notes proof.deliveryMethod proof.verified trackerVisit +fleetProofReceipt')
    .populate('driver', 'profile.firstName profile.lastName').lean();
  if (!delivery) throw deliveryHistoryError(404, 'Delivery not found');
  if (user?.role === 'driver' && (!deliveryRelationId(user) || deliveryRelationId(user) !== deliveryRelationId(delivery.driver))) {
    throw deliveryHistoryError(403, 'Access denied');
  }
  const coverage = { timeline: delivery.timeline == null ? 'unavailable' : Array.isArray(delivery.timeline) ? 'complete' : 'error' };
  let changes = [];
  if (['admin', 'super_admin'].includes(user.role) && permissions.delivery_changes) {
    try {
      changes = await DeliveryChange.find({
        status: 'applied', $or: [{ appliedToDelivery: deliveryId }, { appliedOrderIds: deliveryId }],
      }).select('appliedAt changes reason uploadedBy +appliedValues').populate('uploadedBy', 'profile.firstName profile.lastName').lean();
      coverage.deliveryChanges = 'complete';
    } catch {
      coverage.deliveryChanges = 'error';
    }
  }

  const events = assembleDeliveryEvents(Array.isArray(delivery.timeline) ? delivery.timeline : [], changes, through, deliveryId);
  const complete = Object.values(coverage).every(state => state === 'complete');
  const revision = createHash('sha256').update(JSON.stringify([coverage, events])).digest('hex');
  if (cursor && (cursor.revision !== revision || cursor.offset >= events.length)) {
    throw deliveryHistoryError(409, 'Delivery history changed. Reload to continue.');
  }
  const { timeline, proof, fleetProofReceipt, trackerVisit, updatedAt, ...currentDelivery } = delivery;
  const handsetFix = fleetProofForReporting(fleetProofReceipt, proof, deliveryId)?.handsetFix;
  const offset = cursor?.offset || 0;
  const nextOffset = offset + limit;
  return {
    deliveryId, revision, readThrough: through,
    events: events.slice(offset, nextOffset),
    currentEvidence: {
      updatedAt: iso(updatedAt), delivery: currentDelivery, proof: proof || null, trackerVisit: trackerVisit || null,
      phoneGpsFix: handsetFix ? { observedAt: handsetFix.observedAt, accuracyMetres: handsetFix.accuracyMetres } : null,
    },
    coverage,
    pageInfo: {
      total: complete ? events.length : null,
      nextCursor: nextOffset < events.length
        ? Buffer.from(JSON.stringify({ id: deliveryId, through, revision, offset: nextOffset })).toString('base64url')
        : null,
    },
  };
}
