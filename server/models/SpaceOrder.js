import mongoose from 'mongoose';
import { FIXED_SELECTION_DEADLINES } from '../config/selectionDeadlines.js';
import { businessOffsetMs } from '../utils/businessDate.js';

const spaceOrderSchema = new mongoose.Schema({
  space: { type: mongoose.Schema.Types.ObjectId, ref: 'Partner', required: true },
  deliveryDate: { type: Date, required: true },
  status: { type: String, enum: ['draft', 'submitted', 'locked', 'cancelled'], default: 'draft' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Partner' },
  submittedAt: Date,
  acknowledgedAt: Date,
  lockedAt: Date,
  notes: { type: String, default: '' },
  deliveryTime: { type: String, default: null },
  orderType: { type: String, enum: ['single', 'weekly'], default: 'single' },
  weekGroupId: { type: String, default: null }
}, { timestamps: true });

spaceOrderSchema.index({ space: 1, deliveryDate: 1 });
spaceOrderSchema.index({ status: 1, deliveryDate: 1 });

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const lockCutoff = (deliveryDate) => {
  const d = new Date(deliveryDate);
  const rule = FIXED_SELECTION_DEADLINES.find((r) => r.deliveryDay === DAY_NAMES[d.getUTCDay()]);
  const daysBefore = rule?.daysBefore ?? 2;
  const [hh, mm] = String(rule?.deadlineTime || '00:00').split(':').map(Number);
  const cutoff = new Date(d);
  cutoff.setUTCDate(cutoff.getUTCDate() - daysBefore);
  cutoff.setUTCHours(hh, mm, 59, 999);
  return new Date(cutoff.getTime() - businessOffsetMs());
};

export const isInLockWindow = (deliveryDate, now = new Date()) => new Date(now) > lockCutoff(deliveryDate);

export default mongoose.model('SpaceOrder', spaceOrderSchema);
