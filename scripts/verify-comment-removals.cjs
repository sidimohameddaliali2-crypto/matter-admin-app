const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { parse } = createRequire(resolve('server/package.json'))('@babel/parser');

function semanticTree(text) {
  const ast = parse(text, { sourceType: 'unambiguous', plugins: ['jsx'], attachComment: false });
  return JSON.parse(JSON.stringify(ast.program, (key, value) => {
    if (['start', 'end', 'loc', 'parenStart', 'trailingComma', 'rawStart'].includes(key)) return undefined;
    if (key === 'children' && Array.isArray(value)) {
      return value.filter(child => {
        if (child.type === 'JSXExpressionContainer' && child.expression.type === 'JSXEmptyExpression') return false;
        return child.type !== 'JSXText' || !/^\s*[\r\n]\s*$/.test(child.value);
      });
    }
    return value;
  }));
}

const base = process.argv[2];
if (!base) throw new Error('Pass the base Git revision for the comment-only changes.');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const files = git('diff', '--no-renames', '--diff-filter=M', '--name-only', '-z', base)
  .split('\0').filter(path => /\.(?:cjs|mjs|jsx?)$/.test(path));
let failures = 0;
for (const file of files) {
  const before = semanticTree(git('show', base + ':' + file));
  const after = semanticTree(readFileSync(file, 'utf8'));
  if (!isDeepStrictEqual(before, after)) {
    console.error(file + ' changed executable structure or JSX content');
    failures++;
  }
}
console.log(files.length + ' JavaScript/JSX files compared, ' + failures + ' differences');
process.exitCode = failures ? 1 : 0;
