import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { disabledJob, disableLegacyJob, inspectionFingerprint, listenerInodes, qualifiesStartup, qualifiedProcessTree, repairCollectionJob, requireOldApplicationStopped, sourceFiles } from './collection-job-repair.mjs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';

function fixture(failAt) {
  const calls = [], before = { identity: { owner: { pmId: 7, pid: 101, startTicks: '42', runtimeSha256: 'unchanged' }, sourceSha256: 'old', gateway: { instanceId: 'gateway', port: 35001 } }, summary: { pid: 101 } };
  let disabled = false;
  const ops = {
    inspect: async () => { calls.push('inspect'); return structuredClone(before); },
    recordInspection: async () => { calls.push('record-inspection'); return 'private-inspection'; },
    backup: async () => { calls.push('backup'); if (failAt === 'backup') throw Error('backup failed'); return { id: 'private-backup' }; },
    disable: async () => { calls.push('disable'); disabled = true; },
    verifyDisabled: async () => { calls.push('verify-disabled'); if (failAt === 'verify') throw Error('ownership changed'); },
    restart: async () => { calls.push('restart'); if (failAt === 'restart') throw Error('uncertain restart'); },
    verifyRestart: async () => { calls.push('verify-restart'); if (failAt === 'health') throw Error('unhealthy owner'); return { identity: { owner: { pid: 202 } } }; },
    complete: async () => { calls.push('complete'); }
  };
  return { ops, before, calls, get disabled() { return disabled; }, expectedInspection: inspectionFingerprint(before) };
}
const request = fixture => ({ mode: 'apply', expectedInspection: fixture.expectedInspection, quietWindowReference: 'owner-window-2026-12-04', ops: fixture.ops });

test('only the actual singleton server entrypoint or exact npm start can be repaired', () => {
  const setup = { sourceRoot: '/app/server', script: path.join('/app/server', 'server.js'), execMode: 'fork_mode', instances: 1 };
  assert.equal(qualifiesStartup(setup), true);
  const npm = { ...setup, script: '/usr/bin/npm', args: ['start'], startCommand: 'node server.js' };
  assert.equal(qualifiesStartup(npm), true);
  const prefixed = { ...npm, sourceRoot: path.resolve('/app/server'), cwd: path.resolve('/app'), appRoot: path.resolve('/app'), args: ['start', '--prefix', 'server'] };
  assert.equal(qualifiesStartup(prefixed), true);
  assert.equal(qualifiesStartup({ ...prefixed, args: ['start', '--prefix', '/other'] }), false);
  assert.equal(qualifiesStartup({ ...prefixed, cwd: path.resolve('/different') }), false);
  assert.equal(qualifiesStartup({ ...prefixed, args: ['start'] }), false);
  for (const change of [{ script: '/different/server.js' }, { execMode: 'cluster_mode' }, { instances: 2 }]) assert.equal(qualifiesStartup({ ...setup, ...change }), false);
  for (const change of [{ args: ['start', '--prefix', '/other'] }, { args: ['run', 'worker'] }, { startCommand: 'node other.js' }]) assert.equal(qualifiesStartup({ ...npm, ...change }), false);
});
test('the normal npm → shell → node launch chain is eligible, but extra application work blocks restart', async () => {
  const root = path.resolve('/app/server');
  const processes = {
    1: { pid: 1, argv: ['npm start'], cwd: root, startTicks: '10', children: [2] },
    2: { pid: 2, argv: ['/bin/sh', '-c', 'node server.js'], cwd: root, startTicks: '11', children: [3] },
    3: { pid: 3, argv: ['/usr/bin/node', 'server.js'], cwd: root, startTicks: '12', children: [] }
  };
  const read = async pid => structuredClone(processes[pid]);
  assert.equal((await qualifiedProcessTree(1, true, root, read)).applicationPid, 3);
  processes[1].cwd = path.dirname(root);
  assert.equal((await qualifiedProcessTree(1, true, root, read, path.dirname(root))).applicationPid, 3);
  processes[1].cwd = root;
  processes[1].children = [3]; // A shell can exec node directly.
  assert.equal((await qualifiedProcessTree(1, true, root, read)).applicationPid, 3);
  assert.equal((await qualifiedProcessTree(3, false, root, read)).applicationPid, 3);
  const wrong = path.resolve('/other');
  processes[1].cwd = wrong;
  await assert.rejects(qualifiedProcessTree(1, true, root, read), /owner working directory/);
  processes[1].cwd = root; processes[3].cwd = wrong;
  await assert.rejects(qualifiedProcessTree(3, false, root, read), /owner working directory/);
  processes[3].cwd = root;
  processes[3].children = [4];
  await assert.rejects(qualifiedProcessTree(1, true, root, read), /child work/);
  await assert.rejects(qualifiedProcessTree(3, false, root, read), /child work/);
  processes[3].children = []; processes[3].argv[1] = 'other.js';
  await assert.rejects(qualifiedProcessTree(1, true, root, read), /Unexpected server/);
});

test('inspection never changes source or restarts any process', async () => {
  const f = fixture(); const result = await repairCollectionJob({ mode: 'inspect', ops: f.ops });
  assert.equal(result.inspectionSha256, f.expectedInspection); assert.equal(result.inspectionId, 'private-inspection'); assert.deepEqual(f.calls, ['inspect', 'record-inspection']);
});
test('a new npm wrapper cannot certify repair while the original application and timer are alive', async () => {
  const tree = { applicationPid: 3, nodes: [{ pid: 3, startTicks: 'original', state: 'S' }] };
  await assert.rejects(requireOldApplicationStopped(tree, async () => ({ pid: 3, startTicks: 'original', state: 'S' })), /Old application still runs/);
  await requireOldApplicationStopped(tree, async () => { throw Object.assign(Error('gone'), { code: 'ENOENT' }); });
  await requireOldApplicationStopped(tree, async () => ({ pid: 3, startTicks: 'reused', state: 'S' }));
  await requireOldApplicationStopped(tree, async () => ({ pid: 3, startTicks: 'original', state: 'Z' }));
});
test('listener ownership uses both IPv4 and IPv6 listening sockets, excluding client connections', () => {
  const header = 'sl local_address rem_address st tx_queue tr retrnsmt uid timeout inode';
  const ipv4 = `${header}\n0: 0100007F:1388 00000000:0000 0A 0:0 0:0 0 0 0 123\n1: 0100007F:1388 0100007F:8000 01 0:0 0:0 0 0 0 456`;
  const ipv6 = `${header}\n0: 00000000000000000000000000000000:1388 00000000000000000000000000000000:0000 0A 0:0 0:0 0 0 0 789`;
  assert.deepEqual(listenerInodes([ipv4, ipv6], 5000), ['123', '789']);
});
test('equivalent environment and runtime key order keeps the same inspection identity', () => {
  assert.equal(inspectionFingerprint({ identity: { owner: { a: 1, b: 2 }, env: { Z: 'last', A: 'first' } } }),
    inspectionFingerprint({ identity: { env: { A: 'first', Z: 'last' }, owner: { b: 2, a: 1 } } }));
});
test('apply backs up and rechecks before disabling and restarts just once before verification', async () => {
  const f = fixture(); const result = await repairCollectionJob(request(f));
  assert.deepEqual(f.calls, ['inspect', 'backup', 'inspect', 'disable', 'verify-disabled', 'restart', 'verify-restart', 'complete']);
  assert.equal(result.previousPid, 101); assert.equal(result.pid, 202); assert.equal(result.backupId, 'private-backup');
});
test('stale owner, source, configuration or gateway requires a new review before touching the process', async () => {
  for (const change of [s => s.owner.pid++, s => s.owner.startTicks = 'later', s => s.owner.runtimeSha256 = 'changed', s => s.sourceSha256 = 'changed', s => s.configurationSha256 = 'changed', s => s.gateway.port = 35002]) {
    const f = fixture(); change(f.before.identity);
    await assert.rejects(repairCollectionJob(request(f)), /Inspection changed/);
    assert.deepEqual(f.calls, ['inspect']);
  }
});
test('backup failure, drift during backup and absence of a quiet window never restart the owner', async () => {
  const backup = fixture('backup'); await assert.rejects(repairCollectionJob(request(backup)), /backup failed/); assert.equal(backup.disabled, false);
  const drift = fixture(); let reads = 0;
  drift.ops.inspect = async () => { reads++; return reads === 1 ? drift.before : { identity: { ...drift.before.identity, sourceSha256: 'changed' } }; };
  await assert.rejects(repairCollectionJob(request(drift)), /changed after backup/); assert.equal(drift.disabled, false);
  const noWindow = fixture(); await assert.rejects(repairCollectionJob({ ...request(noWindow), quietWindowReference: '' }), /quiet restart/); assert.deepEqual(noWindow.calls, ['inspect']);
});
test('post-patch guard failures never restart, and failed or uncertain restarts never restore the automatic mover', async () => {
  for (const failure of ['verify', 'restart', 'health']) {
    const f = fixture(failure); await assert.rejects(repairCollectionJob(request(f)));
    assert.equal(f.disabled, true); assert.equal(f.calls.filter(x => x === 'restart').length, failure === 'verify' ? 0 : 1);
    assert.equal(f.calls.includes('complete'), false);
  }
});
test('the transferred disabled module supports old startup imports without registering timers or writes', async () => {
  const module = await import('data:text/javascript;base64,' + Buffer.from(disabledJob).toString('base64'));
  assert.deepEqual(module.startMoveUncollectedCollectionsJob(), { enabled: false });
  assert.deepEqual(await module.runMoveUncollectedCollectionsOnce(), { moved: 0, disabled: true, reason: 'Collections require staff rescheduling.' });
});
test('the actual file replacement changes only the reviewed job, retaining other code, configuration and evidence', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'matter-collection-repair-'));
  try {
    await fs.mkdir(path.join(root, 'jobs'));
    await fs.mkdir(path.join(root, 'uploads'));
    await fs.writeFile(path.join(root, 'server.js'), '// fixture startup');
    await fs.writeFile(path.join(root, 'package.json'), '{"scripts":{"start":"node server.js"}}');
    await fs.writeFile(path.join(root, 'jobs/other.js'), '// preserve other job');
    await fs.writeFile(path.join(root, '.env'), 'FIXTURE_SECRET=retained');
    await fs.writeFile(path.join(root, 'uploads/proof.jpg'), 'original-photo');
    const target = path.join(root, 'jobs/moveUncollectedCollections.js');
    await fs.writeFile(target, '// old fixture mover', { mode: 0o640 });
    const before = await sourceFiles(root);
    assert.ok(!before.some(row => /env|uploads/.test(row.name)));
    await disableLegacyJob(root, before);
    const after = await sourceFiles(root);
    assert.deepEqual(after.filter(row => row.name !== 'jobs/moveUncollectedCollections.js'), before.filter(row => row.name !== 'jobs/moveUncollectedCollections.js'));
    assert.equal(await fs.readFile(target, 'utf8'), disabledJob);
    assert.equal(after.find(row => row.name === 'jobs/moveUncollectedCollections.js').mode, before.find(row => row.name === 'jobs/moveUncollectedCollections.js').mode);
    assert.equal(await fs.readFile(path.join(root, '.env'), 'utf8'), 'FIXTURE_SECRET=retained');
    assert.equal(await fs.readFile(path.join(root, 'uploads/proof.jpg'), 'utf8'), 'original-photo');
    await assert.rejects(disableLegacyJob(root, before), /source changed/);
    const expected = before.map(row => row.name === 'jobs/moveUncollectedCollections.js' ? { ...row, sha256: createHash('sha256').update(disabledJob).digest('hex') } : row);
    assert.deepEqual(after, expected);
  } finally {
    assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep));
    await fs.rm(root, { recursive: true, force: true });
  }
});
test('repair is explicitly manual, main-only, production-gated and serialized with deployment', async () => {
  const workflow = (await fs.readFile(new URL('../workflows/collection-job-repair.yml', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  assert.match(workflow, /^  workflow_dispatch:/m); assert.doesNotMatch(workflow, /^  (push|schedule|pull_request):/m);
  assert.match(workflow, /if: github.ref == 'refs\/heads\/main' && github.event_name == 'workflow_dispatch'/);
  assert.match(workflow, /environment: production/); assert.match(workflow, /group: production-deploy\n  cancel-in-progress: false/);
  assert.match(workflow, /node --test .github\/scripts\/collection-job-repair.test.mjs/);
});
