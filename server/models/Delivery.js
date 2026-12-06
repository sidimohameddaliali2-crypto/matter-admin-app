import mongoose from 'mongoose';
import { driverScheduleFilter } from '../services/driverScheduleVisibility.js';
import { MATTER_IMPORT_IDENTITIES } from '../config/matterImportIdentity.js';
import { sanitizeDeliveryAddressEdit } from '../services/deliveryAddressEdit.js';
import { completionTiming } from '../utils/businessDate.js';
import { isBareCustomerPrefix } from '../services/customerIdSequence.js';
import { saveReportingDelivery } from '../services/reportingOutbox.js';
import { applyZoneRules, isAbuDhabiEmirate, ABU_DHABI_ZONE } from '../config/zoneRules.js';

function hideFleetProofReceipt(_delivery, output) {
  delete output.fleetProofReceipt;
  delete output.matterBookingObservations;
  delete output.matterBookingLineage;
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
    required: true,
    validate: {
      validator(value) { return !this.isNew || !isBareCustomerPrefix(value); },
      message: 'customerId must be a full customer code, not just CUST-'
    }
  },
  customerName: {
    type: String,
    required: true
  },
  customerPhone: { type: String, trim: true, default: '' },
  matterSubscriptionId: {
    type: String,
    default: null,
    index: true
  },
  matterCustomerId: { type: String, default: null, index: true },
  matterImportKey: { type: String, immutable: true },
  matterImportCustomerKey: { type: String, immutable: true },
  matterImportSourceCustomerKey: { type: String, immutable: true },
  matterRevenue: { type: mongoose.Schema.Types.Mixed, default: undefined, select: false },
  matterBookingObservations: { type: [mongoose.Schema.Types.Mixed], default: undefined, immutable: true, select: false },
  matterBookingLineage: { type: [mongoose.Schema.Types.Mixed], default: undefined, immutable: true, select: false },
  matterSource: { fetchedAt: Date, updatedAt: String, effectiveState: String, pinSource: String,
    pinAddressId: String, pinAddress: String, pinRecordedAt: Date },
  addressId: {
    type: String,
    default: null
  },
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
  routeOrder: {
    type: Number,
    default: null
  },
  routeOptimizedAt: {
    type: Date,
    default: null
  },
  routePlanNoOpIds: { type: [String], default: undefined, select: false },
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
    addressStatus: String,
    locationType: {
      type: String,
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
  failedStop: {
    reason: { type: String, enum: ['kitchen', 'location', 'other'] },
    reasonLabel: String,
    note: { type: String, maxlength: 1000 },
    reportedAt: Date,
    reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  status: {
    type: String,
    enum: ['pending', 'assigned', 'on_route', 'picked_up', 'delivered', 'failed', 'completed', 'collected', 'cancelled'],
    default: 'pending'
  },
  collectionDetails: {
    attemptedAt: Date,
    reportedQuantity: { type: Number, min: 0, max: 100 },
    incompleteIdentification: Boolean,
    partialReturn: Boolean,
    validatedLabelCount: Number,
    completionReceipt: { eventId: String, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, actorName: String, noBagsAvailable: Boolean, serviceDate: String, occurredAt: Date, receivedAt: Date, fingerprint: String },
    syncReview: { eventId: String, fingerprint: String, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, receivedAt: Date, occurredAt: Date, serviceDate: String, reportedQuantity: Number, incompleteIdentification: Boolean, submittedLabels: [String], bagAcquisitions: [new mongoose.Schema({ orderId:String, bagId:String, method:String, scannedAt:Date, enteredAt:Date }, {_id:false})],
      bagExceptions: [{ _id: false, subjectKey: String, bagId: String, action: String, reason: String, status: String }] },
    manualReport: { identity: String, eventId: String, businessDate: String, outcome: String, occurredAt: Date, timePrecision: String, sourceUrl: String, reason: String, photoMissingReason: String, photoSha256: String, recordedAt: Date, recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, recordedByName: String, driverName: String, previousScheduledTime: Date, previousDriver: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, previousStatus: String },
    bagIds: [String],
    collectedAt: Date,
    collectedPhotoUrl: String,
    noBagsAvailable: {
      type: Boolean,
      default: false
    }
  },
  collectionRequest: {
    previousAttemptId: { type: mongoose.Schema.Types.ObjectId, ref: 'Delivery' },
    followUpId: { type: mongoose.Schema.Types.ObjectId, ref: 'Delivery' },
    assignedServiceDates: [String],
    cohortTracked: Boolean,
    expectedQuantity: { type: Number, min: 0, max: 100 },
    expectedQuantitySource: String,
    customerSource: { type: String, enum: ['internal', 'manual'] },
    phone: String,
    depositAlreadyRefunded: Boolean,
    refundRequestedAfterCollection: Boolean,
    editHistory: [{ _id: false, eventId: String, previousRefundRequested: Boolean, refundRequested: Boolean, reason: String, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, actorName: String, timestamp: Date }],
    duplicateReason: String,
    offScheduleReason: { type: String, maxlength: 500 },
    cancellation: { reason: { type: String, maxlength: 500 }, previousStatus: String, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, actorName: String, at: Date },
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
    images: [String],
    photoUrl: String,
    signature: String,
    bagId: String,
    bagIds: [String],
    bagScanCodes: [String],
    bagAcquisitions: { type: [new mongoose.Schema({ orderId:String, bagId:String, method:{type:String,enum:['qr','manual']}, scannedAt:Date, enteredAt:Date }, {_id:false})], default:undefined },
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

  fleetProofReceipt: { select: false, type: new mongoose.Schema({
    actorId: String, photoCaptureSha256: String, receivedAt: Date, handsetSha256: String,
    handsetFix: { type: new mongoose.Schema({version:Number,observedAt:Date,accuracyMetres:Number,sha256:String}, { _id: false }), default:undefined },
  }, { _id: false }) },
    
  bagMovementExceptions: [{ _id: false, subjectKey: String, bagId: String, action: String, reason: String, status: String }],
  completionFailure: {
    at:Date,
    driver:{type:mongoose.Schema.Types.ObjectId,ref:'User'},
    statusCode:Number,
    bagId:String,
    message:String,
    codes:[{_id:false,source:String,code:String}],
  },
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

deliverySchema.index({ 'collectionRefund.depositKey': 1 }, { unique: true, sparse: true });
deliverySchema.index({ type: 1, 'collectionRequest.assignedServiceDates': 1 }, { sparse: true });
deliverySchema.index({ type: 1, scheduledTime: -1, _id: -1 }, { name: 'collection_no_bags_worklist',
  partialFilterExpression: { type: 'Collection', 'collectionDetails.noBagsAvailable': true } });
deliverySchema.index({ customerId: 1, scheduledTime: 1 }, { name: 'unique_open_linked_collection_per_day', unique: true,
  partialFilterExpression: { 'collectionRequest.previousAttemptId': { $type: 'objectId' }, status: { $in: ['pending', 'assigned', 'on_route', 'picked_up', 'failed'] } } });
deliverySchema.index({ 'collectionDetails.manualReport.identity': 1 }, { unique: true, sparse: true });
deliverySchema.index({ scheduledTime: 1 });
for (const [field, name] of MATTER_IMPORT_IDENTITIES) {
  deliverySchema.index({ [field]: 1 }, { name, unique: true,
    partialFilterExpression: { [field]: { $type: 'string' } } });
}
deliverySchema.index({ driver: 1, status: 1 });
deliverySchema.index({ customerId: 1 });
deliverySchema.index({ driver: 1, scheduledTime: 1 });
deliverySchema.index({ company: 1, zone: 1 });
deliverySchema.index({ status: 1, scheduledTime: 1 });
deliverySchema.index({ driver: 1, type: 1 });
deliverySchema.index({ customerId: 1, addressId: 1, scheduledTime: 1 });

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
  for (const key of Object.keys(update)) {
    if (!key.startsWith('$')) {
      update.$set ||= {};
      update.$set[key] = update[key];
      delete update[key];
    }
  }
  const set = update.$set;
  if (!set || !Object.prototype.hasOwnProperty.call(set, 'address')) return;
  const original = this.op === 'updateMany' ? null : await this.model.findOne(this.getQuery())
    .select('address addressId addressDetails gpsLocation').session(this.getOptions().session ?? null).lean();
  sanitizeDeliveryAddressEdit(original, set);
});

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

  let city = cityInUpdate;
  if (city === undefined && !Object.prototype.hasOwnProperty.call(set, 'addressDetails') && this.op !== 'updateMany') {
    const existing = await this.model.findOne(this.getQuery()).select('addressDetails.city').session(this.getOptions().session ?? null).lean();
    city = existing?.addressDetails?.city;
  }

  if (touchesZone) {
    set.zone = applyZoneRules({ zone: set.zone, city });
  } else if (isAbuDhabiEmirate(city)) {
    set.zone = ABU_DHABI_ZONE;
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
  return this.find({
    driver: driverId,
    ...driverScheduleFilter(),
    status: { $in: ['pending', 'assigned', 'on_route', 'picked_up', 'delivered', 'failed', 'completed', 'collected'] }
  }).sort({ routeOrder: 1, scheduledTime: 1 });
};

export default mongoose.model('Delivery', deliverySchema);
