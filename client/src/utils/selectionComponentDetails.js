import { toTitleCase } from './textFormat.js';

export const selectionComponentDetails = meal => [
  ['replace', 'carb', meal?.carbConflict],
  ['replace', 'veg', meal?.vegConflict],
  ['kept', 'carb', meal?.keptCarbConflict ?? (meal?.carbVegAction === 'kept' ? meal.carbConflict : [])],
  ['kept', 'veg', meal?.keptVegConflict ?? (meal?.carbVegAction === 'kept' ? meal.vegConflict : [])],
].filter(([action, , conflicts]) => conflicts?.length && (action === 'kept' || meal?.carbVegAction === 'replace'))
  .map(([action, component, conflicts]) => ({
    action, component,
    label: `${action === 'kept' ? 'Keep' : 'Replace'} ${component}`,
    detail: [...new Set(conflicts.map(toTitleCase))].join(', '),
  }));

export const selectionHasWarning = meal => !!(meal?.conflict || meal?.preferenceConflict?.length);

export const selectionAcknowledgedExclusion = meal =>
  meal?.isAutoAssigned !== true && meal?.replacesAutoAssignment !== true
  && (meal?.preferenceConflict?.length > 0
    || selectionComponentDetails(meal).some(({ action }) => action === 'kept'));
