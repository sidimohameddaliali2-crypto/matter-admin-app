export const toSentenceCase = (text) => {
  const str = String(text || '');
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
};

export const toTitleCase = value => String(value ?? '').toLowerCase()
  .replace(/\p{L}[\p{L}\p{M}'’]*/gu, word => word.charAt(0).toUpperCase() + word.slice(1));
