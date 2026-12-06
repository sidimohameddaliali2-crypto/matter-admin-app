export const POSTGRES_MODULES = Object.freeze(['people-fleet']);

export function postgresModules(env = process.env) {
  const listed = String(env.PG_MODULES || '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const unknown = listed.filter((name) => !POSTGRES_MODULES.includes(name));
  if (unknown.length) {
    throw new Error(`PG_MODULES lists unknown modules: ${unknown.join(', ')}. Known: ${POSTGRES_MODULES.join(', ')}.`);
  }
  return new Set(listed);
}

export function usesPostgres(module, env = process.env) {
  if (!POSTGRES_MODULES.includes(module)) {
    throw new Error(`Unknown Postgres module: ${module}`);
  }
  return postgresModules(env).has(module);
}
