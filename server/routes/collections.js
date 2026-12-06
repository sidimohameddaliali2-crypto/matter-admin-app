import { expectedQuantity, cohortQuery, projectPickup, summarizePickups } from '../services/collectionPickup.js';
import { collectionUserIds } from '../services/customerServiceCloudDirectory.js';
import { cloudInbox } from '../services/customerServiceCloudStore.js';
import { invalidateDriverWorklist } from '../services/driverWorklistSync.js';
import express from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import Delivery from '../models/Delivery.js';
import Customer from '../models/Customer.js';
import User from '../models/User.js';
import BagRefundCase from '../models/BagRefundCase.js';

import { refundEmailEnabled, refundLinkOrigin } from '../services/collectionRefundLinks.js';
import { refundEmailConfiguration, sendDemoRefundEmail } from '../services/collectionRefundEmail.js';
import RefundEscalation from '../models/RefundEscalation.js';
import RefundDailyDigest from '../models/RefundDailyDigest.js';
import { sendDailyRefundDigest } from '../services/refundDailyDigests.js';
import { refundSlackReadiness } from '../services/refundEscalations.js';
import { collectionRefundFilter, collectionRefundQueueFilter, canRecordCollectionRefund, buildCollectionRefundUpdate, refundError } from '../services/collectionRefund.js';
import { protect, authorize } from '../middleware/auth.js';
import { effectivePermissions } from '../models/User.js';
import { detectAreaFromAddress } from '../config/areas.js';
import { buildCollectionRequest, extraDayEvent } from '../services/collectionRequest.js';
import { existingFollowUp, followUpRequest } from '../services/collectionFollowUp.js';
import { assignmentHistoryEvent, deliveryHistoryEvent, recordDeliveryHistoryReporting, withDeliveryHistoryTransaction } from '../services/deliveryHistory.js';
import { collectionReschedule } from '../services/collectionReschedule.js';
import { collectionCancel, collectionReopen } from '../services/collectionCancel.js';
import { collectionUndo } from '../services/collectionUndo.js';
import { calendarDays, calendarFields, calendarQuery, summarizeCalendar } from '../services/collectionCalendar.js';
import { sendDeliveryPushToDriver } from '../services/pushNotificationService.js';
import { canEditCollectionRefundRequest, buildCollectionRefundRequestEdit } from '../services/collectionRefundRequestEdit.js';
import { saveReportingDelivery, withReportingEvents, recordReportingDeliveryChanges } from '../services/reportingOutbox.js';
import { historicalCollectionUpdate } from '../services/collectionHistoricalReport.js';
import { storeHistoricalCollectionPhoto } from '../services/collectionHistoricalPhoto.js';
import { collectionCountFacets, collectionCountViews, collectionListFilter, collectionSearchFilter, collectionDuplicateFilter, buildRefundAssignment, openCollectionStatuses, collectionCsv } from '../services/collectionOperations.js';
import { collectionArchiveFilter, collectionArchiveUpdate, collectionArchiveRevisionFilter } from '../services/collectionArchive.js';
import { addDaysToDateKey, businessDayStart, isDateKey, toBusinessDateKey } from '../utils/businessDate.js';

const router = express.Router();
router.use(protect, authorize(['super_admin', 'admin', 'manager', 'dispatcher']));
router.use((req, res, next) => {
  if (!effectivePermissions(req.user).deliveries) return res.status(403).json({ success: false, message: 'Collection access denied' });
  res.setHeader('Cache-Control', 'no-store');
  next();
});

const nextPickupFilter = { type: 'Collection', status: { $ne: 'cancelled' }, 'collectionArchive.archivedAt': null };
function toAssignFilter(date) {
  return { type: 'Collection', status: { $in: openCollectionStatuses }, driver: null, 'collectionArchive.archivedAt': null,
    'collectionDetails.syncReview.eventId': null, 'collectionDetails.noBagsAvailable': { $ne: true }, 'collectionDetails.partialReturn': { $ne: true },
    scheduledTime: { $gte: businessDayStart(date), $lt: businessDayStart(addDaysToDateKey(date, 1)) } };
}
const personFields = 'profile.firstName profile.lastName email';
const addedByPopulate = { path: 'collectionRequest.recordedBy', select: personFields, options: { lean: true } };
function withAddedBy(row) {
  const person = row.collectionRequest?.recordedBy;
  if (!person || typeof person !== 'object' || !person._id) return row;
  const name = [person.profile?.firstName, person.profile?.lastName].filter(Boolean).join(' ') || person.email || 'Staff';
  return { ...row, collectionRequest: { ...row.collectionRequest, recordedBy: person._id }, addedBy: { id: String(person._id), name, at: row.collectionRequest.recordedAt || row.createdAt || null } };
}
function listQuery(req) {
  if (req.query.addedBy === 'me') return { ...req.query, addedBy: String(req.user._id) };
  if (req.query.addedBy) return { ...req.query, addedBy: String(req.query.addedBy) };
  return req.query;
}

async function collectionPage(query, view, skip, limit) {
  const driverFields = 'profile.firstName profile.lastName';
  if (view !== 'completed') return query.populate('driver', driverFields).populate(addedByPopulate).sort({ scheduledTime: -1, _id: -1 }).skip(skip).limit(limit).lean();
  const rows = await Delivery.aggregate([
    { $match: query.cast(Delivery) },
    { $set: { pickupTime: { $ifNull: ['$collectionDetails.completionReceipt.occurredAt', '$collectionDetails.manualReport.occurredAt', '$collectionDetails.collectedAt', null] } } },
    { $sort: { pickupTime: -1, _id: -1 } },
    { $skip: skip },
    { $limit: limit },
    { $project: query.projection() },
  ]);
  return Delivery.populate(rows, [{ path: 'driver', select: driverFields, options: { lean: true } }, addedByPopulate]);
}

async function projectRows(records) {
  let ids = new Map();
  try {
    ids = await collectionUserIds(cloudInbox()?.store, records.map(row => row.customerId));
  } catch {
  }
  return records.map(record => withAddedBy({ ...record, pickup: projectPickup(record, ids) }));
}

async function paidCustomerIds() {
  const [local, bags] = await Promise.all([Delivery.distinct('customerId', { 'collectionRefund.status': 'refunded' }), BagRefundCase.distinct('customerId', { status: 'completed' })]);
  return [...new Set([...local, ...bags])];
}
router.post('/refund-email-demo', async (req, res) => {
  try {
    if (!canRecordCollectionRefund(req.user)) throw refundError('Management access is required to email Accounts.', 403);
    if (!refundEmailEnabled()) throw refundError('Refund email configuration is missing or sending is paused.', 503);
    if (typeof req.body.messageKey !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.body.messageKey)) throw refundError('A valid demo send ID is required.');
    const result = await sendDemoRefundEmail(req.body.messageKey);
    res.json({ success: true, message: 'Brevo accepted the demo email to accounts@matternutrition.xyz. No real refund was changed.', messageId: result.messageId, duplicate: result.duplicate === true });
  } catch (error) { res.status(error.statusCode || 502).json({ success: false, message: error.statusCode ? error.message : 'Brevo did not confirm the demo email. Retry with the same send ID to avoid duplicate emails.' }); }
});
router.post('/refund-portal-email', async (req, res) => {
  try {
    if (!canRecordCollectionRefund(req.user)) throw refundError('Management access is required.', 403);
    if (!refundEmailEnabled()) throw refundError('Email sending is missing or paused.', 503);
    if (typeof req.body.messageKey !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.body.messageKey)) throw refundError('A valid send ID is required.');
    const result = await sendDailyRefundDigest({ kind: 'accounts', manual: true });
    res.status(result.accepted || result.alreadySent ? 200 : 202).json({ success: true, message: result.accepted ? 'Brevo accepted today’s Accounts portal email. It opens all pending bag refunds. No further Accounts emails will be sent today.' : result.alreadySent ? 'Accounts has already received today’s refund email. The daily limit prevents another email.' : 'Today’s portal email is queued or needs review. The daily limit is preserved.' });
  } catch (error) { res.status(error.statusCode || 502).json({ success: false, message: error.statusCode ? error.message : 'Portal email was not confirmed. Retry with the same send ID.' }); }
});
router.get('/refund-escalation-config', async (req, res) => {
  try {
    if (!canRecordCollectionRefund(req.user)) throw refundError('Management access is required.', 403);
    res.json({ success: true, slack: await refundSlackReadiness(), email: await refundEmailConfiguration(), jana: 'jana@matternutrition.xyz', enabled: process.env.COLLECTION_REFUND_ESCALATIONS_ENABLED !== 'false', needsReview: await RefundEscalation.countDocuments({ state: 'needs_review' }) + await RefundDailyDigest.countDocuments({ state: 'needs_review' }) });
  } catch (error) { res.status(error.statusCode || 503).json({ success: false, message: error.statusCode ? error.message : 'Could not check reminder setup.' }); }
});
router.get('/refund-email-config', async (req, res) => {
  try {
    if (!canRecordCollectionRefund(req.user)) throw refundError('Management access is required.', 403);
    if (!refundEmailEnabled()) return res.json({ success: true, ready: false, code: 'missing_or_paused_configuration' });
    refundLinkOrigin();
    res.json({ success: true, ...await refundEmailConfiguration() });
  } catch (error) { res.status(error.statusCode || 503).json({ success: false, message: error.statusCode ? error.message : 'Could not check Brevo. Please retry.' }); }
});
async function refundListFilter(query) {
  const paid = await paidCustomerIds();
  const filter = { ...collectionRefundQueueFilter(query.status, paid), ...collectionSearchFilter(query) };
  if (query.owner === 'unassigned') filter['collectionRefund.owner'] = null;
  else if (query.owner) {
    if (typeof query.owner !== 'string' || !mongoose.isValidObjectId(query.owner)) throw refundError('Choose a valid refund owner.');
    filter['collectionRefund.owner'] = query.owner;
  }
  return { filter, paid };
}
router.get('/export', async (req, res) => {
  try {
    const refunds = req.query.report === 'refunds';
    const { filter, paid } = refunds ? await refundListFilter(req.query) : { filter: collectionListFilter(listQuery(req)), paid: [] };
    const rows = await collectionPage(Delivery.find(filter).select('customerId customerName status scheduledTime collectionRefund driver collectionRequest collectionDetails proof.returnedBags proof.bagAcquisitions proof.photoUrl proof.images'), refunds ? 'refunds' : req.query.view, 0, 5001);
    if (rows.length > 5000) throw refundError('Export is limited to 5,000 rows. Narrow the filters.');
    const headers = refunds ? ['Customer', 'Customer ID', 'Scheduled collection date (Dubai)', 'Refund status', 'Refund owner', 'Transaction reference', 'Refund destination', 'Confirmed by'] : ['Customer', 'Customer ID', 'Collection date (Dubai)', 'Status', 'Driver', 'Next action', 'Verified user_id', 'Pickup outcome', 'Expected bags', 'Expected quantity source', 'Driver-reported bags', 'Validated distinct labels', 'Occurrence time', 'Server receipt time', 'Evidence method', 'Reconciliation'];
    const projected = refunds ? rows : await projectRows(rows);
    const values = projected.map(row => refunds ? [row.customerName, row.customerId, toBusinessDateKey(row.scheduledTime), paid.includes(row.customerId) ? 'Done' : 'Pending', row.collectionRefund?.ownerName || 'Unassigned', row.collectionRefund?.reference || '', row.collectionRefund?.method === 'card' ? 'Credit/debit card' : row.collectionRefund?.method === 'bank_account' ? 'Bank account' : 'Not recorded', row.collectionRefund?.updatedByName || ''] : [row.customerName, row.customerId, toBusinessDateKey(row.scheduledTime), row.status, [row.driver?.profile?.firstName, row.driver?.profile?.lastName].filter(Boolean).join(' ') || 'Unassigned', openCollectionStatuses.includes(row.status) ? row.driver ? 'Collect / follow up' : 'Assign a driver' : 'History',
      row.pickup.user_id || 'User ID unavailable', row.pickup.outcome, row.pickup.expectedQuantity ?? 'Not confirmed',
      row.pickup.expectedQuantitySource || '', row.pickup.reportedQuantity ?? 'Not recorded', row.pickup.validatedLabelCount ?? 'Not recorded',
      row.pickup.occurredAt ? new Date(row.pickup.occurredAt).toISOString() : '', row.pickup.receivedAt ? new Date(row.pickup.receivedAt).toISOString() : '',
      row.pickup.evidenceMethod || 'Not recorded', 'Not verified']);
    res.setHeader('Content-Disposition', `attachment; filename="${refunds ? 'refunds' : 'collections'}.csv"`);
    res.type('text/csv').send(collectionCsv(headers, values));
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Could not export records.' }); }
});
router.get('/people', async (req, res) => {
  try {
    const people = await User.find({ isActive: true, role: { $in: ['driver', 'super_admin', 'admin', 'manager'] } }).select('_id role profile.firstName profile.lastName email permissions permissionsConfigured').lean();
    const name = person => [person.profile?.firstName, person.profile?.lastName].filter(Boolean).join(' ') || person.email;
    res.json({ success: true, drivers: people.filter(p => p.role === 'driver' && effectivePermissions(p).deliveries).map(p => ({ _id: p._id, name: name(p) })), owners: people.filter(p => canRecordCollectionRefund(p) && effectivePermissions(p).deliveries).map(p => ({ _id: p._id, name: name(p) })) });
  } catch { res.status(500).json({ success: false, message: 'Could not load staff. Retry before assigning an owner.' }); }
});
router.get('/archive-preview', authorize(['admin', 'super_admin']), async (req, res) => {
  try {
    const rows = await Delivery.find(collectionArchiveFilter(req.query.before)).select('_id customerName scheduledTime status updatedAt').sort({ scheduledTime: -1, _id: -1 }).limit(501).lean();
    if (rows.length > 500) throw refundError('Archive is limited to 500 records.');
    res.json({ success: true, data: rows });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Could not preview older collections.' }); }
});
router.post('/archive', authorize(['admin', 'super_admin']), async (req, res) => {
  try {
    const filter = collectionArchiveFilter(req.body.before);
    const expected = req.body.records;
    if (!Array.isArray(expected) || !expected.length || expected.length > 500 || expected.some(row => !row || !mongoose.isValidObjectId(row.id) || !row.updatedAt || !Number.isFinite(Date.parse(row.updatedAt))) || new Set(expected.map(row => row.id)).size !== expected.length) throw refundError('Preview the records before archiving.');
    const ids = expected.map(row => row.id);
    const data = await withReportingEvents(async (session, enqueue) => {
      const rows = await Delivery.find({ ...filter, _id: { $in: ids } }).session(session).lean();
      if (rows.length !== ids.length || rows.some(row => new Date(row.updatedAt).toISOString() !== expected.find(item => item.id === String(row._id)).updatedAt)) throw refundError('These records changed. Preview again before archiving.', 409);
      const updates = rows.map(row => ({ row, update: collectionArchiveUpdate(row, req.user, req.body.reason) }));
      for (const { row, update } of updates) {
        const result = await Delivery.updateOne(collectionArchiveRevisionFilter(filter, row), update, { session, runValidators: true });
        if (result.modifiedCount !== 1) throw refundError('A record changed. Refresh the archive preview.', 409);
      }
      await recordReportingDeliveryChanges(session, enqueue, ids, Delivery.collection);
      return Delivery.find({ _id: { $in: ids } }).session(session).lean();
    });
    data.forEach(record => {
      req.app.get('io')?.emit('delivery:updated', record);
      invalidateDriverWorklist(req.app.get('io'), record, 'updated');
    });
    res.json({ success: true, count: data.length, message: 'Older collections archived. Open requests were cancelled; evidence and refund tracking are preserved.' });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Archive was not confirmed. Refresh before retrying.' }); }
});
router.post('/:id/restore', authorize(['admin', 'super_admin']), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw refundError('Choose a valid collection.');
    const data = await withReportingEvents(async (session, enqueue) => {
      const record = await Delivery.findOne({ _id: req.params.id, type: 'Collection', 'collectionArchive.archivedAt': { $ne: null } }).session(session).lean();
      if (!record || !req.body.updatedAt || new Date(record.updatedAt).toISOString() !== req.body.updatedAt) throw refundError('This record changed. Refresh before restoring.', 409);
      const saved = await Delivery.findOneAndUpdate({ _id: record._id, updatedAt: record.updatedAt }, { $set: { status: record.collectionArchive.previousStatus }, $unset: { collectionArchive: 1 }, $push: { timeline: { status: 'collection_restored', timestamp: new Date(), notes: `Restored by ${req.user.email}` } } }, { session, new: true, runValidators: true });
      if (!saved) throw refundError('This record changed. Refresh before restoring.', 409);
      await recordReportingDeliveryChanges(session, enqueue, [record._id], Delivery.collection);
      return saved;
    });
    req.app.get('io')?.emit('delivery:updated', data);
    invalidateDriverWorklist(req.app.get('io'), data, 'updated');
    res.json({ success: true });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Could not restore this collection.' }); }
});
router.post('/:id/reschedule', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw refundError('Choose a valid collection.');
    const data = await withReportingEvents(async (session, enqueue) => {
      const record = await Delivery.findById(req.params.id).session(session ?? null).lean();
      if (!record) throw refundError('Collection not found.', 404);
      const update = collectionReschedule(record, req.body, req.user);
      const data = await Delivery.findOneAndUpdate({ _id: record._id, updatedAt: record.updatedAt, status: record.status, 'collectionArchive.archivedAt': null }, update, { session, new: true, runValidators: true });
      if (!data) throw refundError('This collection changed. Refresh before rescheduling.', 409);
      await recordReportingDeliveryChanges(session, enqueue, [record._id], Delivery.collection);
      return data;
    });
    req.app.get('io')?.emit('delivery:updated', data);
    invalidateDriverWorklist(req.app.get('io'), data, 'updated');
    if (data.driver) sendDeliveryPushToDriver({ driverId: data.driver, type: 'delivery_updated', delivery: data }).catch(() => {});
    res.json({ success: true, data, message: 'Collection rescheduled. Driver assignment preserved.' });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Could not reschedule this collection.' }); }
});
function statusChangeRoute(build, conflict, failure, message) {
  return async (req, res) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) throw refundError('Choose a valid collection.');
      const { data, previousDriver } = await withReportingEvents(async (session, enqueue) => {
        const record = await Delivery.findById(req.params.id).session(session ?? null).lean();
        if (!record) throw refundError('Collection not found.', 404);
        const update = build(record, req.body, req.user);
        const data = await Delivery.findOneAndUpdate({ _id: record._id, updatedAt: record.updatedAt, status: record.status, 'collectionArchive.archivedAt': null }, update, { session, new: true, runValidators: true });
        if (!data) throw refundError(conflict, 409);
        await recordReportingDeliveryChanges(session, enqueue, [record._id], Delivery.collection);
        return { data, previousDriver: record.driver };
      });
      req.app.get('io')?.emit('delivery:updated', data);
      invalidateDriverWorklist(req.app.get('io'), data, 'updated', previousDriver);
      if (data.driver) sendDeliveryPushToDriver({ driverId: data.driver, type: 'delivery_updated', delivery: data }).catch(() => {});
      res.json({ success: true, data, message });
    } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : failure }); }
  };
}
router.post('/:id/cancel', statusChangeRoute(collectionCancel, 'This pickup changed. Refresh and try again.', 'Could not cancel this pickup.', 'Pickup cancelled.'));
router.post('/:id/reopen', statusChangeRoute(collectionReopen, 'This pickup changed. Refresh and try again.', 'Could not restore this pickup.', 'Pickup restored.'));
router.post('/:id/undo', statusChangeRoute(collectionUndo, 'This pickup changed again after your change, so Undo would overwrite someone else’s work. Make the change from the pickup instead.', 'Could not undo this change.', 'Change undone.'));
router.post('/:id/follow-up', async (req, res) => {
  try {
    const input = req.body;
    if (!mongoose.isObjectIdOrHexString(req.params.id) || typeof input.driverId !== 'string' || !mongoose.isObjectIdOrHexString(input.driverId)
        || typeof input.eventId !== 'string' || !/^[a-zA-Z0-9:_-]{8,180}$/.test(input.eventId)
        || typeof input.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(input.expectedUpdatedAt))
        || (input.reason != null && (typeof input.reason !== 'string' || input.reason.length > 1000))) {
      throw refundError('Choose a driver and supply the current attempt version and a valid operation ID.');
    }
    const result = await withDeliveryHistoryTransaction(async (session, enqueue) => {
      const original = await Delivery.findOne({ _id: req.params.id, type: 'Collection' }).session(session).lean();
      if (!original) throw refundError('Collection not found.', 404);
      const existing = existingFollowUp(original, input, req.user);
      if (existing) return { id: existing, duplicate: true };
      const driver = await User.findOne({ _id: input.driverId, role: 'driver', isActive: true }).session(session)
        .select('profile.firstName profile.lastName permissions permissionsConfigured role').lean();
      if (!driver || !effectivePermissions(driver).deliveries) throw refundError('Choose an active driver with deliveries access.');
      const customer = !original.address?.trim() && original.collectionRequest?.customerSource === 'internal'
        ? await Customer.findOne({ customerId: original.customerId }).select('customerId address phone').session(session).lean() : null;
      const at = new Date();
      const child = new Delivery(followUpRequest(original, input, req.user, customer, at));
      const duplicateFilter = collectionDuplicateFilter(child);
      if (await Delivery.exists({ ...duplicateFilter, _id: { $ne: original._id }, 'collectionArchive.archivedAt': null }).session(session)) {
        throw refundError('An open collection already matches this customer and day. Review it before scheduling another pickup.', 409);
      }
      const meta = { actor: req.user, at, operationId: input.eventId };
      const sourceEvent = deliveryHistoryEvent('collection_follow_up_scheduled', { ...meta,
        newValues: { followUpId: String(child._id), collectionDate: input.collectionDate, driverId: input.driverId, reason: input.reason?.trim() || '' },
        notes: 'Follow-up scheduled for ' + input.collectionDate + ' (Dubai).' });
      const source = await Delivery.findOneAndUpdate({ _id: original._id, updatedAt: original.updatedAt,
        'collectionRequest.followUpId': null, 'collectionArchive.archivedAt': null }, {
        $set: { 'collectionRequest.followUpId': child._id }, $push: { timeline: sourceEvent },
      }, { new: true, runValidators: true, session });
      if (!source) throw refundError('The attempt changed. Refresh before scheduling.', 409);
      child.timeline.push(deliveryHistoryEvent('collection_follow_up_created', { ...meta,
        newValues: { previousAttemptId: String(original._id) }, notes: 'Linked to the original no-bag attempt.' }),
        assignmentHistoryEvent(null, driver, meta));
      await child.save({ session });
      await recordDeliveryHistoryReporting(session, enqueue, [source._id, child._id]);
      return { id: child._id, source, child, duplicate: false };
    });
    if (!result.duplicate) {
      const io = req.app.get('io');
      io?.emit('delivery:updated', result.source);
      io?.emit('delivery:created', result.child);
      invalidateDriverWorklist(io, result.child, 'assigned');
      sendDeliveryPushToDriver({ driverId: input.driverId, type: 'delivery_created', delivery: result.child }).catch(() => {});
    }
    res.status(result.duplicate ? 200 : 201).json({ success: true, id: result.id, duplicate: result.duplicate });
  } catch (error) {
    const duplicate = error.code === 11000;
    res.status(duplicate ? 409 : error.statusCode || 500).json({ success: false, message: duplicate ? 'Another follow-up was scheduled for this customer and day. Refresh the list.' : error.statusCode ? error.message : 'Could not confirm the follow-up. Refresh before retrying.' });
  }
});

router.get('/summary', async (req, res) => {
  try {
    const paid = await paidCustomerIds();
    const open = { type: 'Collection', 'collectionArchive.archivedAt': null, status: { $in: openCollectionStatuses } };
    const serviceDate = req.query.serviceDate || toBusinessDateKey(new Date());
    const scope = cohortQuery(serviceDate);
    const todayStart = businessDayStart(toBusinessDateKey(new Date()));
    const dayCounts = date => summarizeCalendar(Delivery.find(calendarQuery([date])).select(calendarFields).lean().cursor(), [date]).then(([day]) => day);
    const [openCount, unassigned, pastDate, pendingRefunds, cohort, day, later] = await Promise.all([
      Delivery.countDocuments(open), Delivery.countDocuments({ ...open, driver: null }),
      Delivery.countDocuments({ ...open, scheduledTime: { $lt: todayStart } }),
      Delivery.countDocuments(collectionRefundQueueFilter('pending', paid)),
      summarizePickups(Delivery.find(scope).select('status driver createdAt scheduledTime collectionRequest collectionDetails collectionArchive timeline.oldValues timeline.newValues timeline.status').lean().cursor(), serviceDate),
      dayCounts(serviceDate),
      Delivery.findOne({ ...nextPickupFilter, scheduledTime: { $gte: businessDayStart(addDaysToDateKey(serviceDate, 1)) } }).sort({ scheduledTime: 1 }).select('scheduledTime').lean(),
    ]);
    const next = later ? await dayCounts(toBusinessDateKey(later.scheduledTime)) : null;
    res.json({ success: true, openCount, unassigned, pastDate, pendingRefunds, serviceDate, cohort, day, next, asOf: new Date() });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Could not load the work summary.' }); }
});
router.get('/to-assign', async (req, res) => {
  try {
    const { date } = req.query;
    if (!isDateKey(date)) throw refundError('Choose a valid pickup day.');
    if (date < toBusinessDateKey(new Date())) throw refundError('This day has passed. Reschedule a missed pickup before giving it a driver.');
    const rows = await Delivery.find(toAssignFilter(date)).select('customerId customerName address scheduledTime status driver collectionRequest createdAt updatedAt')
      .populate(addedByPopulate).sort({ customerName: 1, _id: 1 }).limit(201).lean();
    res.json({ success: true, date, data: rows.slice(0, 200).map(withAddedBy), more: rows.length > 200, asOf: new Date() });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Could not load pickups that need a driver.' }); }
});
router.get('/calendar', async (req, res) => {
  try {
    const days = calendarDays(req.query);
    const data = await summarizeCalendar(Delivery.find(calendarQuery(days)).select(calendarFields).lean().cursor(), days);
    res.json({ success: true, data, asOf: new Date() });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Could not load pickup days.' }); }
});
router.get('/refunds', async (req, res) => {
  try {
    const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
    const { filter, paid } = await refundListFilter(req.query);
    const sort = req.query.status === 'refunded' ? { 'collectionRefund.updatedAt': -1, _id: -1 } : { 'collectionDetails.collectedAt': -1, completedAt: -1, _id: -1 };
    const [records, total] = await Promise.all([
      Delivery.find(filter).select('customerId customerName scheduledTime collectionDetails completedAt collectionRefund collectionRequest').sort(sort).skip((page - 1) * 25).limit(25).lean(),
      Delivery.countDocuments(filter)
    ]);

    const daily = await RefundDailyDigest.findOne({ kind: 'accounts', dateKey: toBusinessDateKey(new Date()) }).select('state sentAt errorCode').lean();
    const escalations = await RefundEscalation.find({ delivery: { $in: records.map(record => record._id) } }).select('delivery stage dueAt state sentAt errorCode').lean();
    res.json({ success: true, data: records.map(record => ({ ...record, escalations: escalations.filter(item => String(item.delivery) === String(record._id)).map(({ stage, dueAt, state, sentAt, errorCode }) => ({ stage, dueAt, state, sentAt, errorCode })), accountsEmail: daily ? { state: daily.state, sentAt: daily.sentAt, errorCode: daily.errorCode, recipient: 'accounts@matternutrition.xyz' } : { state: 'not_queued' }, refundStatus: paid.includes(record.customerId) ? 'refunded' : record.collectionRefund?.status || 'pending', recordedForCustomer: paid.includes(record.customerId) && record.collectionRefund?.status !== 'refunded' })), total, page, pages: Math.ceil(total / 25), canUpdate: canRecordCollectionRefund(req.user), emailEnabled: refundEmailEnabled() });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Unable to load refund tracking.' }); }
});

router.post('/:id/refund-email', async (req, res) => {
  try {
    if (!canRecordCollectionRefund(req.user)) throw refundError('Management access is required to email Accounts.', 403);
    if (!mongoose.isValidObjectId(req.params.id)) throw refundError('Invalid collection ID.');
    const record = await Delivery.findOne({ ...collectionRefundFilter(), _id: req.params.id, 'collectionRefund.status': { $ne: 'refunded' } }).select('_id customerId').lean();
    if (!record) throw refundError('A pending refund after a completed collection is required.', 409);
    const result = await sendDailyRefundDigest({ kind: 'accounts', manual: true });
    res.json({ success: true, message: result.accepted ? 'Brevo accepted today’s Accounts portal summary.' : result.alreadySent ? 'Accounts has already received today’s refund email. No second email will be sent.' : 'Today’s summary is queued or needs review.' });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Could not queue the Accounts email.' }); }
});

router.post('/:id/refund-assignment', async (req, res) => {
  try {
    if (!canRecordCollectionRefund(req.user)) throw refundError('Management access is required.', 403);
    if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.body.ownerId)) throw refundError('Choose a valid refund and owner.');
    const record = await Delivery.findOne({ ...collectionRefundFilter(), _id: req.params.id }).lean();
    if (!record) throw refundError('A completed bag collection with a refund request is required.', 409);
    const prior = record.collectionRefund?.assignmentHistory?.find(event => event.eventId === req.body.eventId);
    if (prior) {
      if (String(prior.actor) !== String(req.user._id) || String(prior.owner) !== req.body.ownerId || (prior.dueDate || '') !== (req.body.dueDate || '')) throw refundError('Update ID already used.', 409);
      return res.json({ success: true, duplicate: true });
    }
    if ((await paidCustomerIds()).includes(record.customerId)) throw refundError('This customer already has a recorded refund.', 409);
    const owner = await User.findOne({ _id: req.body.ownerId, isActive: true, role: { $in: ['super_admin', 'admin', 'manager'] } }).select('_id role profile email permissions').lean();
    if (!owner || !effectivePermissions(owner).deliveries) throw refundError('Choose an active manager with Collection access.');
    const update = buildRefundAssignment(record, req.body, owner, req.user);
    const filter = { ...collectionRefundFilter(), _id: record._id, 'collectionRefund.status': { $ne: 'refunded' }, 'collectionRefund.version': req.body.version === 0 ? { $in: [null, 0] } : req.body.version };
    const data = await Delivery.findOneAndUpdate(filter, update, { new: true, runValidators: true });
    if (!data) throw refundError('This refund changed. Refresh before updating it.', 409);
    req.app.get('io')?.emit('delivery:updated', data);
    invalidateDriverWorklist(req.app.get('io'), data, 'updated');
    res.json({ success: true, message: 'Refund owner and follow-up date saved.' });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Could not assign this refund.' }); }
});

router.post('/:id/refund', async (req, res) => {
  try {
    if (!canRecordCollectionRefund(req.user)) throw refundError('Management access is required to update refunds.', 403);
    if (!mongoose.isValidObjectId(req.params.id)) throw refundError('Invalid collection ID.');
    const record = await Delivery.findById(req.params.id).lean();
    if (!record) throw refundError('Collection not found.', 404);
    const prior = record.collectionRefund?.history?.find(event => event.eventId === req.body.eventId);
    if (prior) {
      if (String(prior.actor) !== String(req.user._id) || prior.status !== req.body.status) throw refundError('Update ID already used.', 409);
      return res.json({ success: true, duplicate: true });
    }
    const update = buildCollectionRefundUpdate(record, req.body, req.user);
    const [otherPaid, bagPaid] = await Promise.all([
      Delivery.exists({ customerId: record.customerId, 'collectionRefund.status': 'refunded' }),
      BagRefundCase.exists({ customerId: record.customerId, status: 'completed' })
    ]);
    if (otherPaid || bagPaid) throw refundError('A refund is already recorded for this customer. Refresh the tracker.', 409);
    const filter = { ...collectionRefundFilter(), _id: record._id };
    filter['collectionRefund.version'] = req.body.version === 0 ? { $in: [null, 0] } : req.body.version;
    const data = await Delivery.findOneAndUpdate(filter, update, { new: true, runValidators: true });
    if (!data) throw refundError('The collection or refund changed. Refresh before retrying.', 409);
    req.app.get('io')?.emit('delivery:updated', data);
    invalidateDriverWorklist(req.app.get('io'), data, 'updated');
    res.json({ success: true, message: 'Refund tracking updated. No payment was executed.' });
  } catch (error) { res.status(error.code === 11000 ? 409 : error.statusCode || 500).json({ success: false, message: error.code === 11000 ? 'A refund was already recorded for this customer. Refresh the tracker.' : error.statusCode ? error.message : 'Unable to update refund tracking.' }); }
});

router.post('/:id/refund-request', async (req, res) => {
  try {
    if (!canEditCollectionRefundRequest(req.user)) throw refundError('Admin access is required to edit refund requests.', 403);
    if (!mongoose.isValidObjectId(req.params.id)) throw refundError('Choose a valid collection.');
    const record = await Delivery.findOne({ _id: req.params.id, type: 'Collection' }).lean();
    if (!record) throw refundError('Collection not found.', 404);
    const prior = record.collectionRequest?.editHistory?.find(event => event.eventId === req.body.eventId);
    if (prior) {
      if (String(prior.actor) !== String(req.user._id) || prior.refundRequested !== req.body.refundRequestedAfterCollection || prior.reason !== req.body.reason?.trim()) throw refundError('Edit ID already used.', 409);
      return res.json({ success: true, duplicate: true });
    }
    const update = buildCollectionRefundRequestEdit(record, req.body, req.user);
    if (req.body.refundRequestedAfterCollection && (await paidCustomerIds()).includes(record.customerId)) throw refundError('A refund is already recorded for this customer. Review the payment history first.', 409);
    const data = await Delivery.findOneAndUpdate({ _id: record._id, type: 'Collection', 'collectionRefund.status': { $ne: 'refunded' }, 'collectionRefund.version': req.body.version === 0 ? { $in: [null, 0] } : req.body.version }, update, { new: true, runValidators: true });
    if (!data) throw refundError('This collection or refund changed. Refresh before editing.', 409);
    if (req.body.refundRequestedAfterCollection) await RefundEscalation.updateMany({ delivery: record._id, stage: 'adrian_24h', state: 'cancelled', sentAt: null }, { $set: { state: 'queued', nextAttemptAt: null, leaseUntil: null, errorCode: null } }).catch(() => {});
    req.app.get('io')?.emit('delivery:updated', data);
    invalidateDriverWorklist(req.app.get('io'), data, 'updated');
    res.json({ success: true, message: 'Refund-request setting updated. Collection and payment records are preserved.' });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Could not edit the refund request.' }); }
});
const historyPhoto = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
router.post('/historical-result', authorize(['admin', 'super_admin']), (req, res, next) => historyPhoto.single('photo')(req, res, error => error ? res.status(400).json({ success: false, message: 'Use one photo up to 5 MB.' }) : next()), async (req, res) => {
  try {
    if (typeof req.body.eventId !== 'string' || !/^[\w-]{8,120}$/.test(req.body.eventId)) throw refundError('A valid report ID is required.');
    await Delivery.init();
    const prior = await Delivery.findOne({ 'collectionDetails.manualReport.eventId': req.body.eventId }).lean();
    if (prior) {
      const report = prior.collectionDetails.manualReport;
      if (String(report.recordedBy) !== String(req.user._id) || report.businessDate !== req.body.businessDate || report.outcome !== req.body.outcome || (req.body.deliveryId ? String(prior._id) !== req.body.deliveryId : prior.customerId !== req.body.customerId)) throw refundError('Report ID already used.', 409);
      return res.json({ success: true, duplicate: true, id: prior._id });
    }
    let record = null, customer = null;
    if (req.body.deliveryId) {
      if (!mongoose.isValidObjectId(req.body.deliveryId)) throw refundError('Choose a valid collection.');
      record = await Delivery.findOne({ _id: req.body.deliveryId, type: 'Collection' }).lean();
      if (!record) throw refundError('Collection not found.', 404);
    } else {
      if (typeof req.body.customerId !== 'string') throw refundError('Select an internal customer.');
      customer = await Customer.findOne({ customerId: req.body.customerId }).lean();
      if (!customer) throw refundError('Customer not found.');
      if (await Delivery.exists({ customerId: customer.customerId, type: 'Collection', status: { $in: openCollectionStatuses } })) throw refundError('This customer already has an open collection. Record its result instead.', 409);
      if (req.body.outcome !== 'no_bag') throw refundError('Use an existing collection for a successful collection.');
    }
    if (!mongoose.isValidObjectId(req.body.driverId)) throw refundError('Choose a driver.');
    const driver = await User.findOne({ _id: req.body.driverId, role: 'driver' }).lean();
    const input = { ...req.body, photoUrl: req.file ? 'upload-pending' : null, photoSha256: undefined };
    historicalCollectionUpdate(record, input, driver, req.user);
    if (req.file) Object.assign(input, await storeHistoricalCollectionPhoto(req.file, input.eventId));
    else { delete input.photoUrl; delete input.photoSha256; }
    const update = historicalCollectionUpdate(record, input, driver, req.user);
    let data;
    if (record) data = await withReportingEvents(async (session, enqueue) => {
      const saved = await Delivery.findOneAndUpdate({ _id: record._id, updatedAt: record.updatedAt, status: { $in: openCollectionStatuses }, 'collectionRefund.status': { $ne: 'refunded' } }, update, { new: true, runValidators: true, session });
      if (saved) await recordReportingDeliveryChanges(session, enqueue, [saved._id], Delivery.collection);
      return saved;
    });
    else {
      const values = { customerId: customer.customerId, customerName: [customer.firstName, customer.lastName].filter(Boolean).join(' ') || customer.customerId, type: 'Collection', taskType: 'Bag Collection', company: 'Matter', collectionRequest: { customerSource: 'internal', refundRequestedAfterCollection: false, recordedBy: req.user._id, recordedAt: new Date() }, timeline: [update.$push.timeline] };
      for (const [key, value] of Object.entries(update.$set)) {
        if (key.startsWith('collectionDetails.')) (values.collectionDetails ||= {})[key.slice('collectionDetails.'.length)] = value;
        else values[key] = value;
      }
      data = await saveReportingDelivery(new Delivery(values));
    }
    if (!data) throw refundError('The collection changed. Refresh before recording its result.', 409);
    req.app.get('io')?.emit(record ? 'delivery:updated' : 'delivery:created', data);
    invalidateDriverWorklist(req.app.get('io'), data, 'updated', record?.driver);
    res.json({ success: true, id: data._id, message: 'Historical collection result recorded with the supplied date and evidence.' });
  } catch (error) { res.status(error.code === 11000 ? 409 : error.statusCode || 500).json({ success: false, message: error.code === 11000 ? 'A historical result already exists for this customer and date.' : error.statusCode ? error.message : 'Could not record the collection result. No result was confirmed; refresh before retrying.' }); }
});
router.get('/:id/detail', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw refundError('Choose a valid collection.');
    const record = await Delivery.findOne({ _id: req.params.id, type: 'Collection' })
      .select('customerId customerName address gpsLocation notes scheduledTime status driver collectionRequest collectionDetails collectionArchive collectionRefund.status collectionRefund.version proof timeline completedAt createdAt updatedAt')
      .populate('driver', 'profile.firstName profile.lastName').populate(addedByPopulate).lean();
    if (!record) throw refundError('Collection not found.', 404);
    const [data] = await projectRows([record]);
    res.json({ success: true, data });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Could not load collection details.' }); }
});

router.patch('/:id/expected-quantity', async (req, res) => {
  try {
    const { eventId, expectedUpdatedAt } = req.body;
    if (!mongoose.isValidObjectId(req.params.id) || typeof eventId !== 'string' || !/^[a-zA-Z0-9:_-]{8,180}$/.test(eventId)
        || !Object.hasOwn(req.body, 'expectedQuantity') || !Number.isFinite(Date.parse(expectedUpdatedAt))) throw refundError('Supply the current version and a valid update ID.');
    const quantity = expectedQuantity(req.body.expectedQuantity);
    const result = await withReportingEvents(async (session, enqueue) => {
      const record = await Delivery.findOne({ _id: req.params.id, type: 'Collection' }).session(session).lean();
      if (!record) throw refundError('Collection not found.', 404);
      const prior = record.timeline?.find(event => event.operationId === eventId);
      if (prior) {
        if (prior.status !== 'expected_quantity_updated' || String(prior.actor?.id) !== String(req.user._id)
            || prior.newValues?.expectedQuantity !== quantity) throw refundError('Update ID already used.', 409);
        return { record, duplicate: true };
      }
      const update = { $set: { 'collectionRequest.expectedQuantity': quantity, 'collectionRequest.expectedQuantitySource': quantity == null ? null : 'staff_confirmed' },
        $push: { timeline: { status: 'expected_quantity_updated', timestamp: new Date(), timestampMeaning: 'recorded_action',
          operationId: eventId, actor: { id: String(req.user._id) }, oldValues: { expectedQuantity: record.collectionRequest?.expectedQuantity ?? null },
          newValues: { expectedQuantity: quantity } } } };
      const saved = await Delivery.findOneAndUpdate({ _id: record._id, updatedAt: new Date(expectedUpdatedAt),
        status: { $in: openCollectionStatuses }, 'collectionArchive.archivedAt': null }, update, { new: true, runValidators: true, session });
      if (!saved) throw refundError('This collection changed or closed. Refresh before editing.', 409);
      await recordReportingDeliveryChanges(session, enqueue, [saved._id], Delivery.collection);
      return { record: saved, duplicate: false };
    });
    if (!result.duplicate) {
      req.app.get('io')?.emit('delivery:updated', result.record);
      invalidateDriverWorklist(req.app.get('io'), result.record, 'updated');
    }
    res.json({ success: true, duplicate: result.duplicate });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Could not update the expected quantity.' }); }
});

router.get('/', async (req, res) => {
  try {
    const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
    const query = listQuery(req);
    const filter = collectionListFilter(query);
    const list = Delivery.find(filter).select('customerId customerName address gpsLocation scheduledTime status collectionRequest collectionDetails collectionRefund.status collectionRefund.version collectionArchive completedAt createdAt updatedAt driver proof.returnedBags proof.bagAcquisitions proof.photoUrl proof.images proof.photoCapturedAt proof.photoSource proof.receivedAt');
    if (req.query.view === 'no_bags') list.select({ timeline: { $elemMatch: { 'newValues.noBagsAvailable': true } } });
    const view = req.query.view || 'open';
    const limit = req.query.limit === '6' ? 6 : 25;
    const scope = collectionListFilter({ ...query, view: 'all' });
    delete scope['collectionArchive.archivedAt'];
    if (scope.driver) scope.driver = new mongoose.Types.ObjectId(scope.driver);
    if (scope['collectionRequest.recordedBy']) scope['collectionRequest.recordedBy'] = new mongoose.Types.ObjectId(scope['collectionRequest.recordedBy']);
    const [data, [totals]] = await Promise.all([
      collectionPage(list, view, (page - 1) * limit, limit),
      Delivery.aggregate([{ $match: scope }, { $facet: collectionCountFacets(view) }]),
    ]);
    const getCount = key => totals?.[key]?.[0]?.count || 0;
    const counts = Object.fromEntries([...collectionCountViews, 'assigned', 'awaitingFollowUp'].map(key => [key, getCount(key)]));
    const total = getCount(view);
    const reviewed = await Promise.all(data.map(async record => {
      if (!openCollectionStatuses.includes(record.status) || !record.scheduledTime || !toBusinessDateKey(record.scheduledTime)) return record;
      const duplicate = await Delivery.exists({ ...collectionDuplicateFilter({ ...record, collectionRequest: record.collectionRequest || {} }), _id: { $ne: record._id } });
      return { ...record, possibleDuplicateId: duplicate?._id || null };
    }));
    const projected = await projectRows(reviewed);
    res.json({ success: true, data: projected.map(({ timeline, ...row }) => row), page, total, counts, noBagsCount: counts.no_bags, pages: Math.ceil(total / limit), canEditRefundRequest: canEditCollectionRefundRequest(req.user), me: String(req.user._id) });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Unable to load collection requests.' });
  }
});

router.post('/', async (req, res) => {
  try {
    const customer = req.body.customerSource === 'internal' && typeof req.body.customerId === 'string'
      ? await Customer.findOne({ customerId: req.body.customerId }).select('customerId firstName lastName').lean() : null;
    const data = buildCollectionRequest(req.body, customer, req.user._id);
    if (data.collectionRequest.offScheduleReason) data.timeline = [extraDayEvent({ collectionDate: req.body.collectionDate, reason: data.collectionRequest.offScheduleReason, actor: req.user, now: data.collectionRequest.recordedAt })];
    const duplicates = await Delivery.find(collectionDuplicateFilter(data)).select('_id customerName scheduledTime status address').limit(5).lean();
    if (duplicates.length) {
      if (req.body.duplicateAcknowledged !== true || typeof req.body.duplicateReason !== 'string' || !req.body.duplicateReason.trim()) return res.status(409).json({ success: false, code: 'POSSIBLE_DUPLICATE', message: 'An open request may already exist for this customer and date. Review it before creating another.', duplicates });
      data.collectionRequest.duplicateReason = req.body.duplicateReason.trim().slice(0, 1000);
    }
    data.zone = detectAreaFromAddress(data.address, '', { company: data.company }) || undefined;
    const delivery = await saveReportingDelivery(new Delivery(data));
    req.app.get('io')?.emit('delivery:created', delivery);
    invalidateDriverWorklist(req.app.get('io'), delivery, 'created');
    res.status(201).json({ success: true, data: delivery, message: 'Collection request created.' });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Unable to create collection request.' });
  }
});

export default router;
