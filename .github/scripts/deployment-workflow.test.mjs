import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const workflow = readFileSync(new URL('../workflows/deploy-digitalocean.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const applicationSteps = [
  'Set up website build runtime', 'Verify website and API handoff before deployment',
  'Build and seal website away from the live server', 'Upload immutable website candidate',
  'Hand off the isolated API and publish the verified website',
];
const sections = workflow.split(/(?=^      - name: )/m).slice(1);
const step = name => {
  const section = sections.find(value => value.startsWith('      - name: ' + name + '\n'));
  assert.ok(section, `Missing workflow step: ${name}`); return section;
};
function condition(section) {
  const found = section.match(/^\s*if: (.+)\n((?:      .+\n)*)/m);
  assert.ok(found, 'Missing explicit event condition');
  return found[1] === '>-' ? found[2].trim().split('\n').map(value => value.trim()).join(' ') : found[1];
}
const deployJob = condition(workflow.slice(workflow.indexOf('  deploy:\n')));
const reportingJob = condition(workflow.slice(workflow.indexOf('  reporting-preview:\n')));
// These workflow conditions use only the JS-compatible Actions operators and
// documented startsWith/contains/fromJSON calls. Evaluate their actual text,
// rather than a second hardcoded routing implementation.
const enabled = (expression, event, operation, ref = 'refs/heads/main') => Boolean(runInNewContext(expression.replaceAll('steps.source-transfer', 'steps["source-transfer"]'), {
  github: { event_name: event, ref, repository: 'sidimohameddaliali2-crypto/matter-admin-app' },
  inputs: operation === undefined ? {} : { operation },
  steps: { 'source-transfer': { outputs: { directory: '' } } },
  startsWith: (value, prefix) => value.startsWith(prefix),
  contains: (values, value) => values.includes(value), fromJSON: JSON.parse,
  always: () => true,
}, { timeout: 100, codeGeneration: { strings: false, wasm: false } }));

test('only main pushes trigger automatic deployment and an in-flight deployment is never cancelled', () => {
  const trigger = workflow.slice(workflow.indexOf('on:\n'), workflow.indexOf('\nconcurrency:'));
  assert.match(trigger, /^  push:\n    branches:\n      - main\n/m);
  assert.match(trigger, /^  workflow_dispatch:/m);
  assert.match(workflow, /^concurrency:\n  group: production-deploy\n  cancel-in-progress: false$/m);
});

test('main push runs every deployment stage but cannot invoke report/source/worker operations', () => {
  assert.equal(enabled(deployJob, 'push'), true);
  for (const name of applicationSteps) assert.equal(enabled(condition(step(name)), 'push'), true, name);
  for (const section of sections.filter(value => /^\s+if:/m.test(value) && !applicationSteps.some(name => value.startsWith('      - name: ' + name + '\n')))) {
    assert.equal(enabled(condition(section), 'push'), false, section.split('\n')[0]);
  }
  assert.equal(enabled(reportingJob, 'push'), false);
  for (const [event, ref] of [['push', 'refs/heads/feature'], ['workflow_dispatch', 'refs/heads/feature'], ['pull_request', 'refs/heads/main']]) {
    assert.equal(enabled(deployJob, event, 'deploy', ref), false);
  }
});

test('manual deploy still works and privileged operations never enter the application deploy path', () => {
  for (const name of applicationSteps) assert.equal(enabled(condition(step(name)), 'workflow_dispatch', 'deploy'), true, name);
  for (const operation of ['audit-source-start', 'audit-source-pause', 'deploy-supabase-reader', 'check-supabase-reader', 'reporting-readiness', 'reporting-preview-enable']) {
    for (const name of applicationSteps) assert.equal(enabled(condition(step(name)), 'workflow_dispatch', operation), false, `${operation}: ${name}`);
  }
  assert.equal(enabled(reportingJob, 'workflow_dispatch', 'reporting-readiness'), true);
  assert.equal(enabled(deployJob, 'workflow_dispatch', 'reporting-readiness'), false);
  assert.equal(enabled(condition(step('Run reviewed driver audit operation')), 'workflow_dispatch', 'audit-source-start'), true);
});

test('package and real handoff checks precede build and upload for both deployment entry points', () => {
  const checks = step('Verify website and API handoff before deployment');
  assert.match(checks, /\.github\/scripts\/api-source\.test\.mjs/);
  assert.match(checks, /\.github\/scripts\/api-nginx\.test\.mjs/);
  assert.match(checks, /NGINX_BIN: \/usr\/sbin\/nginx/);
  assert.match(checks, /set -euo pipefail/);
  for (let index = 1; index < applicationSteps.length; index++) {
    assert.ok(workflow.indexOf('- name: ' + applicationSteps[index - 1]) < workflow.indexOf('- name: ' + applicationSteps[index]));
  }
});
