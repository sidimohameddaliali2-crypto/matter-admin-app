import { normalizeMatterAllergens } from './matterAllergens.js';

export function resolveMenuAllergyProfile(nutrition) {
  const allergies = normalizeMatterAllergens(nutrition?.allergens);
  return { allergies: allergies || [], allergiesAvailable: allergies !== null, allergySource: 'matter' };
}

export function withMenuAllergyProfiles(inputs) {
  return inputs.map(input => ({ ...input, allergyProfile: resolveMenuAllergyProfile(input) }));
}
