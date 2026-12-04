import mongoose from 'mongoose';

const partnerMenuItemSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  mealType: {
    type: String,
    enum: ['breakfast', 'main', 'snack', 'bowl', 'wraps-buns', 'oats'],
    required: true
  },
  description: { type: String, default: '' },
  price: { type: Number, required: true, min: 0 },
  sellingPrice: { type: Number, default: null, min: 0 },
  isAvailable: { type: Boolean, default: true },
  availableFrom: { type: Date, default: null },
  availableTo: { type: Date, default: null },
  availableDates: { type: [Date], default: undefined },
  menuSelectionDatesByMenu: { type: Map, of: [Date], default: undefined },
  breakfastSyncKey: { type: String, default: undefined },
  breakfastScheduleRevision: { type: Number, default: 0 },
  category: { type: String, default: '' },
  ingredients: { type: [String], default: [] },
  sortOrder: { type: Number, default: 0 },
  source: { type: String, enum: ['manual', 'menu-selection'], default: 'manual' }
}, { timestamps: true });

partnerMenuItemSchema.index({ mealType: 1, sortOrder: 1 });
partnerMenuItemSchema.index({ breakfastSyncKey: 1 }, { unique: true,
  partialFilterExpression: { source: 'menu-selection', mealType: 'breakfast', breakfastSyncKey: { $type: 'string' } } });

export default mongoose.model('PartnerMenuItem', partnerMenuItemSchema);
