import mongoose from 'mongoose';
import { nextCustomerId, isEmailDerivedCustomerId } from '../services/customerIdSequence.js';

const customerSchema = new mongoose.Schema({
  customerId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  email: {
    type: String,
    sparse: true,
    index: true,
    lowercase: true,
    trim: true
  },
  cpf: {
    type: String,
    sparse: true,
    index: true
  },
  firstName: String,
  lastName: String,
  phone: String,
  company: String,
  address: String,

  matterSubscriptionId: {
    type: String,
    default: null,
    index: true,
    sparse: true
  },

  matterCustomerId: {
    type: String,
    default: null,
    index: true,
    sparse: true
  },

  matterMetadata: {
    type: new mongoose.Schema({
      subscription_id: String,
      customer_id: String,
      customer_type: { type: String, default: undefined },
      customer_tags: { type: [{ _id: false, id: String, name: String, color: String }], default: undefined },
      upcoming_plan: { type: mongoose.Schema.Types.Mixed, default: undefined },
      updated_at: Date,
      fetchedAt: Date,
    }, { _id: false }),
    default: undefined,
  },

  gpsLocation: {
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    addressId: { type: String, default: null },
    source: { type: String, default: null },
    address: { type: String, default: null },
    geocodedAt: { type: Date, default: null }
  },
  macros: {
    C: { type: Number, default: 0 },
    P: { type: Number, default: 0 },
    F: { type: Number, default: 0 }
  },

  partner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Partner',
    default: null,
    index: true
  },
  unlimitedMeals: {
    type: Boolean,
    default: false
  },

  mealPerDay: {
    type: Number,
    default: 1,
    min: 0,
    max: 5
  },
  breakfastInclude: {
    type: Boolean,
    default: false
  },
  mealSnack: {
    type: Boolean,
    default: false
  },
  snackCount: {
    type: Number,
    default: 0,
    min: 0
  },
  mealPlan: {
    type: String,
    enum: ['Standard', 'Customized', 'Premium', 'Vegan', 'Keto', 'Paleo', 'Bodybuilder', 'Lean 2 Meal', 'Lean 3 Meal', 'Thrive 2 Meal', 'Thrive 3 Meal', 'Perform 2 Meal', 'Perform 3 Meal'],
    default: 'Standard'
  },
  mealExclusion: {
    type: String,
    default: ''
  },
  
  dataSource: {
    type: String,
    default: 'WebData'
  },
  
  athleatId: String,
  athleatModId: String,
  athleatSyncedAt: Date,
  uuid: String,
  
  selectedMeals: [{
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
    carbVegAction: {
      type: String,
      enum: ['kept', 'replace']
    },
    carbVegConflict: [String],
    carbConflict: [String],
    vegConflict: [String],
    needsSauceChange: {
      type: Boolean,
      default: false
    },
    needsGarnishChange: {
      type: Boolean,
      default: false
    },
    sauceConflict: [String],
    garnishConflict: [String]
  }],
  
  currentWeekMenu: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WeeklyMenu'
  },
  lastMenuSelectionDate: Date,
  
  dietaryRestrictions: [String],
  allergies: [String],
  preferences: String,
  weekend: {
    type: Boolean,
    default: false
  },
  
  planStartDate: {
    type: Date,
    default: null
  },
  cycleDuration: {
    type: Number,
    default: 0
  },
  amountPaid: {
    type: String,
    default: ''
  },
  discount: {
    type: String,
    default: ''
  },

  isActive: {
    type: Boolean,
    default: true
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

customerSchema.pre('validate', async function () {
  if (this.isNew && (!this.customerId || isEmailDerivedCustomerId(this.customerId, this.email))) {
    this.customerId = await nextCustomerId({ session: this.$session() || undefined });
  }
});

customerSchema.index({ customerId: 1 }, { unique: true });
customerSchema.index({ email: 1 }, { unique: true, sparse: true });
customerSchema.index({ athleatId: 1 }, { sparse: true });
customerSchema.index(
  { matterSubscriptionId: 1 },
  { unique: true, partialFilterExpression: { matterSubscriptionId: { $type: 'string' } } }
);

export default mongoose.model('Customer', customerSchema);
