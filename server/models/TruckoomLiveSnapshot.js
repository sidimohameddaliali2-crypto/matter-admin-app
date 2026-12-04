import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: String,
  requestId: String,
  nextRequestAt: Date,
  fetchedAt: Date,
  vehicles: [mongoose.Schema.Types.Mixed],
  sourceReceipt: mongoose.Schema.Types.Mixed,
  captureEvidenceStatus: String,
});
export default mongoose.model('TruckoomLiveSnapshot', schema);
