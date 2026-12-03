const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  postcss = require('postcss'),
  path = require('node:path');
const reference = process.argv[2];
if (!reference)
  throw Error('Supply the directory containing the approved prototype source.');
const source = postcss.parse(
  fs.readFileSync(path.join(reference, 'src/style.css'), 'utf8')
);
const target = postcss.parse(
  fs.readFileSync(
    path.join(__dirname, '../src/pages/support/workspace.css'),
    'utf8'
  )
);
function matches(rule, width) {
  for (let n = rule.parent; n; n = n.parent) {
    if (n.name !== 'media') continue;
    if (/prefers-/.test(n.params)) return false;
    for (const [, mode, num] of n.params.matchAll(
      /(max|min)-width:\s*(\d+)px/g
    ))
      if (mode === 'min' ? width < Number(num) : width > Number(num))
        return false;
  }
  return true;
}
function read(css, select, property, width) {
  let value;
  css.walkRules((rule) => {
    if (matches(rule, width) && rule.selectors.includes(select))
      rule.walkDecls(property, (dec) => (value = dec.value));
  });
  return value;
}
const pairs = [
  ['.tickets-page', 'padding'],
  ['.ticket-workspace', 'display'],
  ['.ticket-sidebar', 'width'],
  ['.ticket-body', 'padding'],
  ['.chat-message', 'padding'],
  ['.chat-message', 'max-width'],
  ['.detail-tabs', 'gap'],
  ['.inbox-layout', 'grid-template-columns'],
  ['.ticket-views', 'gap'],
  ['.overview-lower', 'grid-template-columns'],
  ['.overview-lower', 'gap'],
  ['.overview-lower', 'padding'],
  ['.overview-lower h2', 'font-size'],
  ['.team-workload', 'padding'],
  ['.team-workload strong', 'font-weight'],
  ['.scenario-link', 'padding'],
  ['.scenario-link strong', 'font-size']
];
for (const width of [1440, 390])
  for (const [selector, prop] of pairs) {
    const before = read(source, selector, prop, width),
      after = read(target, '.matter-support ' + selector, prop, width);
    assert.ok(before, selector + ' ' + prop);
    assert.equal(after, before, width + ' ' + selector + ' ' + prop);
  }
const vue = fs.readFileSync(
  path.join(reference, 'src/components/FrappeTicketList.vue'),
  'utf8'
);
assert.match(vue, /min-h-\[82px\]/);
assert.equal(
  read(target, '.matter-support .workspace-tickets td', 'height', 1440),
  '82px'
);
console.log(
  'PASS ' + pairs.length * 2 + ' desktop/narrow CSS comparisons and 82 px ticket row density from approved Vue source'
);
