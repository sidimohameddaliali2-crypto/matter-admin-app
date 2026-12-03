import mongoose from 'mongoose';
import { MATTER_IMPORT_IDENTITIES } from '../config/matterImportIdentity.js';
import { sanitizeDeliveryAddressEdit } from '../services/deliveryAddressEdit.js';
import { completionTiming } from '../utils/businessDate.js';
import { saveReportingDelivery } from '../services/reportingOutbox.js';
import { applyZoneRules, isAbuDhabiEmirate, ABU_DHABI_ZONE } from '../config/zoneRules.js';

function hideFleetProofReceipt(_delivery, output) {
  delete output.fleetProofReceipt;
  delete output.matterBookingObservations;
  delete output.routePlanNoOpIds;
  if (output.trackerVisitGpsBaseline) delete output.trackerVisitGpsBaseline.beforeFleet;
  return output;
}

const deliverySchema = new mongoose.Schema({
  reportingVersion: { type: Number, immutable: true, select: false },
  bagReturnReceipts: [{bagId:String,eventId:String,receivedAt:Date}],
  collectionArchive: {
    archivedAt: Date, archivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    archivedByName: String, reason: String, previousStatus: String
  },
  
  customerId: {
    type: String,
    required: true
  },
  customerName: {
    type: String,
    required: true
  },
  // Contact entered by dispatch stays with this delivery snapshot.
  customerPhone: { type: String, trim: true, default: '' },
  // Set when this delivery was auto-imported from the real Matter
  // subscription platform (services/matterDeliveryImportService.js,
  // jobs/importMatterDeliveries.js) — the Matter subscription_id it came
  // from, as a string (matches Customer.matterSubscriptionId's type). Null
  // for every manually-entered/CSV-imported delivery, i.e. almost all
  // existing rows.
  matterSubscriptionId: {
    type: String,
    default: null,
    index: true
  },
  matterCustomerId: { type: String, default: null, index: true },
  // Immutable identity for newly imported subscription/service-day obligations.
  // Not derived from editable scheduledTime and absent on historical/manual jobs.
  matterImportKey: { type: String, immutable: true },
  matterImportCustomerKey: { type: String, immutable: true },
  matterImportSourceCustomerKey: { type: String, immutable: true },
  // Independent of editable delivery names, times and subscription references.
  // Never reprice completed work from a newer subscription.
  matterRevenue: { type: mongoose.Schema.Types.Mixed, default: undefined, select: false },
  matterBookingObservations: { type: [mongoose.Schema.Types.Mixed], default: undefined, immutable: true, select: false },
  matterSource: { fetchedAt: Date, updatedAt: String, effectiveState: String, pinSource: String },
  // Matter's own id for the saved address this delivery goes to
  // (customer_addresses[].id, as a string) — a stable identity for "this
  // place", unlike customerId (a customer can have several addresses) or the
  // free-text `address`. Pin corrections only propagate between deliveries
  // that share it (see POST /:id/manual-coords). Null for manual/CSV
  // deliveries and for rows created before this field existed — those never
  // match anything. Cleared automatically if the address text is edited (see
  // the hooks below), since the id no longer describes the new text.
  addressId: {
    type: String,
    default: null
  },
  // Change scheduledTime to be within the delivery window
  scheduledTime: {
    type: Date,
    required: true
  },
  deliveredTime: Date,
  driver: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: false,
    default: null
  },
  // Position of this delivery within the assigned driver's route for the
  // day, as computed by the route optimizer (server/optimizer/solve_routes.py).
  // Null means no route has been computed for this delivery yet — driver
  // lists fall back to sorting by scheduledTime in that case.
  routeOrder: {
    type: Number,
    default: null
  },
  routeOptimizedAt: {
    type: Date,
    default: null
  },
  // Internal acknowledgments of reviewed plans with no business changes.
  routePlanNoOpIds: { type: [String], default: undefined, select: false },
  // Set on a bike's second-trip deliveries: the van↔bike meeting where the
  // bike collects them. Null for everything else.
  handoff: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Handoff',
    default: null
  },
  company: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
    default: 'Matter'
  },
  otherCompany: String,
  type: {
    type: String,
    enum: ['Delivery', 'Task', 'Collection'],
    default: 'Delivery'
  },
  taskType: {
    type: String,
    enum: ['Bag Collection', 'Purchase', 'Inspection'],
    required: false
  },
  address: String,
  addressDetails: {
    // The saved address's own label from the source system (e.g. Matter's
    // "Home"/"Work") — distinct from locationType below, which is Villa vs
    // Apartment.
    label: String,
    city: String,
    area: String,
    street: String,
    additionalDetails: String,
    sourceCategory: String,
    category: String,
    unit: String,
    additional_details: String,
    coordinates: { lat: Number, lng: Number },
    building: String,
    floor: String,
    apartment: String,
    // This saved address's own status at the source (e.g. Matter's
    // "active"/"inactive" for that customer_address entry) — distinct from
    // the delivery's own top-level `status` (pending/assigned/delivered/...).
    addressStatus: String,
    // Category of the delivery location, settable from the bulk import sheet
    // (a "Location Type" column, or a batch-wide default) and from manual entry.
    locationType: {
      type: String,
      // Must explicitly include null — its own default value — or Mongoose's
      // enum validator rejects it on full-document validation (re-saving ANY
      // existing delivery that still has the default, which is ~all of them,
      // e.g. via the manual pin-correction endpoint's delivery.save()).
      enum: ['Villa', 'Apartment', null],
      default: null
    }
  },
  notes: String,
  zone: {
    type: String,
    required: false
  },
  gpsLocation: {
    lat: Number,
    lng: Number,
    link: String
  },
   bagAssignment: {
    bagId: {
      type: String,
      required: false
    },
    assignedAt: {
      type: Date,
      required: false
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false
    },
    returnedAt: {
      type: Date,
      required: false
    },
    status: {
      type: String,
      enum: ['assigned', 'delivered', 'returned'],
      default: 'assigned'
    }
  },
  // Set when a customer-facing field (address, schedule, notes, pin, etc.)
  // is edited AFTER a driver was already assigned, so the driver app can
  // surface a "this changed since you were assigned" banner. Cleared when
  // the assigned driver explicitly acknowledges it.
  changeFlag: {
    active: { type: Boolean, default: false },
    changedAt: Date,
    changedFields: [String],
    note: String,
    acknowledgedAt: Date,
    acknowledgedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }
  },
  status: {
    type: String,
    enum: ['pending', 'assigned', 'on_route', 'picked_up', 'delivered', 'failed', 'completed', 'collected', 'cancelled'],
    default: 'pending'
  },
  collectionDetails: {
    attemptedAt: Date,
    completionReceipt: { eventId: String, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, actorName: String, noBagsAvailable: Boolean, occurredAt: Date, receivedAt: Date },
    manualReport: { identity: String, eventId: String, businessDate: String, outcome: String, occurredAt: Date, timePrecision: String, sourceUrl: String, reason: String, photoMissingReason: String, photoSha256: String, recordedAt: Date, recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, recordedByName: String, driverName: String, previousScheduledTime: Date, previousDriver: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, previousStatus: String },
    bagIds: [String],
    collectedAt: Date,
    collectedPhotoUrl: String,
    noBagsAvailable: {
      type: Boolean,
      default: false
    }
  },
  // Refund intent at request creation; does not execute or approve a refund.
  collectionRequest: {
    customerSource: { type: String, enum: ['internal', 'manual'] },
    phone: String,
    depositAlreadyRefunded: Boolean, // Legacy declaration only; never reinterpret as a refund request.
    refundRequestedAfterCollection: Boolean,
    editHistory: [{ _id: false, eventId: String, previousRefundRequested: Boolean, refundRequested: Boolean, reason: String, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, actorName: String, timestamp: Date }],
    duplicateReason: String,
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    recordedAt: Date
  },
  completedAt: Date,
  collectionRefund: {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    ownerName: String,
    dueDate: String,
    assignmentHistory: [{ _id: false, eventId: String, owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, ownerName: String, dueDate: String, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, actorName: String, timestamp: Date }],
    status: { type: String, enum: ['pending', 'not_refunded', 'refunded'] },
    version: Number,
    depositKey: String,
    reference: String,
    method: { type: String, enum: ['card', 'bank_account'] },
    note: String,
    updatedAt: Date,
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedByName: String,
    history: [{ _id: false, eventId: String, status: String, reference: String, method: { type: String, enum: ['card', 'bank_account'] }, note: String, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, actorName: String, actorType: String, actorEmail: String, timestamp: Date }]
  },
  lateMinutes: {
    type: Number,
    default: 0
  },
  earlyMinutes: {
  type: Number,
  default: 0
},
deliveryType: {
  type: String,
  enum: ['early', 'on-time', 'late'],
  default: 'on-time'
},
   proof: {
    images: [String], // This should store URLs, not base64
    photoUrl: String, // Primary photo URL (kept in sync with images[0])
    signature: String,
    bagId: String,
    bagIds: [String],
    bagScanCodes: [String],
    bagAcquisitions: { type: [new mongoose.Schema({ orderId:String, bagId:String, method:{type:String,enum:['qr','manual']}, scannedAt:Date }, {_id:false})], default:undefined },
    scannedBags: [String],
    returnedBags: [String],
    bagEventId: String,
    qrSkipped: Boolean,
    type: { type: String },
    timestamp: Date,
    photoCapturedAt: Date,
    photoSource: { type: String, enum: ['camera', 'upload', 'unknown'] },
    receivedAt: Date,
    location: {
      lat: Number,
      lng: Number,
      address: String
    },
    notes: String,
    verified: Boolean,
    deliveryMethod: String
  },

  // Set by an authenticated completion and read only by the versioned feed.
  fleetProofReceipt: { select: false, type: new mongoose.Schema({
    actorId: String, photoCaptureSha256: String, receivedAt: Date, handsetSha256: String,
    handsetFix: { type: new mongoose.Schema({version:Number,observedAt:Date,accuracyMetres:Number,sha256:String}, { _id: false }), default:undefined },
  }, { _id: false }) },
    
  // Failed driver completion: retain only the bag references needed to trace
  // a rejected scan, without treating it as a completed delivery or proof.
  completionFailure: {
    at:Date,
    driver:{type:mongoose.Schema.Types.ObjectId,ref:'User'},
    statusCode:Number,
    bagId:String,
    message:String,
    codes:[{_id:false,source:String,code:String}],
  },
  // Server-owned tracker evidence, separate from the driver's proof and KPI.
  trackerVisit: {
    geofenceId: String,
    geofenceName: String,
    businessDate: String,
    vehicleNo: String,
    driverId: String,
    lat: Number,
    lng: Number,
    radiusMetres: Number,
    arrivedAt: Date,
    departedAt: Date,
    photoCapturedAt: Date,
    visitCount: Number,
    status: String,
    needsReview: Boolean,
    checkedAt: Date,
    evidenceSource: String,
    assignmentEvidence: { type: String, enum: ['dated_tracked', 'dated_untracked', 'dated_unconfirmed'] },
    gpsSampleCount: Number,
    gpsMethod: String,
    gpsQualityReasons: [String],
    errorStage: String,
    errorCode: String,
  },
  // Server-owned evidence preserved across proof resets and changes to verification.
  trackerVisitGpsBaseline: {
    recordedAt: Date,
    evidence: mongoose.Schema.Types.Mixed,
    beforeFleet: { select: false, type: new mongoose.Schema({
      recordedAt: Date, evidence: mongoose.Schema.Types.Mixed,
    }, { _id: false }) },
  },
  timeline: [{
    status: String,
    timestamp: {
      type: Date,
      default: Date.now
    },
    notes: String,
    timestampMeaning: String,
    actor: { type: new mongoose.Schema({ id: String, name: String }, { _id: false, id: false }), default: undefined },
    oldValues: mongoose.Schema.Types.Mixed,
    newValues: mongoose.Schema.Types.Mixed,
    operationId: String,
    changedFields: { type: [String], default: undefined },
    changeId: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryChange' },
  }],
  complaint: {
    hasComplaint: { type: Boolean, default: false },
    details: String,
    complaintType: String,
    remarks: String,
    resolved: { type: Boolean, default: false },
    reportedAt: { type: Date },
    compensation: {
      type: { type: String, enum: ['refund', 'extra_day'], required: false },
      amount: { type: Number, required: false },
      days: { type: Number, required: false }
    }
  },
  
}, {
  timestamps: true,
  toJSON: { transform: hideFleetProofReceipt },
  toObject: { transform: hideFleetProofReceipt },
});

// One recorded AED 155 deposit refund per customer in the collection tracker.
deliverySchema.index({ 'collectionRefund.depositKey': 1 }, { unique: true, sparse: true });
deliverySchema.index({ 'collectionDetails.manualReport.identity': 1 }, { unique: true, sparse: true });
// Index for better query performance
deliverySchema.index({ scheduledTime: 1 });
for (const [field, name] of MATTER_IMPORT_IDENTITIES) {
  deliverySchema.index({ [field]: 1 }, { name, unique: true,
    partialFilterExpression: { [field]: { $type: 'string' } } });
}
deliverySchema.index({ driver: 1, status: 1 });
deliverySchema.index({ customerId: 1 });
deliverySchema.index({ driver: 1, scheduledTime: 1 }); // For getDriverTodaysDeliveries query
deliverySchema.index({ company: 1, zone: 1 }); // For bulk filtering by company/zone
deliverySchema.index({ status: 1, scheduledTime: 1 }); // For status queries with time range
deliverySchema.index({ driver: 1, type: 1 }); // For per-driver all-time stats (GET /api/users/drivers)
deliverySchema.index({ customerId: 1, addressId: 1, scheduledTime: 1 }); // Pin-correction propagation (same customer + address id, future jobs)

// Editing a delivery's address text makes its addressId stale — it would still
// point at the old saved address. Drop the id unless the same write sets one.
deliverySchema.pre('validate', async function clearStaleAddressOnSave() {
  if (this.isNew || !this.isModified('address')) return;
  const original = await this.constructor.findById(this._id)
    .select('address addressId addressDetails gpsLocation').session(this.$session() ?? null).lean();
  if (!original) return;
  const fields = { address: this.address };
  for (const key of ['addressId', 'addressDetails', 'gpsLocation']) {
    if (this.isModified(key)) fields[key] = this.get(key);
  }
  sanitizeDeliveryAddressEdit(original, fields);
  for (const [key, value] of Object.entries(fields)) this.set(key, value);
});

deliverySchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], async function clearStaleAddressOnUpdate() {
  const update = this.getUpdate();
  if (!update || Array.isArray(update)) return;
  // Mongoose casts plain dispatcher updates to $set only AFTER middleware.
  for (const key of Object.keys(update)) {
    if (!key.startsWith('$')) {
      update.$set ||= {};
      update.$set[key] = update[key];
      delete update[key];
    }
  }
  const set = update.$set;
  if (!set || !Object.prototype.hasOwnProperty.call(set, 'address')) return;
  // Bulk edits cannot share one old address; invalidate dependent fields
  // conservatively unless the caller supplies replacements.
  const original = this.op === 'updateMany' ? null : await this.model.findOne(this.getQuery())
    .select('address addressId addressDetails gpsLocation').session(this.getOptions().session ?? null).lean();
  sanitizeDeliveryAddressEdit(original, set);
});

// Ordinary administrative proof replacements cannot inherit a driver receipt.
// A background address-label edit leaves the photographed coordinates intact.
deliverySchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], function clearReplacedFleetProof() {
  const update = this.getUpdate();
  if (!update || Array.isArray(update)) return;
  const evidencePath = path => typeof path === 'string' && (path === 'proof'
    || /^proof\.(?:photoUrl|images|photoCapturedAt|photoSource|receivedAt|timestamp)(?:\.|$)/.test(path));
  const replacesProof = Object.entries(update).some(([operator, values]) => operator.startsWith('$') && values
    && Object.entries(values).some(([path, target]) => evidencePath(path) || (operator === '$rename' && evidencePath(target))));
  if (replacesProof) {
    update.$unset ??= {};
    update.$unset.fleetProofReceipt = '';
  }
});

// Automatic zone rules (config/zoneRules.js): emirate Abu Dhabi, or zone
// "Dubai South", -> zone "Abu Dhabi". Enforced here so it holds on every path:
// create / bulk insert / save all run 'validate'; the update hook covers
// findByIdAndUpdate-style edits (applyChangesToDelivery, dispatcher edits).
deliverySchema.pre('validate', function applyZoneRulesOnValidate(next) {
  const zone = applyZoneRules({ zone: this.zone, city: this.addressDetails?.city });
  if (zone !== this.zone) this.zone = zone;
  next();
});

deliverySchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], async function applyZoneRulesOnUpdate() {
  const update = this.getUpdate();
  const set = update && update.$set;
  if (!set) return;

  const cityInUpdate = set['addressDetails.city'] ?? set.addressDetails?.city;
  const touchesZone = Object.prototype.hasOwnProperty.call(set, 'zone');
  if (!touchesZone && cityInUpdate === undefined) return;

  // The emirate being set now, else (single-document edits only) the one on file.
  let city = cityInUpdate;
  if (city === undefined && !Object.prototype.hasOwnProperty.call(set, 'addressDetails') && this.op !== 'updateMany') {
    const existing = await this.model.findOne(this.getQuery()).select('addressDetails.city').session(this.getOptions().session ?? null).lean();
    city = existing?.addressDetails?.city;
  }

  if (touchesZone) {
    set.zone = applyZoneRules({ zone: set.zone, city });
  } else if (isAbuDhabiEmirate(city)) {
    set.zone = ABU_DHABI_ZONE; // emirate changed to Abu Dhabi without a zone in the same edit
  }
});

deliverySchema.methods.updateStatus = async function (status, notes, location, { actor, operationId, session } = {}) {
  this.status = status;

  if (status === 'delivered') {
    this.deliveredTime = new Date();
    Object.assign(this, completionTiming(this.scheduledTime, this.deliveredTime));
  }

  const parsedLocation =
    typeof location === 'string'
      ? (() => {
          try {
            return JSON.parse(location);
          } catch (error) {
            return null;
          }
        })()
      : location;

  this.timeline.push({
    status,
    notes,
    timestamp: new Date(),
    ...(operationId ? { actor, operationId, timestampMeaning: 'recorded_action' } : {}),
  });

  if (parsedLocation && typeof parsedLocation === 'object') {
    // Owner (2026-10-10, enforced on this legacy completion path too):
    // driver phone coordinates must never move the customer's saved pin.
    if (!this.proof) this.proof = {};
    this.proof.location = {
      lat: parsedLocation.latitude ?? parsedLocation.lat ?? null,
      lng: parsedLocation.longitude ?? parsedLocation.lng ?? null,
      address: parsedLocation.address,
    };
  }

  return session ? this.save({ session }) : saveReportingDelivery(this);
};

deliverySchema.statics.getDriverTodaysDeliveries = function (driverId) {
  // Use environment variable for timezone offset (UAE = UTC+4 = 240 minutes)
  const TIMEZONE_OFFSET_MINUTES = parseInt(process.env.LOCAL_TIMEZONE_OFFSET_MINUTES || '240', 10);
  const uaeOffset = TIMEZONE_OFFSET_MINUTES * 60 * 1000; // Convert to milliseconds
  
  const nowUTC = new Date();
  const nowUAE = new Date(nowUTC.getTime() + uaeOffset);
  
  // Get today's date string in UAE timezone (YYYY-MM-DD)
  const todayStringUAE = nowUAE.toISOString().split('T')[0];
  
  // Convert UAE midnight to UTC for database query
  const uaeMidnight = new Date(todayStringUAE + 'T00:00:00.000Z');
  const startOfDay = new Date(uaeMidnight.getTime() - uaeOffset); // Convert back to UTC
  let endOfDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000 - 1); // 23:59:59 UTC

  // Env-based controls for next-day visibility
  const ENABLE_EARLY_NEXT_DAY = String(process.env.ENABLE_EARLY_NEXT_DAY || '1') === '1';
  const NEXT_DAY_AVAILABLE_HOUR = parseInt(process.env.NEXT_DAY_AVAILABLE_HOUR || '16', 10);

  // If enabled and local time >= cutoff hour, include tomorrow's deliveries as available
  // Extend the query window to end of tomorrow
  //
  // IMPORTANT: nowUAE's epoch already encodes UAE wall-clock time as if it
  // were UTC (that's what the +uaeOffset shift above is for — same trick
  // used for todayStringUAE/startOfDay). It must be read with getUTCHours()
  // here, not getHours() — getHours() additionally applies the SERVER
  // PROCESS's own OS timezone on top, which silently breaks this check on
  // any server not literally configured for TZ=UTC. That's exactly why this
  // "show tomorrow's deliveries after 4pm" feature wasn't actually kicking
  // in: this server isn't running in UTC, so the old getHours() read was
  // several hours off from the real UAE hour and rarely/never crossed the
  // NEXT_DAY_AVAILABLE_HOUR threshold — drivers only saw next-day deliveries
  // once real UAE midnight passed and they became "today" outright.
  if (ENABLE_EARLY_NEXT_DAY && nowUAE.getUTCHours() >= NEXT_DAY_AVAILABLE_HOUR) {
    endOfDay = new Date(startOfDay.getTime() + 48 * 60 * 60 * 1000 - 1); // end of tomorrow (UTC)
  }

  return this.find({
    driver: driverId,
    scheduledTime: {
      $gte: startOfDay,
      $lte: endOfDay
    },
    status: { $in: ['pending', 'assigned', 'on_route', 'picked_up', 'delivered', 'failed', 'completed', 'collected'] }
  }).sort({ routeOrder: 1, scheduledTime: 1 });
};

export default mongoose.model('Delivery', deliverySchema);
