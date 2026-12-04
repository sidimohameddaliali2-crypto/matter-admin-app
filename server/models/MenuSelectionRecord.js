import mongoose from 'mongoose';

const menuSelectionRecordSchema = new mongoose.Schema({
  weeklyMenuId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WeeklyMenu',
    required: true,
    index: true
  },
  customer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Customer',
    index: true
  },
  email: {
    type: String,
    required: true,
    index: true,
    lowercase: true,
    trim: true
  },
  matterEmail: { type: String, lowercase: true, trim: true },
  legacyStorageEmail: String,
  matterCustomerId: { type: String, index: true },
  customerId: {
    type: String,
    index: true
  },
  firstName: String,
  lastName: String,
  mealExclusion: String,
  matterSubscriptionId: String,

  selectedMeals: [{
    matterSubscriptionId: String,
    isUpcomingPlan: { type: Boolean, default: false },
    date: Date,
    mealType: {
      type: String,
      enum: ['breakfast', 'main', 'snack']
    },
    menuItemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MenuItem'
    },
    mealName: String,
    description: String,
    slotNumber: Number,
    proteinChoice: String,
    vegChoice: String,
    carbChoice: String,
    sauceChoice: String,
    manualProteinType: {
      type: String,
      enum: ['', 'chicken', 'beef', 'fish'],
      default: ''
    },
    quantity: {
      type: Number,
      default: 1,
      min: 1
    },
    carbVegPreference: { type: String, enum: ['kept', 'replace'] },
    carbVegAction: {
      type: String,
      enum: ['kept', 'replace']
    },
    carbVegConflict: [String],
    carbConflict: [String],
    vegConflict: [String],
    keptCarbConflict: { type: [String], default: undefined },
    keptVegConflict: { type: [String], default: undefined },
    snackMacros: {
      C: Number,
      P: Number,
      F: Number
    },
    fallbackSnackRecipeId: String,
    fallbackSnackRecipeVersion: String,
    isAutoAssigned: {
      type: Boolean,
      default: false
    },
    coreDeliveryFoodDay: { type: Number, enum: [1, 2] },
    coreDeliverySnackSlot: { type: Number, min: 0 },
    needsSauceChange: {
      type: Boolean,
      default: false
    },
    needsGarnishChange: {
      type: Boolean,
      default: false
    },
    sauceConflict: [String],
    garnishConflict: [String],
    remark: {
      type: String,
      default: ''
    },
    preferenceConflict: { type: [String], default: undefined },
    exclusionConflict: [String]
  }],

  dayNotes: [{
    date: { type: String, required: true },
    note: { type: String, required: true }
  }],

  skippedDays: [{
    resumedAt: Date,
    date: { type: String },
    pauseStatus: {
      type: String,
      enum: ['pending', 'success', 'already_paused', 'failed', 'declined'],
      default: 'pending'
    },
    resumeDate: { type: String },
    subscriptionId: { type: String },
    error: { type: String },
    processedAt: { type: Date }
  }],

  kitchenAudit: [{ date: String, action: String, at: Date, subscriptionId: String, reason: String }],
  kitchenAllergyConfirmations: { select: false, type: [{
    _id: false,
    fingerprint: String,
    mealId: String,
    mealName: String,
    date: String,
    subscriptionId: String,
    conflicts: [String],
    note: String,
    actorId: String,
    actorName: String,
    at: Date,
  }] },
  unpausedDays: [{
    date: String,
    resumeDate: String,
    subscriptionId: String,
    unpausedAt: Date
  }],

  kitchenEditRevision: { type: Number, default: 0 },
  kitchenAutoHolds: [{ _id: false, date: String, at: Date, actorId: String, actorName: String }],
  kitchenLastMealEdit: { action: String, date: String, at: Date, actorName: String, summary: String },
  submittedAt: {
    type: Date,
    default: Date.now
  }
  ,
  macros: {
    total: {
      C: Number,
      P: Number,
      F: Number,
      calories: Number
    },
    presets: {
      breakfast: {
        C: Number,
        P: Number,
        F: Number
      },
      snack: {
        C: Number,
        P: Number,
        F: Number
      }
    },
    perMeal: [{ C: Number, P: Number, F: Number, V: Number }]
  }
}, {
  timestamps: true
});

menuSelectionRecordSchema.index(
  { weeklyMenuId: 1, customer: 1 },
  { unique: true, partialFilterExpression: { customer: { $type: 'objectId' } } }
);

menuSelectionRecordSchema.index({ weeklyMenuId: 1, matterCustomerId: 1 }, { unique: true, partialFilterExpression: { matterCustomerId: { $type: 'string' } } });

export default mongoose.model('MenuSelectionRecord', menuSelectionRecordSchema);
