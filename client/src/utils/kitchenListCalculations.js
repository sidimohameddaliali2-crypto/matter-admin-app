import { kitchenInputErrors, KITCHEN_FORMULA_VERSION } from './kitchenIntegrity';
import { findKitchenFallbackSnackPreset } from '../constants/kitchenFallbackSnacks';

const normalizeText = (value) => String(value || '').trim().toLowerCase();

const calculateCalories = ({ C = 0, P = 0, F = 0 }) => {
  const carbs = Number(C) || 0;
  const protein = Number(P) || 0;
  const fat = Number(F) || 0;
  return Math.round((protein * 4) + (carbs * 4) + (fat * 9));
};

const getDateKey = (value) => {
  if (!value) return 'unknown-date';

  if (typeof value === 'string') {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      return `${match[1]}-${match[2]}-${match[3]}`;
    }
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, '0');
    const d = String(value.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  const y = parsed.getUTCFullYear();
  const m = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const d = String(parsed.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const isMatterCoreDoubleDay = (dateKey, deliveryDates, doubleDeliveryDates) => {
  if (Array.isArray(doubleDeliveryDates)) return Array.isArray(deliveryDates)
    && deliveryDates.includes(dateKey) && doubleDeliveryDates.includes(dateKey);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || '')) || !Array.isArray(deliveryDates)) return false;
  const [y, m, d] = dateKey.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (dow !== 1 && dow !== 3) return false;
  const dates = new Set(deliveryDates);
  const monday = Date.UTC(y, m - 1, d - (dow - 1));
  const at = (offset) => new Date(monday + offset * 86400000).toISOString().slice(0, 10);
  return dates.has(at(0)) && dates.has(at(2)) && dates.has(at(4)) && !dates.has(at(1)) && !dates.has(at(3));
};

const getProteinMealWeight = (grams) => {
  const rounded = Math.round(Number(grams) || 0);
  if (rounded < 25) return 100;
  if (rounded <= 29) return 100;
  if (rounded <= 35) return 120;
  if (rounded <= 40) return 140;
  if (rounded <= 45) return 160;
  if (rounded <= 50) return 180;
  if (rounded <= 55) return 200;
  if (rounded <= 60) return 220;
  return 240;
};

const getCarbMealWeight = (grams) => {
  const rounded = Math.round(Number(grams) || 0);
  if (rounded <= 10) return 20;
  if (rounded <= 15) return 50;
  if (rounded <= 20) return 70;
  if (rounded <= 24) return 85;
  if (rounded <= 30) return 100;
  if (rounded <= 35) return 115;
  if (rounded <= 40) return 135;
  if (rounded <= 45) return 150;
  if (rounded <= 50) return 155;
  if (rounded <= 55) return 160;
  if (rounded <= 60) return 165;
  if (rounded <= 65) return 180;
  if (rounded <= 70) return 200;
  if (rounded <= 75) return 210;
  return 225;
};

const FIXED_PLAN_MEAL_MACROS = {
  lean: { C: 35, P: 30, F: 15 },
  thrive: { C: 65, P: 40, F: 20 },
  perform: { C: 75, P: 50, F: 33 }
};

const getFixedPlanMealMacros = (planName) => {
  const match = normalizeText(planName).match(/^(lean|thrive|perform) plan [12]$/);
  return match ? { ...FIXED_PLAN_MEAL_MACROS[match[1]] } : null;
};

const normalizeBreakfastName =(value) => normalizeText(String(value || '').replace(/\s+/g, ' ').trim());

const simplifyBreakfastName = (value) => normalizeText(
  String(value || '')
    .replace(/&/g, ' and ')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
);

  const compactBreakfastName = (value) => simplifyBreakfastName(value).replace(/\s+/g, '');

const getDefaultBreakfastPreset = (preset = {}) => {
  return {
    name: String(preset.breakfastName || '').trim(),
    C: Number(preset.C) || 0,
    P: Number(preset.P) || 0,
    F: Number(preset.F) || 0,
    V: Number(preset.V) || 80,
    isLargeBreakfast: !!preset.isLargeBreakfast
  };
};

const breakfastPresetIndexCache = new WeakMap();
const getBreakfastPresetIndex = (map) => {
  let index = breakfastPresetIndexCache.get(map);
  if (index) return index;

  const bySimplifiedKey = new Map();
  const byCompactKey = new Map();
  const entries = [];
  Object.entries(map || {}).forEach(([rawKey, rawValue]) => {
    const candidateName = rawValue?.breakfastName || rawKey;
    const simplifiedCandidateKey = simplifyBreakfastName(candidateName);
    const compactCandidateKey = compactBreakfastName(candidateName);
    if (simplifiedCandidateKey && !bySimplifiedKey.has(simplifiedCandidateKey)) {
      bySimplifiedKey.set(simplifiedCandidateKey, rawValue);
    }
    if (compactCandidateKey && !byCompactKey.has(compactCandidateKey)) {
      byCompactKey.set(compactCandidateKey, rawValue);
    }
    entries.push({ simplifiedCandidateKey, compactCandidateKey, value: rawValue });
  });

  index = { bySimplifiedKey, byCompactKey, entries };
  breakfastPresetIndexCache.set(map, index);
  return index;
};

const resolveBreakfastPresetForMeal = (meal, preset = {}) => {
  const defaultPreset = getDefaultBreakfastPreset(preset);
  const map = preset?.presetsByName || {};
  const mealBreakfastName = String(
    meal?.breakfastName
    || meal?.mealName
    || meal?.menuItemName
    || meal?.menuItemId?.mealName
    || ''
  ).trim();
  const exactKey = normalizeBreakfastName(mealBreakfastName);
  const simplifiedMealKey = simplifyBreakfastName(mealBreakfastName);
  const compactMealKey = compactBreakfastName(mealBreakfastName);

  let match = exactKey ? map[exactKey] : null;

  if (!match && simplifiedMealKey) {
    const index = getBreakfastPresetIndex(map);

    match = index.bySimplifiedKey.get(simplifiedMealKey) || null;

    if (!match && compactMealKey) {
      match = index.byCompactKey.get(compactMealKey) || null;
    }

    if (!match) {
      const partialEntry = index.entries.find(({ simplifiedCandidateKey, compactCandidateKey }) => {
        if (!simplifiedCandidateKey) return false;
        return (
          simplifiedMealKey.includes(simplifiedCandidateKey)
          || simplifiedCandidateKey.includes(simplifiedMealKey)
          || (compactMealKey && compactCandidateKey && (
            compactMealKey.includes(compactCandidateKey)
            || compactCandidateKey.includes(compactMealKey)
          ))
        );
      });
      if (partialEntry) {
        match = partialEntry.value;
      }
    }
  }

  if (!match) return defaultPreset;
  return {
    name: mealBreakfastName,
    C: Number(match.C) || 0,
    P: Number(match.P) || 0,
    F: Number(match.F) || 0,
    V: Number(match.V) || 80,
    isLargeBreakfast: !!match.isLargeBreakfast
  };
};

const snackPresetIndexCache = new WeakMap();
const getSnackPresetIndex = (map) => {
  let index = snackPresetIndexCache.get(map);
  if (index) return index;

  const bySimplifiedKey = new Map();
  const byCompactKey = new Map();
  Object.entries(map || {}).forEach(([rawKey, rawValue]) => {
    const candidateName = rawValue?.snackName || rawKey;
    const simplifiedCandidateKey = simplifyBreakfastName(candidateName);
    const compactCandidateKey = compactBreakfastName(candidateName);
    if (simplifiedCandidateKey && !bySimplifiedKey.has(simplifiedCandidateKey)) {
      bySimplifiedKey.set(simplifiedCandidateKey, rawValue);
    }
    if (compactCandidateKey && !byCompactKey.has(compactCandidateKey)) {
      byCompactKey.set(compactCandidateKey, rawValue);
    }
  });

  index = { bySimplifiedKey, byCompactKey };
  snackPresetIndexCache.set(map, index);
  return index;
};

export const resolveSnackPresetForMeal = (meal, snackPresetsByName = {}) => {
  const mealSnackName = String(meal?.mealName || meal?.menuItemName || meal?.menuItemId?.mealName || '').trim();
  if (!mealSnackName) return null;
  if (meal.fallbackSnackRecipeId || meal.fallbackSnackRecipeVersion) {
    return findKitchenFallbackSnackPreset(mealSnackName, snackPresetsByName);
  }

  const exactKey = normalizeBreakfastName(mealSnackName);
  const simplifiedMealKey = simplifyBreakfastName(mealSnackName);
  const compactMealKey = compactBreakfastName(mealSnackName);

  let match = exactKey ? snackPresetsByName[exactKey] : null;

  if (!match && simplifiedMealKey) {
    const index = getSnackPresetIndex(snackPresetsByName);

    match = index.bySimplifiedKey.get(simplifiedMealKey) || null;

    if (!match && compactMealKey) {
      match = index.byCompactKey.get(compactMealKey) || null;
    }
  }

  if (!match) return null;
  return {
    C: Number(match.C) || 0,
    P: Number(match.P) || 0,
    F: Number(match.F) || 0
  };
};

export const breakfastNameHasMacros = (name, breakfastPreset) => {
  const resolved = resolveBreakfastPresetForMeal(
    { breakfastName: name },
    { presetsByName: breakfastPreset?.presetsByName || {} }
  );
  return !!resolved.name && (resolved.C + resolved.P + resolved.F) > 0;
};

export const snackNameHasMacros = (name, snackPreset) => {
  const resolved = resolveSnackPresetForMeal({ mealName: name }, snackPreset?.presetsByName || {});
  return !!resolved && (resolved.C + resolved.P + resolved.F) > 0;
};

const MATTER_CORE_WEIGHT_TO_MACROS = [
  { carbWeight: 100, proteinWeight: 100, C: 28, P: 25, F: 11 },
  { carbWeight: 150, proteinWeight: 150, C: 40, P: 40, F: 15 },
  { carbWeight: 150, proteinWeight: 200, C: 40, P: 50, F: 18 },
  { carbWeight: 200, proteinWeight: 200, C: 50, P: 50, F: 20 }
];

const lookupMatterCoreMacros = (carbWeight, proteinWeight) => {
  const roundedCarb = Math.round(carbWeight);
  const roundedProtein = Math.round(proteinWeight);
  return MATTER_CORE_WEIGHT_TO_MACROS.find(
    (row) => row.carbWeight === roundedCarb && row.proteinWeight === roundedProtein
  ) || null;
};

const getMacroAdjustment = () => 0;

const resolveProteinType = (meal) => {
  const manualProteinType = normalizeText(
    meal?.manualProteinType || meal?.proteinType || meal?.proteinSourceType || meal?.menuItemId?.portionType
  );
  if (manualProteinType === 'chicken' || manualProteinType === 'beef' || manualProteinType === 'fish') {
    return manualProteinType;
  }
  const mealName = normalizeText(meal?.proteinChoice || meal?.mealName || meal?.description);
  if (mealName.includes('chicken')) return 'chicken';
  if (mealName.includes('beef')) return 'beef';
  if (mealName.includes('fish') || mealName.includes('shrimp') || mealName.includes('salmon') || mealName.includes('seafood')) return 'fish';
  return 'other';
};

const applySequenceMultiplier = (value, positionIndex) => {
  const multiplier = Math.max(0, Number(positionIndex) || 0);
  return value - (value * 0.05 * multiplier);
};

const buildDayMealMeta = (dayMeals) => {
  const nonBreakfastMeals = dayMeals.filter((meal) => {
    const t = normalizeText(meal?.mealType);
    return t !== 'breakfast' && t !== 'snack';
  });
  const typed = nonBreakfastMeals.map((meal) => ({
    meal,
    type: resolveProteinType(meal)
  }));

  const chickenMeals = typed.filter((item) => item.type === 'chicken');
  const beefMeals = typed.filter((item) => item.type === 'beef');
  const fishMeals = typed.filter((item) => item.type === 'fish');
  const beefOrFishMeals = typed.filter((item) => item.type === 'beef' || item.type === 'fish');
  const hasChicken = chickenMeals.length > 0;
  const hasBeef = beefMeals.length > 0;
  const hasFish = fishMeals.length > 0;
  const allBeefOrFishSingleTypeDay = false;

  const positionMap = new Map();
  chickenMeals.forEach((item, index) => positionMap.set(item.meal, { group: 'chicken', index }));
  beefMeals.forEach((item, index) => positionMap.set(item.meal, { group: 'beef', index }));
  fishMeals.forEach((item, index) => positionMap.set(item.meal, { group: 'fish', index }));
  beefOrFishMeals.forEach((item, index) => {
    const existing = positionMap.get(item.meal) || {};
    positionMap.set(item.meal, { ...existing, beefFishIndex: index });
  });

  return {
    nonBreakfastCount: nonBreakfastMeals.length,
    hasBreakfast: dayMeals.some((meal) => normalizeText(meal?.mealType) === 'breakfast'),
    allBeefOrFishSingleTypeDay,
    hasChicken,
    hasBeef,
    hasFish,
    positionMap
  };
};

const calculateByProteinRule = ({
  type,
  carbsBase,
  proteinBase,
  fatsBase,
  meta,
  meal
}) => {
  const pos = meta.positionMap.get(meal) || {};

  let carbsValue = carbsBase;
  if (type === 'chicken') {
    carbsValue = carbsBase + (carbsBase * 0.0713);
    carbsValue = applySequenceMultiplier(carbsValue, pos.index);
  } else if (type === 'beef') {
    if (meta.allBeefOrFishSingleTypeDay) {
      carbsValue = carbsBase - (carbsBase * 0.0798);
      carbsValue = applySequenceMultiplier(carbsValue, pos.beefFishIndex);
    } else {
      carbsValue = carbsBase - (carbsBase * 0.0798);
      carbsValue = applySequenceMultiplier(carbsValue, pos.index);
    }
  } else if (type === 'fish') {
    if (meta.allBeefOrFishSingleTypeDay) {
      carbsValue = carbsBase - (carbsBase * 0.0798);
      carbsValue = applySequenceMultiplier(carbsValue, pos.beefFishIndex);
    } else {
      carbsValue = carbsBase - (carbsBase * 0.1098);
      carbsValue = applySequenceMultiplier(carbsValue, pos.index);
    }
  }

  let proteinValue = proteinBase;
  if (type === 'chicken') {
    proteinValue = proteinBase + (proteinBase * 0.05234);
    proteinValue = applySequenceMultiplier(proteinValue, pos.index);
  } else if (type === 'beef') {
    if (meta.allBeefOrFishSingleTypeDay) {
      proteinValue = proteinBase - (proteinBase * 0.05234);
      proteinValue = applySequenceMultiplier(proteinValue, pos.beefFishIndex);
    } else {
      proteinValue = proteinBase + (proteinBase * 0.06);
      proteinValue = applySequenceMultiplier(proteinValue, pos.index);
    }
  } else if (type === 'fish') {
    if (meta.allBeefOrFishSingleTypeDay) {
      proteinValue = proteinBase - (proteinBase * 0.05234);
      proteinValue = applySequenceMultiplier(proteinValue, pos.beefFishIndex);
    } else {
      proteinValue = proteinBase - (proteinBase * 0.06);
      proteinValue = applySequenceMultiplier(proteinValue, pos.index);
    }
  }

  let fatsValue = fatsBase;
  if (type === 'chicken') {
    fatsValue = fatsBase - (fatsBase * 0.103);
    fatsValue = applySequenceMultiplier(fatsValue, pos.index);
  } else if (type === 'beef') {
    if (meta.allBeefOrFishSingleTypeDay) {
      fatsValue = fatsBase + (fatsBase * 0.103);
      fatsValue = applySequenceMultiplier(fatsValue, pos.beefFishIndex);
    } else {
      fatsValue = fatsBase + (fatsBase * 0.103);
      fatsValue = applySequenceMultiplier(fatsValue, pos.index);
    }
  } else if (type === 'fish') {
    if (meta.allBeefOrFishSingleTypeDay) {
      fatsValue = fatsBase + (fatsBase * 0.103);
      fatsValue = applySequenceMultiplier(fatsValue, pos.beefFishIndex);
    } else {
      fatsValue = fatsBase + (fatsBase * 0.133);
      fatsValue = applySequenceMultiplier(fatsValue, pos.index);
    }
  }

  return {
    C: carbsValue,
    P: proteinValue,
    F: fatsValue
  };
};

const expandMealQuantities = (meals) => meals.flatMap((meal) => {
  const qty = Math.max(1, Math.floor(Number(meal?.quantity) || 1));
  if (qty === 1) return [meal];
  return Array.from({ length: qty }, (_, copy) => ({
    ...meal,
    quantity: 1,
    slotNumber: (Number(meal?.slotNumber) || 0) + copy
  }));
});

export const calculateKitchenListEntry = ({ customer, selectedMeals: rawSelectedMeals = [], breakfastPreset = {}, snackPreset = {} }) => {
  const selectedMeals = expandMealQuantities(rawSelectedMeals);
  const inputErrors = kitchenInputErrors(customer);
  if (inputErrors.length) {
    return {
      ...customer, calculationStatus: 'incomplete', inputErrors, formulaVersion: KITCHEN_FORMULA_VERSION,
      customerName: customer?.customerName || [customer?.firstName, customer?.lastName].filter(Boolean).join(' ') || customer?.email,
      selectedMeals: selectedMeals.map((meal) => ({ ...meal, category: meal.mealType === 'breakfast' ? 'breakfast' : meal.mealType === 'snack' ? 'snack' : 'meal', weight: null, proteinWeight: null, carbWeight: null, vegWeight: null, macros: {}, inputErrors, flags: { invalidInput: true } })),
      macros: {}, totalWeight: null, totalCalories: null, mealCount: selectedMeals.length,
    };
  }
  const snackPresetsByName = snackPreset?.presetsByName || {};
  const customerMacros = customer?.targetMacros
    || customer?.customerMacros
    || customer?.macros
    || customer?.mealMacros
    || {
      C: customer?.C,
      P: customer?.P,
      F: customer?.F
    };
  const normalizedMacros = customerMacros.total
    ? {
        C: Number(customerMacros.total.C) || 0,
        P: Number(customerMacros.total.P) || 0,
        F: Number(customerMacros.total.F) || 0
      }
    : {
        C: Number(customerMacros.C) || 0,
        P: Number(customerMacros.P) || 0,
        F: Number(customerMacros.F) || 0
      };
  const defaultBreakfast = getDefaultBreakfastPreset(breakfastPreset);
  const breakfastCarbs = Number(defaultBreakfast.C) || 0;
  const breakfastProteinRaw = Number(defaultBreakfast.P) || 0;
  const breakfastProtein = breakfastProteinRaw <= 30 ? 30 : breakfastProteinRaw;
  const breakfastFats = Number(defaultBreakfast.F) || 0;
  const isMatterCorePlan = normalizeText(customer?.planName) === 'matter core';
  const fixedPlanMealMacros = customer?.partner ? { ...FIXED_PLAN_MEAL_MACROS.lean } : null;
  const planTotalIncludesSnacks = !!getFixedPlanMealMacros(customer?.planName);
  const FIXED_PLAN_SNACK_ALLOWANCE = { C: 15, P: 10, F: 6 };
  const netSnackTotals = (totals, count) => (planTotalIncludesSnacks
    ? {
        C: totals.C - count * FIXED_PLAN_SNACK_ALLOWANCE.C,
        P: totals.P - count * FIXED_PLAN_SNACK_ALLOWANCE.P,
        F: totals.F - count * FIXED_PLAN_SNACK_ALLOWANCE.F
      }
    : totals);

  const sortedDayKeys = Array.from(new Set(selectedMeals.map((m) => getDateKey(m?.date)))).sort();
  const matterDeliveryDates = Array.isArray(customer?.deliveryDates) ? customer.deliveryDates : null;
  const getDeliveryNumber = (dayKey, fallbackIndex) => {
    if (matterDeliveryDates && matterDeliveryDates.length > 0 && dayKey) {
      const remaining = matterDeliveryDates.filter((d) => d > dayKey).length;
      return ((4 - (remaining % 4)) % 4) || 4;
    }
    return fallbackIndex + 1;
  };
  const deliveryNumberByDay = new Map(sortedDayKeys.map((key, idx) => [key, getDeliveryNumber(key, idx)]));

  const mealsByDay = selectedMeals.reduce((acc, meal) => {
    const key = getDateKey(meal?.date);
    if (!acc[key]) acc[key] = [];
    acc[key].push(meal);
    return acc;
  }, {});

  const MEAL_PROTEIN_CAP = 65;
  const MEAL_CARB_CAP = 75;
  const SPLIT_MACRO_MINIMUM = 5;
  const splitFatDefault = roundedFat => roundedFat === 0 ? 12 : roundedFat;
  const LARGE_BREAKFAST_MULTIPLIER = 1.5;
  const scaleToLargeBreakfast = (macros) => ({
    C: (Number(macros?.C) || 0) * LARGE_BREAKFAST_MULTIPLIER,
    P: (Number(macros?.P) || 0) * LARGE_BREAKFAST_MULTIPLIER,
    F: (Number(macros?.F) || 0) * LARGE_BREAKFAST_MULTIPLIER
  });

  const MEAL_MIN_CARB = 10;
  const MEAL_MIN_PROTEIN = 15;
  const computeDayMainMeals = (dayKey, dayMeta, breakfastMacros) => {
    const dayMeals = mealsByDay[dayKey] || [];
    const dayMealCount = Math.max(1, dayMeta.nonBreakfastCount || Number(customer?.mealPerDay) || 1);
    const deliveryNumber = deliveryNumberByDay.get(dayKey) || 1;
    const macroAdjustment = getMacroAdjustment(deliveryNumber);

    const daySnackMeals = dayMeals.filter((m) => normalizeText(m?.mealType) === 'snack');
    const daySnackTotalsRaw = daySnackMeals.reduce((acc, m) => {
      const preset = resolveSnackPresetForMeal(m, snackPresetsByName);
      const snackMacros = preset || {
        C: Number(m?.snackMacros?.C) || 0,
        P: Number(m?.snackMacros?.P) || 0,
        F: Number(m?.snackMacros?.F) || 0
      };
      return {
        C: acc.C + snackMacros.C,
        P: acc.P + snackMacros.P,
        F: acc.F + snackMacros.F
      };
    }, { C: 0, P: 0, F: 0 });
    const daySnackTotals = netSnackTotals(daySnackTotalsRaw, daySnackMeals.length);

    const carbsDefault = Math.max(0, normalizedMacros.C - breakfastMacros.C - daySnackTotals.C);
    const proteinDefault = Math.max(0, normalizedMacros.P - breakfastMacros.P - daySnackTotals.P);
    const fatsDefault = Math.max(0, normalizedMacros.F - breakfastMacros.F - daySnackTotals.F);

    const carbsBase = (carbsDefault / dayMealCount) + (carbsDefault * macroAdjustment);
    const proteinBase = (proteinDefault / dayMealCount) + (proteinDefault * macroAdjustment);
    const fatsBase = (fatsDefault / dayMealCount) + (fatsDefault * macroAdjustment);

    return dayMeals
      .filter((m) => {
        const t = normalizeText(m?.mealType);
        return t !== 'breakfast' && t !== 'snack';
      })
      .map((meal) => {
        const type = resolveProteinType(meal);
        return calculateByProteinRule({ type, carbsBase, proteinBase, fatsBase, meta: dayMeta, meal });
      });
  };
  const dayWouldExceedCap = (dayKey, dayMeta, breakfastMacros) => computeDayMainMeals(dayKey, dayMeta, breakfastMacros)
    .some((computed) => Math.round(computed.P) > MEAL_PROTEIN_CAP || Math.round(computed.C) > MEAL_CARB_CAP);
  const dayFallsBelowMinimum = (dayKey, dayMeta, breakfastMacros) => computeDayMainMeals(dayKey, dayMeta, breakfastMacros)
    .some((computed) => Math.round(computed.C) < MEAL_MIN_CARB || Math.round(computed.P) < MEAL_MIN_PROTEIN);

  const sumDayBreakfastMacros = (dayMeals) => dayMeals
    .filter((m) => normalizeText(m?.mealType) === 'breakfast')
    .reduce((acc, m) => {
      const preset = resolveBreakfastPresetForMeal(m, breakfastPreset);
      const p = Number(preset.P) || 0;
      return {
        C: acc.C + (Number(preset.C) || 0),
        P: acc.P + (p <= 30 ? 30 : p),
        F: acc.F + (Number(preset.F) || 0)
      };
    }, { C: 0, P: 0, F: 0 });

  const dayUsesLargeBreakfast = new Set();
  const dayLargeUnscaled = new Set();
  const dayHasMacroShortfall = new Set();

  sortedDayKeys.forEach((dayKey) => {
    if (isMatterCorePlan || fixedPlanMealMacros) return;
    const dayMeals = mealsByDay[dayKey] || [];
    const dayMeta = buildDayMealMeta(dayMeals);
    if (!dayMeta.hasBreakfast || dayMeta.nonBreakfastCount === 0) return;

    const defaultBreakfastMacros = sumDayBreakfastMacros(dayMeals);

    const largeBreakfastMacros = scaleToLargeBreakfast(defaultBreakfastMacros);

    const escalationWouldFitBudget = normalizedMacros.C > largeBreakfastMacros.C
      && normalizedMacros.P > largeBreakfastMacros.P;

    if (dayWouldExceedCap(dayKey, dayMeta, defaultBreakfastMacros)) {
      if (escalationWouldFitBudget) {
        dayUsesLargeBreakfast.add(dayKey);
        if (dayFallsBelowMinimum(dayKey, dayMeta, largeBreakfastMacros)) {
          dayLargeUnscaled.add(dayKey);
        }
        if (dayWouldExceedCap(dayKey, dayMeta, dayLargeUnscaled.has(dayKey) ? defaultBreakfastMacros : largeBreakfastMacros)) {
          dayHasMacroShortfall.add(dayKey);
        }
      } else {
        dayHasMacroShortfall.add(dayKey);
      }
    }
  });

  const normalizedMeals = selectedMeals.map((meal, index) => {
    const mealType = normalizeText(meal.mealType);
    const isBreakfast = mealType === 'breakfast';
    const isSnack = mealType === 'snack';
    const type = resolveProteinType(meal);

    if (isBreakfast) {
      const dayKey = getDateKey(meal?.date);
      const autoLarge = dayUsesLargeBreakfast.has(dayKey);
      const mealBreakfastPreset = resolveBreakfastPresetForMeal(meal, breakfastPreset);
      const isLarge = autoLarge || !!mealBreakfastPreset?.isLargeBreakfast;
      const proteinWeight = isLarge ? 150 : 100;
      const carbWeight = isLarge ? 200 : 100;
      const vegWeight = 80;
      const totalWeight = proteinWeight + carbWeight + vegWeight;
      const baseBreakfastMacros = {
        C: Number(mealBreakfastPreset.C) || 0,
        P: (Number(mealBreakfastPreset.P) || 0) <= 30 ? 30 : (Number(mealBreakfastPreset.P) || 0),
        F: Number(mealBreakfastPreset.F) || 0
      };
      const largeUnscaled = autoLarge && dayLargeUnscaled.has(dayKey);
      const breakfastMacros = autoLarge && !largeUnscaled
        ? scaleToLargeBreakfast(baseBreakfastMacros)
        : { ...baseBreakfastMacros, P: Number(mealBreakfastPreset.P) || 0 };
      return {
        ...meal,
        category: 'breakfast',
        macros: {
          ...breakfastMacros,
          calories: calculateCalories(breakfastMacros)
        },
        weight: totalWeight,
        proteinWeight,
        carbWeight,
        vegWeight,
        position: index + 1,
        flags: {
          autoUpgradedToLarge: autoLarge,
          isLargeBreakfast: isLarge,
          largeMacrosNotScaled: largeUnscaled,
          macroShortfall: dayHasMacroShortfall.has(dayKey)
        }
      };
    }

    if (isSnack) {
      const proteinWeight = 50;
      const carbWeight = 50;
      const vegWeight = 0;
      const totalWeight = proteinWeight + carbWeight + vegWeight;
      const presetMatch = resolveSnackPresetForMeal(meal, snackPresetsByName);
      const snackMacros = presetMatch || {
        C: Number(meal?.snackMacros?.C) || 0,
        P: Number(meal?.snackMacros?.P) || 0,
        F: Number(meal?.snackMacros?.F) || 0
      };
      return {
        ...meal,
        category: 'snack',
        macros: {
          ...snackMacros,
          calories: calculateCalories(snackMacros)
        },
        weight: totalWeight,
        proteinWeight,
        carbWeight,
        vegWeight,
        position: index + 1
      };
    }

    const dayKey = getDateKey(meal?.date);
    const dayMeals = mealsByDay[dayKey] || [];
    const dayMeta = buildDayMealMeta(dayMeals);
    const dayMealCount = Math.max(1, dayMeta.nonBreakfastCount || Number(customer?.mealPerDay) || 1);

    if (isMatterCorePlan) {
      const datedCoreInputs = customer?.coreInputsByDate?.[dayKey];
      const coreDoubleDay = datedCoreInputs?.doubleDelivery
        ?? isMatterCoreDoubleDay(dayKey, customer?.deliveryDates, customer?.doubleDeliveryDates);
      const coreMealCount = coreDoubleDay
        ? Math.max(1, datedCoreInputs?.mealsPerDay || Number(customer?.mealsPerDay) || Math.round(dayMealCount / 2))
        : dayMealCount;
      const perMealCarbWeight = (datedCoreInputs?.carbs ?? normalizedMacros.C) / coreMealCount;
      const perMealProteinWeight = (datedCoreInputs?.protein ?? normalizedMacros.P) / coreMealCount;
      const tableMatch = lookupMatterCoreMacros(perMealCarbWeight, perMealProteinWeight);

      const proteinWeight = Math.round(perMealProteinWeight);
      const carbWeight = Math.round(perMealCarbWeight);
      const vegWeight = 0;
      const weight = proteinWeight + carbWeight + vegWeight;
      const macros = tableMatch ? { C: tableMatch.C, P: tableMatch.P, F: tableMatch.F } : { C: 0, P: 0, F: 0 };

      return {
        ...meal,
        category: 'meal',
        macros: {
          ...macros,
          calories: calculateCalories(macros)
        },
        weight,
        proteinWeight,
        carbWeight,
        vegWeight,
        position: index + 1,
        flags: {
          matterCorePlan: true,
          matterCoreDoubleDelivery: coreDoubleDay,
          matterCoreLookupMissing: !tableMatch,
          matterCorePerMealCarbWeight: Math.round(perMealCarbWeight * 100) / 100,
          matterCorePerMealProteinWeight: Math.round(perMealProteinWeight * 100) / 100
        }
      };
    }

    if (fixedPlanMealMacros) {
      const adjusted = calculateByProteinRule({
        type,
        carbsBase: fixedPlanMealMacros.C,
        proteinBase: fixedPlanMealMacros.P,
        fatsBase: fixedPlanMealMacros.F,
        meta: dayMeta,
        meal
      });
      const fixedCarbsRaw = Math.round(adjusted.C);
      const fixedProteinRaw = Math.round(adjusted.P);
      const fixedPlanMacros = {
        C: Math.min(fixedCarbsRaw, MEAL_CARB_CAP),
        P: Math.min(fixedProteinRaw, MEAL_PROTEIN_CAP),
        F: splitFatDefault(Math.round(adjusted.F))
      };
      const fixedProteinWeight = getProteinMealWeight(fixedPlanMacros.P);
      const fixedCarbWeight = getCarbMealWeight(fixedPlanMacros.C);
      fixedPlanMacros.C = Math.max(SPLIT_MACRO_MINIMUM, fixedPlanMacros.C);
      fixedPlanMacros.P = Math.max(SPLIT_MACRO_MINIMUM, fixedPlanMacros.P);
      const fixedVegWeight = 80;
      return {
        ...meal,
        category: 'meal',
        macros: {
          ...fixedPlanMacros,
          calories: calculateCalories(fixedPlanMacros)
        },
        weight: fixedProteinWeight + fixedCarbWeight + fixedVegWeight,
        proteinWeight: fixedProteinWeight,
        carbWeight: fixedCarbWeight,
        vegWeight: fixedVegWeight,
        position: index + 1,
        flags: {
          isChicken: type === 'chicken',
          isBeef: type === 'beef',
          isFish: type === 'fish',
          manualProteinType: normalizeText(meal.manualProteinType || '') || null,
          fixedPlanMacros: true,
          macroCapped: fixedProteinRaw > MEAL_PROTEIN_CAP || fixedCarbsRaw > MEAL_CARB_CAP
        }
      };
    }

    const deliveryNumber = deliveryNumberByDay.get(dayKey) || 1;
    const macroAdjustment = getMacroAdjustment(deliveryNumber);
    const dayAutoLargeBreakfast = dayUsesLargeBreakfast.has(dayKey);

    const dayBreakfastTotals = sumDayBreakfastMacros(dayMeals);
    const dayBreakfastDeduction = dayAutoLargeBreakfast && !dayLargeUnscaled.has(dayKey)
      ? scaleToLargeBreakfast(dayBreakfastTotals)
      : dayBreakfastTotals;

    const breakfastCarbsForDefault = dayMeta.hasBreakfast
      ? dayBreakfastDeduction.C
      : 0;
    const breakfastProteinForDefault = dayMeta.hasBreakfast
      ? dayBreakfastDeduction.P
      : 0;
    const breakfastFatsForDefault = dayMeta.hasBreakfast
      ? dayBreakfastDeduction.F
      : 0;

    const daySnackMeals = dayMeals.filter((m) => normalizeText(m?.mealType) === 'snack');
    const daySnackTotalsRaw = daySnackMeals.reduce((acc, m) => {
      const preset = resolveSnackPresetForMeal(m, snackPresetsByName);
      const snackMacros = preset || {
        C: Number(m?.snackMacros?.C) || 0,
        P: Number(m?.snackMacros?.P) || 0,
        F: Number(m?.snackMacros?.F) || 0
      };
      return {
        C: acc.C + snackMacros.C,
        P: acc.P + snackMacros.P,
        F: acc.F + snackMacros.F
      };
    }, { C: 0, P: 0, F: 0 });
    const daySnackTotals = netSnackTotals(daySnackTotalsRaw, daySnackMeals.length);

    const carbsDefault = Math.max(0, normalizedMacros.C - breakfastCarbsForDefault - daySnackTotals.C);
    const proteinDefault = Math.max(0, normalizedMacros.P - breakfastProteinForDefault - daySnackTotals.P);
    const fatsDefault = Math.max(0, normalizedMacros.F - breakfastFatsForDefault - daySnackTotals.F);

    const carbsBase = (carbsDefault / dayMealCount) + (carbsDefault * macroAdjustment);
    const proteinBase = (proteinDefault / dayMealCount) + (proteinDefault * macroAdjustment);
    const fatsBase = (fatsDefault / dayMealCount) + (fatsDefault * macroAdjustment);

    const computed = calculateByProteinRule({
      type,
      carbsBase,
      proteinBase,
      fatsBase,
      meta: dayMeta,
      meal
    });

    const carbsValue = computed.C;
    const proteinValue = computed.P;
    const fatValue = computed.F;

    const carbsRoundedRaw = Math.round(carbsValue);
    const proteinRoundedRaw = Math.round(proteinValue);
    const fatsRounded = Math.round(fatValue);

    const wasCapped = proteinRoundedRaw > MEAL_PROTEIN_CAP || carbsRoundedRaw > MEAL_CARB_CAP;
    const proteinRounded = Math.min(proteinRoundedRaw, MEAL_PROTEIN_CAP);
    const carbsRounded = Math.min(carbsRoundedRaw, MEAL_CARB_CAP);

    const carbsWeight = getCarbMealWeight(carbsRounded);
    const proteinWeight = getProteinMealWeight(proteinRounded);
    const vegWeight = 80;
    const weight = proteinWeight + carbsWeight + vegWeight;

    const roundedMacros = {
      C: Math.max(SPLIT_MACRO_MINIMUM, carbsRounded),
      P: Math.max(SPLIT_MACRO_MINIMUM, proteinRounded),
      F: splitFatDefault(fatsRounded)
    };

    return {
      ...meal,
      category: 'meal',
      macros: {
        ...roundedMacros,
        calories: calculateCalories(roundedMacros)
      },
      weight,
      proteinWeight,
      carbWeight: carbsWeight,
      vegWeight,
      position: index + 1,
      flags: {
        isChicken: type === 'chicken',
        isBeef: type === 'beef',
        isFish: type === 'fish',
        manualProteinType: normalizeText(meal.manualProteinType || '') || null,
        deliveryNumber,
        macroAdjustment,
        macroCapped: wasCapped,
        macroShortfall: dayHasMacroShortfall.has(dayKey)
      }
    };
  });

  const totalWeight = normalizedMeals.reduce((sum, meal) => sum + (Number(meal.weight) || 0), 0);
  const totalCalories = normalizedMeals.reduce((sum, meal) => sum + (Number(meal?.macros?.calories) || 0), 0);

  return {
    customerId: customer?.customerId,
    kitchenAutoHolds: customer?.kitchenAutoHolds || [],
    kitchenLastMealEdit: customer?.kitchenLastMealEdit || null,
    calculationStatus: 'complete', inputErrors: [], formulaVersion: KITCHEN_FORMULA_VERSION,
    nutritionResolvedAt: customer?.nutritionResolvedAt || null,
    matterSourceUpdatedAt: customer?.matterSourceUpdatedAt ?? null,
    matterSourceSubscriptionId: customer?.matterSourceSubscriptionId ?? null,
    matterEmail: customer?.matterEmail ?? null,
    matterEffectiveState: customer?.matterEffectiveState ?? null,
    deliveryAddressStatus: customer?.deliveryAddressStatus ?? null,
    deliveryAddressReason: customer?.deliveryAddressReason ?? null,
    skippedDays: customer?.skippedDays || [],
    customerName: String(customer?.customerName || '').trim()
      || [customer?.firstName, customer?.lastName].filter(Boolean).join(' ').trim(),
    email: customer?.email,
    matterSubscriptionId: customer?.matterSubscriptionId ?? null,
    deliveryDates: Array.isArray(customer?.deliveryDates) ? customer.deliveryDates : null,
    matterCustomerId: customer?.matterCustomerId ?? null,
    cpf: customer?.cpf ?? null,
    macros: normalizedMacros,
    snacksPerDay: customer?.snacksPerDay ?? null,
    planName: customer?.planName ?? null,
    mealsPerDay: customer?.mealsPerDay ?? customer?.mealPerDay ?? null,
    breakfastIncluded: customer?.breakfastIncluded ?? customer?.breakfastInclude ?? null,
    partner: customer?.partner ?? null,
    unlimitedMeals: !!customer?.unlimitedMeals,
    deliveryAddress: customer?.deliveryAddress ?? null,
    deliveryWindow: customer?.deliveryWindow ?? null,
    dietaryRestrictions: Array.isArray(customer?.dietaryRestrictions) ? customer.dietaryRestrictions : [],
    missingSelection: !!customer?.missingSelection,
    missingSelectionDate: customer?.missingSelectionDate ?? null,
    breakfastPreset: {
      C: breakfastCarbs,
      P: breakfastProtein,
      F: breakfastFats,
      V: 0
    },
    selectedMeals: normalizedMeals,
    totalWeight,
    totalCalories,
    hasMacroShortfall: dayHasMacroShortfall.size > 0,
    hasMatterCoreLookupIssue: normalizedMeals.some((meal) => meal?.flags?.matterCoreLookupMissing),
    mealCount: selectedMeals.filter((meal) => normalizeText(meal.mealType) !== 'breakfast').length
  };
};
