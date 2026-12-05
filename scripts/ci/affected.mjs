#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const SOURCE = /\.(?:[cm]?js|jsx)$/;
const SUFFIXES = ['', '.js', '.mjs', '.cjs', '.jsx', '.json', '/index.js', '/index.jsx'];
const SPECIFIERS = [
  /\bimport\s+(?:[^'"`;]*?\sfrom\s+)?['"]([^'"]+)['"]/g,
  /\bexport\s+[^'"`;]*?\sfrom\s+['"]([^'"]+)['"]/g,
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\bnew\s+URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g
];

export function parseArgs(argv) {
  const options = { entries: [], always: [], changed: null, root: process.cwd() };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    if (flag === '--entry') options.entries.push(value);
    else if (flag === '--always') options.always.push(value);
    else if (flag === '--changed') options.changed = value;
    else if (flag === '--root') options.root = resolve(value);
    else throw new Error(`Unknown option ${flag}`);
    i += 1;
  }
  if (!options.entries.length) throw new Error('At least one --entry is required');
  if (!options.changed) throw new Error('--changed is required');
  return options;
}

const toPosix = path => path.split(sep).join('/');

function patternToRegExp(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
  return new RegExp(`^${escaped}$`);
}

export function expandEntry(root, pattern) {
  const slash = pattern.lastIndexOf('/');
  const directory = slash === -1 ? '' : pattern.slice(0, slash);
  const name = pattern.slice(slash + 1);
  if (directory.includes('*')) throw new Error(`Wildcards are only supported in file names: ${pattern}`);
  const absolute = join(root, directory);
  if (!existsSync(absolute)) return [];
  const matcher = patternToRegExp(name);
  return readdirSync(absolute)
    .filter(file => matcher.test(file) && statSync(join(absolute, file)).isFile())
    .map(file => toPosix(join(directory, file)))
    .sort();
}

function resolveRelative(root, from, specifier) {
  if (!specifier.startsWith('.')) return null;
  const base = resolve(root, dirname(from), specifier.split('?')[0]);
  for (const suffix of SUFFIXES) {
    const candidate = base + suffix;
    if (existsSync(candidate) && statSync(candidate).isFile()) return toPosix(relative(root, candidate));
  }
  return null;
}

export function importClosure(root, entries) {
  const seen = new Set();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!SOURCE.test(file)) continue;
    const source = readFileSync(join(root, file), 'utf8');
    for (const pattern of SPECIFIERS) {
      for (const match of source.matchAll(pattern)) {
        const target = resolveRelative(root, file, match[1]);
        if (target && !seen.has(target)) queue.push(target);
      }
    }
  }
  return seen;
}

export function affected({ root, entries, always, changed }) {
  const files = entries.flatMap(pattern => expandEntry(root, pattern));
  if (!files.length) throw new Error(`No files match ${entries.join(', ')}`);
  const closure = importClosure(root, files);
  const hits = changed.filter(path => closure.has(path) || always.some(prefix => path.startsWith(prefix)));
  return { affected: hits.length > 0, hits, closureSize: closure.size };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const changed = readFileSync(options.changed, 'utf8').split('\n').map(line => line.trim()).filter(Boolean);
    const result = affected({ ...options, changed });
    console.error(`${result.hits.length} of ${changed.length} changed files reach ${result.closureSize} watched files`);
    for (const hit of result.hits.slice(0, 20)) console.error(`  ${hit}`);
    console.log(result.affected ? 'true' : 'false');
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
}
