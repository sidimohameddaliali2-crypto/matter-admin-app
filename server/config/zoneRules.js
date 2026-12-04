
export const ABU_DHABI_ZONE = 'Abu Dhabi';

export const isAbuDhabiEmirate = (city) => /^\s*abu\s*dhabi\b/i.test(String(city || ''));

const isDubaiSouthZone = (zone) => /^\s*dubai\s+south\s*$/i.test(String(zone || ''));

export function applyZoneRules({ zone, city }) {
  if (isAbuDhabiEmirate(city)) return ABU_DHABI_ZONE;
  if (isDubaiSouthZone(zone)) return ABU_DHABI_ZONE;
  return zone;
}
