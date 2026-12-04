import { CUSTOMER_RADIUS_METRES } from '../services/truckoomVisitRules.js';
import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  customerId: String,
  lat: Number,
  lng: Number,
  radiusMetres: { type: Number, default: CUSTOMER_RADIUS_METRES },
  truckoomId: String,
  businessDate: { type: String, index: true },
  deletedAt: Date,
}, { timestamps: true });

export default mongoose.model('CustomerGeofence', schema);
