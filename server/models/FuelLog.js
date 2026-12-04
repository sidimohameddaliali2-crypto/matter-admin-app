import mongoose from 'mongoose';

const fuelLogSchema = new mongoose.Schema(
  {
    vehicle: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
      required: true,
      index: true
    },
    date: {
      type: Date,
      default: Date.now,
      index: true
    },
    amount: {
      type: Number,
      required: true,
      min: 0
    },
    currency: {
      type: String,
      default: 'AED',
      trim: true,
      uppercase: true
    },
    liters: {
      type: Number,
      min: 0,
      default: null
    },
    odometer: {
      type: Number,
      min: 0,
      default: null
    },
    station: {
      type: String,
      trim: true,
      maxlength: 120
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    }
  },
  {
    timestamps: true
  }
);

fuelLogSchema.index({ vehicle: 1, date: -1 });

export default mongoose.model('FuelLog', fuelLogSchema);
