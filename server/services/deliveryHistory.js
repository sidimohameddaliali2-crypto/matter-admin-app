import { createHash } from 'node:crypto';
import Delivery from '../models/Delivery.js';
import DeliveryChange from '../models/DeliveryChange.js';
import { effectivePermissions } from '../models/User.js';

const historyFields = new Set([
  'customerName', 'customerId', 'customerPhone', 'company', 'otherCompany', 'type', 'taskType',
  'address', 'addressId', 'addressDetails', 'zone', 'scheduledTime', 'driver', 'status', 'notes', 'gpsLocation',
]);
const mongoId = /^[0-9a-f]{24}$/i;

function deliveryHistoryError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function deliveryRelationId(value) {
  const id = typeof value?.toHexString === 'function' ? value.toHexString() : value?._id ?? value?.id ?? value;
  if (typeof id?.toHexString === 'function') return id.toHexString();
  return typeof id === 'string' && mongoId.test(id) ? id.toLowerCase() : null;
}

function deliveryHistoryActor(user) {
  const id = deliveryRelationId(user);
  if (!id) return null;
  const profile = user?.profile || user;
  const name = user?.name || [profile?.firstName, profile?.lastName].filter(Boolean).join(' ');
  return { id, ...(name ? { name } : {}) };
}

function iso(value) {
  if (value == null || value === '') return null;
  const date = new Date(value);
  return Number.isFinite(+date) ? date.toISOString() : null;
}

// The production timeline stores a recorded status, time, and optional note.
// An absent event ID uses its saved array position within the page revision.
function fromTimeline(entry, index, seen) {
  const id = deliveryRelationId(entry._id) || `position-${index}`;
  const eventId = seen.has(id) ? `timeline:${id}:position-${index}` : `timeline:${id}`;
  seen.add(id);
  return {
    id: eventId, kind: entry.status || 'recorded_action', source: { type: 'timeline', id },
    recordedAt: iso(entry.timestamp), occurredAt: null, timestampMeaning: 'recorded_status', notes: entry.notes || null,
  };
}

function fromChange(change) {
  const id = deliveryRelationId(change._id);
  const oldValues = {};
  const newValues = {};
  let recordedEdit = false;
  let driverTransition;
  const changes = change.changes instanceof Map ? change.changes : Object.entries(change.changes || {});
  for (const [field, value] of changes) {
    if (!historyFields.has(field)) continue;
    if (value && typeof value === 'object' && ('oldValue' in value || 'newValue' in value)) {
      recordedEdit = true;
      const before = field === 'driver' ? deliveryHistoryActor(value.oldValue) : value.oldValue;
      const after = field === 'driver' ? deliveryHistoryActor(value.newValue) : value.newValue;
      if (field === 'driver' && 'oldValue' in value && 'newValue' in value) {
        if (before?.id === after?.id) continue;
        driverTransition = after ? (before ? 'driver_reassigned' : 'driver_assigned') : 'driver_unassigned';
      }
      if ('oldValue' in value) oldValues[field] = before;
      if ('newValue' in value) newValues[field] = after;
    } else {
      newValues[field] = field === 'driver' ? deliveryHistoryActor(value) : value;
    }
  }
  if (recordedEdit && !Object.keys(oldValues).length && !Object.keys(newValues).length) return null;
  return {
    id: `deliveryChange:${id}`, kind: driverTransition || (recordedEdit ? 'delivery_edited' : 'delivery_change_applied'),
    source: { type: 'deliveryChange', id }, actor: recordedEdit ? deliveryHistoryActor(change.uploadedBy) : null,
    oldValues, newValues, changedFields: Object.keys({...oldValues,...newValues}), notes: change.reason || null,
    occurredAt: null, recordedAt: iso(change.appliedAt),
    timestampMeaning: change.appliedAt ? 'recorded_application' : 'unknown',
  };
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
    .select('driver timeline updatedAt customerId customerName scheduledTime deliveredTime completedAt status type taskType company otherCompany address zone addressDetails gpsLocation notes collectionDetails.collectedAt collectionDetails.collectedPhotoUrl proof.images proof.photoUrl proof.photoCapturedAt proof.receivedAt proof.photoSource proof.location proof.timestamp proof.notes proof.deliveryMethod proof.verified trackerVisit')
    .populate('driver', 'profile.firstName profile.lastName').lean();
  if (!delivery) throw deliveryHistoryError(404, 'Delivery not found');
  if (user?.role === 'driver' && (!deliveryRelationId(user) || deliveryRelationId(user) !== deliveryRelationId(delivery.driver))) {
    throw deliveryHistoryError(403, 'Access denied');
  }
  const { timeline: storedTimeline, proof, trackerVisit, updatedAt, ...currentDelivery } = delivery;
  const timeline = Array.isArray(storedTimeline) ? storedTimeline : [];
  const validEntry = entry => entry && typeof entry === 'object' && !Array.isArray(entry)
    && (entry.status == null || typeof entry.status === 'string') && (entry.notes == null || typeof entry.notes === 'string')
    && (typeof entry.status === 'string' || typeof entry.notes === 'string' || entry.timestamp != null);
  const coverage = { timeline: storedTimeline == null ? 'unavailable'
    : Array.isArray(storedTimeline) && timeline.every(validEntry) ? 'complete' : 'error' };
  let changes = [];
  // Match the existing GET /delivery-changes role gate and the page's configured permission.
  if (['admin', 'super_admin'].includes(user.role) && permissions.delivery_changes) {
    try {
      changes = await DeliveryChange.find({
        status: 'applied', $or: [{ appliedToDelivery: deliveryId }, { appliedOrderIds: deliveryId }],
      }).select('appliedAt changes reason uploadedBy').populate('uploadedBy', 'profile.firstName profile.lastName').lean();
      coverage.deliveryChanges = 'complete';
    } catch {
      coverage.deliveryChanges = 'error';
    }
  }

  // These sources have no mutual event reference in this schema. Keep both, even if the
  // wording and clock match. Abort an in-progress read if its accessible events change.
  const seen = new Set();
  const events = timeline.map((entry, index) => validEntry(entry) && fromTimeline(entry, index, seen)).filter(Boolean)
    .concat(changes.map(fromChange).filter(Boolean))
    .sort((a, b) => (b.recordedAt || '').localeCompare(a.recordedAt || '') || b.id.localeCompare(a.id));
  const complete = Object.values(coverage).every(state => state === 'complete');
  const revision = createHash('sha256').update(JSON.stringify([coverage, events])).digest('hex');
  if (cursor && (cursor.revision !== revision || cursor.offset >= events.length)) {
    throw deliveryHistoryError(409, 'Delivery history changed. Reload to continue.');
  }
  const offset = cursor?.offset || 0;
  const nextOffset = offset + limit;
  return {
    deliveryId, revision, readThrough: through,
    events: events.slice(offset, nextOffset),
    currentEvidence: {
      updatedAt: iso(updatedAt), delivery: currentDelivery, proof: proof || null, trackerVisit: trackerVisit || null,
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
