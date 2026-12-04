import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  date: { type: String, required: true, index: true },
  kind: { type: String, enum: ['import', 'review'], default: 'import' },
  scope: { type: String, enum: ['date', 'all_future'], default: 'date' },
  scheduleKey: { type: String, unique: true, sparse: true },
  activeKey: { type: String, unique: true, sparse: true },
  status: { type: String, enum: ['queued', 'running', 'completed', 'incomplete', 'failed'], required: true },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  owner: String,
  leaseUntil: Date,
  startedAt: Date,
  finishedAt: Date,
  progress: mongoose.Schema.Types.Mixed,
  result: mongoose.Schema.Types.Mixed,
  message: String
}, { timestamps: true });
schema.index({ date: 1, createdAt: -1 });
schema.index({ scope: 1, createdAt: -1 });
schema.index({ status: 1, createdAt: 1 });
schema.index({ status: 1, leaseUntil: 1 });
export default mongoose.model('MatterImportJob', schema);
