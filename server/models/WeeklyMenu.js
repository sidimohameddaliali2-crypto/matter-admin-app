import mongoose from 'mongoose';
import { FIXED_SELECTION_DEADLINES } from '../config/selectionDeadlines.js';

const breakfastPresetSchema = new mongoose.Schema({
  breakfastName: { type: String, default: '' },
  C: { type: Number, default: 0 },
  P: { type: Number, default: 0 },
  F: { type: Number, default: 0 },
  V: { type: Number, default: 80 },
  isLargeBreakfast: { type: Boolean, default: false }
}, { _id: false });

const snackOptionSchema = new mongoose.Schema({
  name: { type: String, required: true },
  exclusions: { type: [String], default: [] },
  C: { type: Number, default: 0 },
  P: { type: Number, default: 0 },
  F: { type: Number, default: 0 }
}, { _id: false });

const mainMealOptionSchema = new mongoose.Schema({
  name: { type: String, required: true },
  type: { type: String, enum: ['chicken', 'beef', 'fish'], required: true },
  exclusions: { type: [String], default: [] }
}, { _id: false });

const breakfastOptionSchema = new mongoose.Schema({
  name: { type: String, required: true },
  exclusions: { type: [String], default: [] }
}, { _id: false });

const matterCoreMealOptionSchema = new mongoose.Schema({
  name: { type: String, required: true }
}, { _id: false });

const weeklyMenuSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true
  },
  description: String,
  
  startDate: {
    type: Date,
    required: true
  },
  endDate: {
    type: Date,
    required: true
  },
  
  meals: [{
    date: Date,
    mealType: {
      type: String,
      enum: ['breakfast', 'main', 'snack']
    },
    items: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MenuItem'
    }]
  }],
  
  mealPlans: [{
    type: String,
    enum: ['Standard', 'Customized', 'Premium', 'Vegan', 'Keto', 'Paleo', 'Bodybuilder', 'Lean 2 Meal', 'Lean 3 Meal', 'Thrive 2 Meal', 'Thrive 3 Meal', 'Perform 2 Meal', 'Perform 3 Meal']
  }],
  
  shareLink: {
    shortToken: String,
    token: {
      type: String,
      unique: true,
      index: true
    },
    createdAt: Date,
    expiresAt: Date,
    isActive: {
      type: Boolean,
      default: true
    }
  },
  
  isPublished: {
    type: Boolean,
    default: false
  },
  isActive: {
    type: Boolean,
    default: true
  },
  
  selectionDeadlines: {
    type: [{
      deliveryDay: {
        type: String,
        enum: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
      },
      daysBefore: {
        type: Number,
        default: 3
      },
      deadlineTime: {
        type: String,
        default: '23:59'
      }
    }],
    default: FIXED_SELECTION_DEADLINES
  },

  enableCompletionMessage: {
    type: Boolean,
    default: false
  },
  completionMessage: {
    type: String,
    default: 'Your meal selections have been saved successfully.'
  },

  breakfastPreset: {
    type: breakfastPresetSchema,
    default: () => ({})
  },
  breakfastPresetsByName: {
    type: Map,
    of: breakfastPresetSchema,
    default: () => ({})
  },

  snackOptionsByDate: {
    type: Map,
    of: {
      first: { type: [snackOptionSchema], default: [] },
      second: { type: [snackOptionSchema], default: [] }
    },
    default: () => ({})
  },

  mainMealOptionsByDate: {
    type: Map,
    of: {
      mainMeals: { type: [mainMealOptionSchema], default: [] },
      subMeals: { type: [mainMealOptionSchema], default: [] }
    },
    default: () => ({})
  },

  breakfastOptionsByDate: {
    type: Map,
    of: [breakfastOptionSchema],
    default: () => ({})
  },

  matterCoreMealOptionsByDate: {
    type: Map,
    of: [matterCoreMealOptionSchema],
    default: () => ({})
  },

  viewCount: {
    type: Number,
    default: 0
  },
  selectionCount: {
    type: Number,
    default: 0
  },
  
  partnerBreakfastSyncRevision: { type: Number, default: 0 },

  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

weeklyMenuSchema.index({ startDate: 1, endDate: 1 });
weeklyMenuSchema.index({ 'shareLink.token': 1 });
weeklyMenuSchema.index({ 'shareLink.shortToken': 1 }, { unique: true, sparse: true });
weeklyMenuSchema.index({ isActive: 1, isPublished: 1 });

export default mongoose.model('WeeklyMenu', weeklyMenuSchema);
