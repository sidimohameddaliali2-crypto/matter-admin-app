import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { hostOperations, repairCollectionJob } from './collection-job-repair.mjs';

const run = promisify(execFile);
const waitFor = async predicate => {
  for (let i = 0; i < 100; i++) { try { if (await predicate()) return; } catch {} await delay(100); }
  throw Error('Isolated fixture did not become ready');
};

test('real Linux PM2/npm repair stops the loaded old timer, keeps other jobs alive and preserves web routing', { timeout: 120000 }, async t => {
  assert.equal(process.platform, 'linux', 'Run this isolated fixture on Linux; it never targets a live host');
  for (const { prefixed, wrongListener } of [{ prefixed: true }, { prefixed: false }, { prefixed: true, wrongListener: true }]) await t.test(wrongListener ? 'reject healthy responses from an unrelated old listener' : prefixed ? 'root npm start --prefix server' : 'server npm start', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mcjob-'));
    const source = path.join(root, 'server'), api = path.join(root, '.api');
    const oldPm2Home = process.env.PM2_HOME;
    process.env.PM2_HOME = path.join(root, '.pm2');
    const pm2 = args => run('pm2', args, { env: process.env, timeout: 15000, maxBuffer: 8 * 1024 * 1024 });
    let web, gateway, unrelated, ops;
    try {
      await fs.mkdir(path.join(source, 'jobs'), { recursive: true });
      await fs.mkdir(path.join(api, 'control'), { recursive: true, mode: 0o700 });
      await fs.chmod(api, 0o700); await fs.chmod(path.join(api, 'control'), 0o700);
      const moves = path.join(root, 'moves.log'), other = path.join(root, 'other.log');
      await fs.writeFile(moves, ''); await fs.writeFile(other, '');
      const activeJob = `import fs from 'node:fs';\nexport function startMoveUncollectedCollectionsJob(){setInterval(()=>fs.appendFileSync(process.env.FIXTURE_MOVES,'move\\n'),25).unref();}\n`;
      await fs.writeFile(path.join(source, 'jobs/moveUncollectedCollections.js'), activeJob);
      await fs.writeFile(path.join(source, 'package.json'), JSON.stringify({ type: 'module', scripts: { start: 'node server.js' } }));
      await fs.writeFile(path.join(source, 'server.js'), `import http from 'node:http';
import fs from 'node:fs';
import {startMoveUncollectedCollectionsJob} from './jobs/moveUncollectedCollections.js';
startMoveUncollectedCollectionsJob();
setInterval(()=>fs.appendFileSync(process.env.FIXTURE_OTHER,'tick\\n'),30).unref();
http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({database:'connected',deployment:{role:'legacy-jobs',backgroundJobs:true,socketBusReady:true,ready:true,reportEnabled:false}}));}).listen(Number(process.env.FIXTURE_LISTEN_PORT || 5000),'127.0.0.1');
`);
      if (wrongListener) {
        unrelated = http.createServer((req, res) => res.end(JSON.stringify({ database: 'connected', deployment: { role: 'legacy-jobs', backgroundJobs: true, socketBusReady: true, ready: true } })));
        unrelated.listen(5000, '127.0.0.1'); await once(unrelated, 'listening');
      }
      const releaseId = 'a'.repeat(40) + '-1-1';
      web = http.createServer((req, res) => res.end(JSON.stringify({ database: 'connected', deployment: { ready: true, releaseId } })));
      web.listen(0, '127.0.0.1'); await once(web, 'listening');
      const port = web.address().port, socketPath = path.join(api, 'control/gateway.sock');
      const config = { protocol: 'fixture-gateway', sha256: 'b'.repeat(64), socketPath };
      gateway = http.createServer((req, res) => res.end(JSON.stringify({ protocol: config.protocol, sha256: config.sha256, instanceId: 'unchanged-fixture-gateway', port, active: {} })));
      gateway.listen(socketPath); await once(gateway, 'listening');
      await fs.writeFile(path.join(api, 'gateway.private.json'), JSON.stringify(config), { mode: 0o600 });
      await fs.writeFile(path.join(api, 'current.json'), JSON.stringify({ candidate: { role: 'web', port, releaseId }, retirementPending: false }), { mode: 0o600 });
      const processFile = path.join(root, 'process.json');
      await fs.writeFile(processFile, JSON.stringify({ apps: [{ name: 'matter-delivery-api', script: 'npm',
        args: prefixed ? ['start', '--prefix', 'server'] : ['start'], cwd: prefixed ? root : source,
        instances: 1, exec_mode: 'fork', kill_timeout: 3000,
        env: { FIXTURE_MOVES: moves, FIXTURE_OTHER: other, FIXTURE_IDENTITY: 'unchanged', FIXTURE_LISTEN_PORT: wrongListener ? '0' : '5000' } }] }));
      await pm2(['start', processFile]);
      await waitFor(async () => (await fs.readFile(moves, 'utf8')).length > 0);
      ops = await hostOperations(root);
      if (wrongListener) {
        await assert.rejects(repairCollectionJob({ mode: 'inspect', ops }), /Port 5000 is not owned/);
        assert.equal(await fs.readFile(path.join(source, 'jobs/moveUncollectedCollections.js'), 'utf8'), activeJob);
        return;
      }
      const inspection = await repairCollectionJob({ mode: 'inspect', ops });
      assert.equal(inspection.status, 'inspection-only');
      const disable = ops.disable;
      ops.disable = async before => {
        await disable(before);
        const size = (await fs.stat(moves)).size;
        await waitFor(async () => (await fs.stat(moves)).size > size); // Disk patch alone cannot clear the loaded timer.
      };
      const result = await repairCollectionJob({ mode: 'apply', expectedInspection: inspection.inspectionSha256,
        quietWindowReference: 'anonymous-isolated-fixture', ops });
      assert.equal(result.status, 'disabled-and-restarted'); assert.notEqual(result.previousPid, result.pid);
      const stableMoves = await fs.readFile(moves, 'utf8'), previousOther = (await fs.stat(other)).size;
      await delay(250);
      assert.equal(await fs.readFile(moves, 'utf8'), stableMoves, 'old timer must no longer write');
      assert.ok((await fs.stat(other)).size > previousOther, 'other background jobs still run');
      const receipt = JSON.parse(await fs.readFile(path.join(api, 'collection-job-repairs', result.backupId, 'completed.private.json'), 'utf8'));
      assert.equal(receipt.current.gateway.instanceId, 'unchanged-fixture-gateway');
      assert.equal(receipt.current.webRelease, releaseId);
      assert.equal(await fs.readFile(path.join(api, 'collection-job-repairs', result.backupId, 'source/jobs/moveUncollectedCollections.js'), 'utf8'), activeJob);
    } finally {
      if (ops) await ops.close();
      await pm2(['kill']).catch(() => {});
      if (oldPm2Home === undefined) delete process.env.PM2_HOME; else process.env.PM2_HOME = oldPm2Home;
      if (gateway) await new Promise(resolve => gateway.close(resolve));
      if (web) await new Promise(resolve => web.close(resolve));
      if (unrelated) await new Promise(resolve => unrelated.close(resolve));
      assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep));
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
