import mongoose from 'mongoose';

const snackPresetEntrySchema = new mongoose.Schema({
  snackName: { type: String, default: '' },
  C: { type: Number, default: 0 },
  P: { type: Number, default: 0 },
  F: { type: Number, default: 0 }
}, { _id: false });

const kitchenSnackPresetSchema = new mongoose.Schema({
  key: {
    type: String,
    required: true,
    unique: true,
    default: 'global'
  },
  presetsByName: {
    type: Map,
    of: snackPresetEntrySchema,
    default: () => ({})
  }
}, {
  timestamps: true
});

export default mongoose.model('KitchenSnackPreset', kitchenSnackPresetSchema);
