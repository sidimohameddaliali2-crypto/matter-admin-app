import mongoose from 'mongoose';

const taggedIngredientSchema = new mongoose.Schema({
  name: { type: String, required: true },
  visible: { type: Boolean, default: true }
}, { _id: false });

const menuItemSchema = new mongoose.Schema({
  athleatId: String,
  itemDate: Date,
  mealType: {
    type: String,
    enum: ['breakfast', 'main', 'snack'],
    required: true
  },
  mealName: {
    type: String,
    required: true
  },
  mealPlan: {
    type: String,
    enum: ['Standard', 'Customized', 'Premium', 'Vegan', 'Keto', 'Paleo', 'Bodybuilder', 'Lean 2 Meal', 'Lean 3 Meal', 'Thrive 2 Meal', 'Thrive 3 Meal', 'Perform 2 Meal', 'Perform 3 Meal'],
    default: 'Standard'
  },
  
  description: String,
  ingredients: String,
  proteinSource: {
    type: String,
    default: ''
  },
  category: {
    type: String,
    enum: ['WARM', 'COLD', ''],
    default: ''
  },
  intolerances: {
    type: String,
    default: ''
  },
  garnish: {
    type: String,
    default: ''
  },
  veg: String,
  sauce: String,
  portionType: {
    type: String,
    enum: ['chicken', 'beef', 'fish', ''],
    default: ''
  },
  rotationCategory: {
    type: String,
    enum: ['main', 'sub', ''],
    default: ''
  },
  usedForCorePlan: {
    type: Boolean,
    default: false
  },
  portionIngredients: { type: [taggedIngredientSchema], default: [] },
  carbIngredients: { type: [taggedIngredientSchema], default: [] },
  vegIngredients: { type: [taggedIngredientSchema], default: [] },
  sauceIngredients: { type: [taggedIngredientSchema], default: [] },
  instructions: String,
  image: String,
  
  calories: {
    type: Number,
    default: 0
  },
  protein: {
    type: Number,
    default: 0
  },
  carbs: {
    type: String,
    default: ''
  },
  fat: {
    type: Number,
    default: 0
  },
  fiber: {
    type: Number,
    default: 0
  },
  
  allergens: [String],
  isVegan: {
    type: Boolean,
    default: false
  },
  isGlutenFree: {
    type: Boolean,
    default: false
  },
  
  cycleMeal: { type: mongoose.Schema.Types.Mixed, default: undefined },

  isAvailable: {
    type: Boolean,
    default: true
  },
  price: {
    type: Number,
    default: 0,
    min: 0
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

menuItemSchema.index({ itemDate: 1, mealType: 1 });
menuItemSchema.index({ mealPlan: 1 });

export default mongoose.model('MenuItem', menuItemSchema);
