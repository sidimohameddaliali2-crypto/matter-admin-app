import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { inspectLegacyProcess, probeLegacyBus, qualifyJobOwner, processIdentity, localRedisAddress, subscriberBelongsToOwner, publicApiMatches } from './api-legacy-owner.mjs';
import { handoffApi } from './api-handoff.mjs';

const oldHealth = { success: true, database: 'connected' };
const identity = { sha: 'fixture', pid: 101, started: '100', pm2Pid: 99, reportEnabled: true };
test('old rollback health is restricted to the qualified original; new candidates still require their exact ready release', () => {
  const previous = { role: 'jobs', port: 5000 }, legacy = { kind: 'legacy' }, candidate = { role: 'web', releaseId: 'candidate', port: 35001 };
  assert.equal(publicApiMatches(oldHealth, previous, legacy, 5000), true);
  assert.equal(publicApiMatches(oldHealth, previous, legacy, 35001), false);
  assert.equal(publicApiMatches({ ...oldHealth, deployment: {} }, previous, legacy, 5000), false);
  assert.equal(publicApiMatches(oldHealth, previous, { kind: 'modern' }, 5000), false);
  assert.equal(publicApiMatches(oldHealth, candidate, legacy, 35001), false);
  const ready = { ...oldHealth, deployment: { ready: true, releaseId: 'candidate' } };
  assert.equal(publicApiMatches(ready, candidate, legacy, 35001), true);
  assert.equal(publicApiMatches({ ...ready, deployment: { ...ready.deployment, ready: false } }, candidate, legacy, 35001), false);
  assert.equal(publicApiMatches({ ...ready, deployment: { ...ready.deployment, releaseId: 'wrong' } }, candidate, legacy, 35001), false);
});
test('old health needs positive identity and broker proof; explicit modern failures cannot fall back', async () => {
  let probes = 0;
  const dependencies = { inspect: async () => ({ identity }), probe: async () => { probes++; } };
  const args = { appRoot: '/fixture', owner: {}, body: oldHealth, expectedPeers: 1 };
  const qualified = await qualifyJobOwner(args, dependencies);
  assert.equal(qualified.kind, 'legacy'); assert.equal(qualified.reportEnabled, true); assert.equal(probes, 1);
  for (const body of [{ ...oldHealth, deployment: {} }, { ...oldHealth, deployment: null }, { success: true, database: 'disconnected' }]) {
    await assert.rejects(qualifyJobOwner({ ...args, body }, dependencies));
  }
  assert.equal(probes, 1);
  const changed = { ...qualified, identity: { ...identity, started: '99' } };
  await assert.rejects(qualifyJobOwner({ ...args, previous: changed }, dependencies));
  await assert.rejects(qualifyJobOwner(args, { ...dependencies, probe: async () => { throw Error('broker unavailable'); } }));
  let reads = 0;
  await assert.rejects(qualifyJobOwner(args, { ...dependencies, inspect: async () => ({ identity: { ...identity, started: String(reads++) } }) }));
  const modern = { ...oldHealth, deployment: { role: 'legacy-jobs', backgroundJobs: true, socketBusReady: true, ready: true, reportEnabled: false } };
  assert.deepEqual(await qualifyJobOwner({ ...args, body: modern }, { inspect: async () => assert.fail('modern path must not use legacy proof') }), { kind: 'modern', reportEnabled: false });
  await assert.rejects(qualifyJobOwner({ ...args, body: modern, previous: qualified }, dependencies));
});

test('PID parser tolerates spaces; Redis proof requires a local endpoint belonging to that exact Node PID', () => {
  assert.deepEqual(processIdentity('123 (node (worker)) S 99 ' + Array(17).fill('0').join(' ') + ' 456 0'), { parent: 99, started: '456' });
  assert.equal(localRedisAddress().port, 6379);
  for (const value of ['redis://example.com:6379', 'rediss://localhost', 'http://127.0.0.1']) assert.throws(() => localRedisAddress(value));
  const clients = 'id=10 addr=127.0.0.1:41234 sub=3 psub=1 cmd=subscribe';
  const sockets = 'ESTAB 0 0 127.0.0.1:41234 127.0.0.1:6379 users:(("node",pid=101,fd=30))';
  assert.equal(subscriberBelongsToOwner(clients, sockets, 101, 6379), true);
  assert.equal(subscriberBelongsToOwner(clients, sockets, 102, 6379), false);
  assert.equal(subscriberBelongsToOwner(clients.replace('sub=3', 'sub=1'), sockets, 101, 6379), false);
  assert.equal(subscriberBelongsToOwner(clients.replace('127.0.0.1', '[::1]'), sockets.replaceAll('127.0.0.1', '[::1]'), 101, 6379), true);
  assert.equal(subscriberBelongsToOwner(clients, sockets.replace('127.0.0.1:41234', '[::ffff:127.0.0.1]:41234'), 101, 6379), true);
});

test('legacy ownership survives successful handoff and verified rollback; failed requalification cannot switch traffic', async () => {
  for (const failure of [null, 'public', 'qualification']) {
    let target = 5000, ownerStarts = 0, candidateStopped = false, switched = false;
    const candidate = { role: 'web', name: 'candidate', port: 35001 }, previous = { role: 'jobs', name: 'matter-delivery-api', port: 5000 };
    const ops = {
      recordPending: async () => {}, start: async selected => { assert.equal(selected, candidate); ownerStarts += selected === previous ? 1 : 0; },
      ready: async () => {}, switchTraffic: async () => { if (failure === 'qualification') throw Error('owner changed'); target = 35001; switched = true; return { drainToken: 5000 }; },
      publicReady: async selected => { if (failure === 'public' && selected === candidate) throw Error('unhealthy candidate'); assert.equal(target, selected.port); },
      publishWebsite: async () => ({ changed: false }), commit: async () => {}, clearPending: async () => {}, retirementResult: async () => {},
      restoreTraffic: async () => { target = 5000; return { drainToken: 35001 }; }, discard: async selected => { assert.equal(selected, candidate); candidateStopped = true; },
      retire: async () => assert.fail('job owner must never be retired'),
    };
    if (failure) await assert.rejects(handoffApi({ candidate, previous, ops }));
    else assert.equal((await handoffApi({ candidate, previous, ops })).committed, true);
    assert.equal(ownerStarts, 0); assert.equal(candidateStopped, Boolean(failure));
    assert.equal(target, failure ? 5000 : 35001);
    if (failure === 'qualification') assert.equal(switched, false);
  }
});

const execute = promisify(execFile);
const require = createRequire(new URL('../../server/package.json', import.meta.url));
test('real Linux npm child, local Redis round trips, unchanged job ticks and stale identity refusal', {
  skip: process.platform !== 'linux' || !process.env.LEGACY_REDIS_TEST,
  timeout: 120000,
}, async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'matter-legacy-proof-'));
  const server = path.join(root, 'server'); await fs.mkdir(server);
  let child, redisProcess, extra, pub, decoy;
  const redisPort = 16379;
  const git = args => execute('git', args, { cwd: root });
  try {
    await fs.writeFile(path.join(server, 'package.json'), JSON.stringify({ type: 'module', scripts: { start: 'node server.js' } }));
    await fs.symlink(path.resolve('server/node_modules'), path.join(server, 'node_modules'));
    await fs.writeFile(path.join(server, '.env'), `REDIS_URL=redis://127.0.0.1:${redisPort}\nJWT_SECRET=fixture-secret-never-output\nDRIVER_AUDIT_ENABLED=1\n`);
    await fs.writeFile(path.join(root, '.gitignore'), 'server/.env\nserver/node_modules\nserver/ticks\n');
    await fs.writeFile(path.join(server, 'server.js'), `
      import fs from 'node:fs'; import http from 'node:http'; import { createRequire } from 'node:module';
      const require = createRequire(import.meta.url);
      const { Server } = require('socket.io'), { createAdapter } = require('@socket.io/redis-adapter'), { createClient } = require('redis');
      require('dotenv').config();
      const server = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({success:true,database:'connected'})); });
      const io = new Server(server), pub = createClient({url:process.env.REDIS_URL}), sub = pub.duplicate();
      await pub.connect(); await sub.connect(); io.adapter(createAdapter(pub, sub));
      let ticks = 0; setInterval(() => fs.writeFileSync('ticks', String(++ticks)), 60);
      server.listen(5000, '127.0.0.1');
    `);
    await git(['init', '-q']); await git(['add', '.']);
    await git(['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'isolated legacy fixture']);
    const sha = (await git(['rev-parse', 'HEAD'])).stdout.trim();
    redisProcess = spawn('redis-server', ['--port', String(redisPort), '--bind', '127.0.0.1', '--save', '', '--appendonly', 'no', '--dir', root], { stdio: 'ignore' });
    await delay(1200); // files must predate the real process start, including btime rounding
    let childError = '';
    child = spawn('/usr/bin/npm', ['start', '--prefix', 'server'], { cwd: root, stdio: ['ignore', 'ignore', 'pipe'], detached: true,
      env: { ...process.env, PATH: '/usr/bin:/bin:' + process.env.PATH, LOCAL_PREVIEW_MODE: '0', PORT: '5000' } });
    child.stderr.on('data', bytes => { childError += bytes; });
    let ready = false;
    for (let attempt = 0; attempt < 600; attempt++) {
      try { ready = (await fetch('http://127.0.0.1:5000/api/health')).ok; } catch {}
      if (ready) break; await delay(100);
    }
    assert.equal(ready, true, childError);
    const owner = { name: 'matter-delivery-api', pid: child.pid, pm2_env: { status: 'online', exec_mode: 'fork_mode', pm_cwd: root, pm_exec_path: '/usr/bin/npm', args: ['start', '--prefix', 'server'] } };
    const inspect = (appRoot, selected) => inspectLegacyProcess(appRoot, selected, sha);
    const inspected = await inspect(root, owner);
    const before = Number(await fs.readFile(path.join(server, 'ticks'), 'utf8'));
    const args = { appRoot: root, owner, body: oldHealth, expectedPeers: 1 };
    const qualified = await qualifyJobOwner(args, { inspect });
    assert.equal(qualified.reportEnabled, true);
    assert.equal(JSON.stringify(qualified).includes('fixture-secret'), false);
    await delay(150);
    assert.ok(Number(await fs.readFile(path.join(server, 'ticks'), 'utf8')) > before);
    assert.equal((await inspect(root, owner)).identity.pid, inspected.identity.pid);
    await assert.rejects(inspectLegacyProcess(root, owner)); // production refuses unreviewed SHA
    await assert.rejects(probeLegacyBus(inspected, 2)); // subscriber count is not a readiness bypass
    const { createClient } = require('redis');
    pub = createClient({ url: inspected.redis.url }); await pub.connect();
    const { Server } = require('socket.io'); const { createAdapter } = require('@socket.io/redis-adapter');
    extra = new Server((await import('node:http')).createServer());
    decoy = pub.duplicate(); await decoy.connect();
    extra.adapter(createAdapter(pub, decoy)); await delay(100);
    await qualifyJobOwner({ ...args, expectedPeers: 2, previous: qualified }, { inspect });
    await extra.close(); extra = undefined;
    await decoy.quit(); decoy = pub.duplicate(); await decoy.connect();
    // A bare channel subscriber, even with the expected NUMSUB, cannot answer
    // the adapter protocol and must not qualify as a working second API.
    await decoy.subscribe('socket.io-request#/#', () => {});
    await assert.rejects(probeLegacyBus(inspected, 2));
    await decoy.quit(); decoy = undefined;
    await assert.rejects(qualifyJobOwner({ ...args, previous: { ...qualified, identity: { ...qualified.identity, pid: 1 } } }, { inspect }));
    await fs.appendFile(path.join(server, '.env'), 'DRIVER_AUDIT_ENABLED=0\n');
    await assert.rejects(qualifyJobOwner({ ...args, previous: qualified }, { inspect }));
    await fs.rm(path.join(server, '.env'));
    await fs.appendFile(path.join(server, 'server.js'), '\n// changed after startup\n');
    await assert.rejects(inspect(root, owner));
    assert.equal((await fetch('http://127.0.0.1:5000/api/health')).status, 200);
    assert.ok(Number(await fs.readFile(path.join(server, 'ticks'), 'utf8')) > before);
  } finally {
    if (extra) await extra.close();
    for (const client of [decoy, pub]) if (client?.isOpen) await client.quit().catch(() => {});
    if (child?.pid) { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
    if (redisProcess) { redisProcess.kill('SIGKILL'); await new Promise(resolve => redisProcess.once('close', resolve)); }
    await fs.rm(root, { recursive: true, force: true });
  }
});
