
const envTokens = String(process.env.REACT_APP_MENU_SELECTION_V2_TOKENS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const FALLBACK_TEST_TOKENS = [
  'ad62b805add187a175546239f1f9a06c8fb512bcbeb8a5b5eac0f4124fe93fab',
];

export const TEST_MENU_TOKENS = new Set([...envTokens, ...FALLBACK_TEST_TOKENS]);

export const isTestMenuToken = (token) => !!token && TEST_MENU_TOKENS.has(token);
