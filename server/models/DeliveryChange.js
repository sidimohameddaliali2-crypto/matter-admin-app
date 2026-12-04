import mongoose from 'mongoose';

function hideAppliedEvidence(_change, output) {
  delete output.appliedValues;
  delete output.appliedOrderIds;
  return output;
}

const deliveryChangeSchema = new mongoose.Schema({
  customerId: {
    type: String,
    required: true,
    index: true
  },
  customerName: {
    type: String,
    required: true
  },
  customerPhone: String,
  scheduledDate: {
    type: Date,
    required: true,
    index: true
  },
  changes: {
    type: Map,
    of: mongoose.Schema.Types.Mixed,
    default: {}
  },
  status: {
    type: String,
    enum: ['pending', 'applied', 'failed', 'cancelled'],
    default: 'pending'
  },
  appliedAt: Date,
  appliedToDelivery: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Delivery'
  },
  appliedOrderIds: {type:[mongoose.Schema.Types.ObjectId], default:undefined, select:false},
  appliedValues: { type: mongoose.Schema.Types.Mixed, select: false },
  reason: String,
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: false
  },
  fileReference: String,
  matchConfidence: {
    type: Number,
    default: 0
  },
  matchingFields: [String],
  rangeBatchId: {
    type: String,
    index: true,
    required: false
  },
  rangeStartDate: Date,
  rangeEndDate: Date,
  rangeSequence: Number,
  rangeCount: Number
}, {
  timestamps: true,
  toObject: { transform: hideAppliedEvidence },
  toJSON: { transform: hideAppliedEvidence },
});

deliveryChangeSchema.index({ scheduledDate: 1, status: 1 });
deliveryChangeSchema.index({ customerId: 1, scheduledDate: 1 });
deliveryChangeSchema.index({ rangeBatchId: 1, scheduledDate: 1 });
deliveryChangeSchema.index({ appliedToDelivery: 1, status: 1 });
deliveryChangeSchema.index({ appliedOrderIds: 1, status: 1 });

export default mongoose.model('DeliveryChange', deliveryChangeSchema);