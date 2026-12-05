import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { affected, expandEntry, importClosure, parseArgs } from './affected.mjs';

function fixture(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'affected-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return root;
}

test('follows static, re-exported, dynamic, required and URL-relative files', t => {
  const root = fixture(t, {
    'server/tests/a.test.js': "import { b } from '../services/b.js';\nexport * from './c';\nconst d = await import('./d.mjs');\nconst sql = new URL('../migrations/x.sql', import.meta.url);",
    'server/services/b.js': "const e = require('./e.cjs');\nimport express from 'express';",
    'server/services/e.cjs': '',
    'server/tests/c/index.js': '',
    'server/tests/d.mjs': '',
    'server/migrations/x.sql': '',
    'server/services/unrelated.js': ''
  });
  const closure = importClosure(root, ['server/tests/a.test.js']);
  assert.deepEqual([...closure].sort(), [
    'server/migrations/x.sql',
    'server/services/b.js',
    'server/services/e.cjs',
    'server/tests/a.test.js',
    'server/tests/c/index.js',
    'server/tests/d.mjs'
  ]);
});

test('reports a change only when it reaches a watched file or an always-run prefix', t => {
  const root = fixture(t, {
    'server/tests/a.test.js': "import '../services/b.js';",
    'server/services/b.js': '',
    'server/services/other.js': ''
  });
  const options = { root, entries: ['server/tests/*.test.js'], always: ['server/package'] };
  assert.equal(affected({ ...options, changed: ['server/services/other.js', 'docs/x.md'] }).affected, false);
  assert.equal(affected({ ...options, changed: ['server/services/b.js'] }).affected, true);
  assert.equal(affected({ ...options, changed: ['server/package-lock.json'] }).affected, true);
});

test('entry patterns match file names only and refuse an empty match', t => {
  const root = fixture(t, { 'server/tests/one.test.js': '', 'server/tests/two.spec.js': '' });
  assert.deepEqual(expandEntry(root, 'server/tests/*.test.js'), ['server/tests/one.test.js']);
  assert.throws(() => expandEntry(root, 'server/*/one.test.js'), /only supported in file names/);
  assert.throws(() => affected({ root, entries: ['server/none*.js'], always: [], changed: [] }), /No files match/);
});

test('argument parsing requires entries and a changed-file list', () => {
  assert.throws(() => parseArgs(['--changed', 'x']), /--entry/);
  assert.throws(() => parseArgs(['--entry', 'a']), /--changed/);
  assert.throws(() => parseArgs(['--entry']), /needs a value/);
  assert.throws(() => parseArgs(['--bogus', 'x']), /Unknown option/);
});

test('follows imports written without spaces', t => {
  const root = fixture(t, {
    'server/tests/a.test.js': "import test,{before}from'node:test';\nimport{b}from'../services/b.js';\nimport'./c.js';\nexport{d}from\"./d.js\";",
    'server/services/b.js': '',
    'server/tests/c.js': '',
    'server/tests/d.js': ''
  });
  assert.deepEqual([...importClosure(root, ['server/tests/a.test.js'])].sort(), [
    'server/services/b.js',
    'server/tests/a.test.js',
    'server/tests/c.js',
    'server/tests/d.js'
  ]);
});
