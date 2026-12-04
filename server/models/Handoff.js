import mongoose from 'mongoose';

const handoffSchema = new mongoose.Schema({
  type: { type: String, enum: ['van_handoff', 'kitchen_return'], default: 'van_handoff' },
  van: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: false },
  bike: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  date: { type: String, required: true },
  meetingPoint: {
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    name: String,
    poiType: String,
    osmId: String
  },
  plannedVanArrivalSeconds: Number,
  plannedBikeArrivalSeconds: Number,
  expectedWaitSeconds: Number,
  plannedBikeDepartSeconds: Number,
  detourSeconds: Number,
  vanReason: String,
  vanAfterRouteOrder: Number,
  bikeAfterRouteOrder: Number,
  deliveryIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Delivery' }],
  status: {
    type: String,
    enum: ['planned', 'van_arrived', 'bike_arrived', 'completed', 'cancelled'],
    default: 'planned'
  },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

handoffSchema.index({ bike: 1, date: 1 });
handoffSchema.index({ van: 1, date: 1 });

export default mongoose.model('Handoff', handoffSchema);
