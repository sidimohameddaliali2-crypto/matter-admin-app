import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parse } from '@babel/parser';

test('API entry point loads its environment before evaluating other modules', async () => {
  const source = await readFile(new URL('../server.js', import.meta.url), 'utf8');
  const { program } = parse(source, { sourceType: 'module' });
  const firstDependency = program.body.find(node =>
    ['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type) && node.source
  );
  assert.equal(firstDependency?.type, 'ImportDeclaration');
  assert.equal(firstDependency.source.value, './loadEnv.js');
  assert.equal(firstDependency.specifiers.length, 0);
});
