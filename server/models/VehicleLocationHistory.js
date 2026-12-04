import mongoose from 'mongoose';

const vehicleLocationHistorySchema = new mongoose.Schema({
  vehicleNo: {
    type: String,
    required: true,
    trim: true,
  },
  driver: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  latitude: {
    type: Number,
    default: null,
  },
  longitude: {
    type: Number,
    default: null,
  },
  recordedAt: {
    type: Date,
    required: true,
    default: Date.now,
  },
  gpsTime: Date,
  captureBatchId: String,
  captureRow: Number,
  sourceReceipt: mongoose.Schema.Types.Mixed,
  sourceRow: Number,
  trackerIdentity: {
    type: new mongoose.Schema({ namespace: String, deviceId: String, directoryDeviceId: String,
      candidateDeviceIds: { type: [String], default: undefined } }, { _id: false }),
  },
  trackerServerTime: Date,
  rawGpsTime: String,
  rawTrackerServerTime: String,
  speedKph: Number,
  ignition: String,
  trackerStatus: String,
  locationSource: String,
  fixAgeMs: Number,
  qualityFlags: [String],
  driverCandidates: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  driverMappingState: String,
});

vehicleLocationHistorySchema.index({ vehicleNo: 1, recordedAt: 1 });
vehicleLocationHistorySchema.index({ driver: 1, recordedAt: 1 });

export default mongoose.model('VehicleLocationHistory', vehicleLocationHistorySchema);
