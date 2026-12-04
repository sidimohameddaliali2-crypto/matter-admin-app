import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: String, owner: String, expiresAt: Date,
});
export default mongoose.model('TrackerSyncLease', schema);
