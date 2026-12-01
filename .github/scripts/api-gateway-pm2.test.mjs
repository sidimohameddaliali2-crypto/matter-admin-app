import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { prepareApiGateway, repairGatewayLauncher } from './api-gateway.mjs';
import { controlRequest } from './api-release.mjs';

test('actual PM2 reproduces the inactive wrapper and serves the preserved gateway after launcher repair', {
  skip: process.platform !== 'linux' || !process.env.PM2_BIN,
  timeout: 60000,
}, async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'matter-pm2-gateway-'));
  const execute = promisify(execFile);
  const pm2 = args => execute(process.env.PM2_BIN, args, { env: { ...process.env, PM2_HOME: path.join(root, 'pm2-home'), PM2_DISCRETE_MODE: 'true' }, timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
  const backend = http.createServer((req, res) => res.end(JSON.stringify({ database: 'connected', fixture: 'original-api' })));
  try {
    await new Promise(resolve => backend.listen(5000, '127.0.0.1', resolve));
    await prepareApiGateway(root);
    const processFile = path.join(root, '.api/gateway-process.private.json');
    const settingsFile = path.join(root, '.api/gateway.private.json');
    const settingsBytes = await fs.readFile(settingsFile), routeBytes = await fs.readFile(path.join(root, '.api/upstream.json'));
    const settings = JSON.parse(settingsBytes), runtime = path.join(root, `.api/gateway-${settings.sha256}/api-gateway.mjs`);
    const runtimeBytes = await fs.readFile(runtime);
    // Reproduce the configuration shipped in #232 with PM2's actual wrapper.
    const legacy = JSON.parse(await fs.readFile(processFile));
    legacy.apps[0].script = runtime; legacy.apps[0].args = ['serve', settingsFile]; legacy.apps[0].interpreter = process.execPath;
    const legacyBytes = Buffer.from(JSON.stringify(legacy)); await fs.writeFile(processFile, legacyBytes);
    await pm2(['start', processFile]); await delay(500);
    const originalPid = (JSON.parse((await pm2(['jlist'])).stdout).find(item => item.name === 'matter-api-gateway')).pid;
    assert.ok(originalPid > 0);
    await assert.rejects(fetch('http://127.0.0.1:34999/api/health', { signal: AbortSignal.timeout(1000) }));
    assert.deepEqual(await repairGatewayLauncher(root), { repaired: true, runtimePreserved: true, targetPreserved: true });
    assert.deepEqual(await fs.readFile(path.join(root, '.api/gateway-process.before-node-launch.json')), legacyBytes);
    assert.deepEqual(await fs.readFile(settingsFile), settingsBytes);
    assert.deepEqual(await fs.readFile(path.join(root, '.api/upstream.json')), routeBytes);
    assert.deepEqual(await fs.readFile(runtime), runtimeBytes);
    assert.equal((await repairGatewayLauncher(root)).alreadyCorrect, true);
    await pm2(['delete', 'matter-api-gateway']); await pm2(['start', processFile]);
    let healthy = false;
    for (let i = 0; i < 30; i++) {
      try {
        const response = await fetch('http://127.0.0.1:34999/api/health', { signal: AbortSignal.timeout(1000) });
        healthy = response.ok && (await response.json()).fixture === 'original-api';
        if (healthy) break;
      } catch {}
      await delay(100);
    }
    assert.equal(healthy, true);
    const status = await controlRequest(settings.socketPath);
    assert.equal(status.port, 5000); assert.equal(status.sha256, settings.sha256);
    assert.equal((await fetch('http://127.0.0.1:5000/api/health')).status, 200);
    const repairedConfig = JSON.parse(await fs.readFile(processFile));
    assert.equal(repairedConfig.apps[0].interpreter, 'none');
    assert.equal(repairedConfig.apps[0].script, process.execPath);
  } finally {
    await pm2(['kill']).catch(() => {});
    backend.closeAllConnections(); await new Promise(resolve => backend.close(resolve));
    await fs.rm(root, { recursive: true, force: true });
  }
});
