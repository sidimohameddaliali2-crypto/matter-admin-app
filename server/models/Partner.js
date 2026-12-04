import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const partnerContactSchema = new mongoose.Schema({
  fullName: { type: String, trim: true, default: '' },
  email: { type: String, trim: true, lowercase: true, default: '',
    match: [/^$|^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid contact email address'] },
  phone: { type: String, trim: true, default: '' }
}, { _id: false });

const partnerSchema = new mongoose.Schema({
  businessName: { type: String, required: true, trim: true },
  accountCategory: { type: String, enum: ['retail', 'member', 'partner'], default: 'partner' },
  businessType: {
    type: String,
    enum: ['cafe', 'gym', 'restaurant', 'other'],
    required: true
  },
  contactName: { type: String, required: true, trim: true },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },
  password: { type: String, required: true, select: false },
  phone: { type: String, default: '' },
  pointOfContact: { type: partnerContactSchema, default: undefined, validate: { validator: value => value !== null, message: 'Contact must be an object; leave its fields blank to clear it' } },
  financeContact: { type: partnerContactSchema, default: undefined, select: false, validate: { validator: value => value !== null, message: 'Contact must be an object; leave its fields blank to clear it' } },
  ownerContact: { type: partnerContactSchema, default: undefined, select: false, validate: { validator: value => value !== null, message: 'Contact must be an object; leave its fields blank to clear it' } },
  address: { type: String, default: '' },
  minimumOrder: { type: Number, default: 0, min: 0 },
  defaultDeliveryTime: { type: String, default: null },
  profilePicture: { type: String, default: '' },
  memberInviteToken: { type: String, unique: true, index: true, sparse: true },
  menuSelectionEnabled: { type: Boolean, default: false },
  presetMacros: {
    C: { type: Number, default: 0 },
    P: { type: Number, default: 0 },
    F: { type: Number, default: 0 }
  },
  isActive: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  lastLogin: Date
}, { timestamps: true });

partnerSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

partnerSchema.methods.correctPassword = async function (candidate) {
  return bcrypt.compare(candidate, this.password);
};

export default mongoose.model('Partner', partnerSchema);
