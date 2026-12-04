import mongoose from 'mongoose';

const memberSchema = new mongoose.Schema({
  partner: { type: mongoose.Schema.Types.ObjectId, ref: 'Partner', required: true, index: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  dietaryExclusions: { type: String, default: '' },
  isActive: { type: Boolean, default: true },
  lastLogin: Date
}, { timestamps: true });

memberSchema.index({ partner: 1, email: 1 }, { unique: true });

export default mongoose.model('Member', memberSchema);
