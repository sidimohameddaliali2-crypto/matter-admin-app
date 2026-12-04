import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: String,
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  clientId: { type: String, required: true },
  runId: { type: String, required: true },
  latitude: Number,
  longitude: Number,
  accuracy: Number,
  speed: Number,
  heading: Number,
  recordedAt: { type: Date, required: true },
  receivedAt: { type: Date, required: true },
  fingerprint: { type: String, required: true },
}, { versionKey: false });
schema.index({ driver: 1, recordedAt: 1, _id: 1 });

export default mongoose.model('DriverLocationPoint', schema);
