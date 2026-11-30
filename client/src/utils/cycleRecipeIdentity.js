import { cycleDayIndexes, mealFormat } from '../pages/adminMealSelectionV2/workbookMeals';

const nameKey = meal => String(meal.name || '').trim().replace(/\s+/g, ' ').toLowerCase();

// A title is a label, never a recipe identity. An imported occurrence with a
// source day identifies this cycle's recipe; manually added library meals may
// belong to any cycle and therefore cannot establish that identity by name.
export function cycleRecipeAlternatives(meal, cycleMeals, day) {
  const originals = cycleMeals.filter(candidate => nameKey(candidate) === nameKey(meal)
    && mealFormat(candidate) === mealFormat(meal) && cycleDayIndexes(candidate).length);
  const onDay = originals.filter(candidate => cycleDayIndexes(candidate).includes(day));
  const candidates = onDay.length ? onDay : originals;
  if (candidates.some(candidate => candidate.id === meal.id)) return [];
  return candidates.filter(candidate => candidate.id !== meal.id);
}

export function cycleRecipeLabel(meal) {
  const sources = (meal.sourceMealIds || []).filter(id => id !== meal.id);
  return sources.length ? `${meal.id} · Cycle ID: ${sources.join(', ')}` : meal.id;
}
