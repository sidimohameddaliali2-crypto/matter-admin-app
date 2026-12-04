export function displayMatterName(rawName) {
  const name = String(rawName ?? '').replace(/\s+/g, ' ').trim();
  if (!name) return '';
  const allOneCase = name === name.toLowerCase() || name === name.toUpperCase();
  if (!allOneCase) return name;
  return name.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase());
}
