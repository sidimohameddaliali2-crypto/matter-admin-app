// Compatibility for the single, reviewed pre-handoff job owner. This module
// never imports server.js, connects to MongoDB, starts jobs or operates PM2.
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const run = promisify(execFile);
export const legacyOwnerSha = '4136bad994e541bfa0ced6f6a2895ffdf07b7eef';
const digest = value => createHash('sha256').update(value).digest('hex');
const refuse = () => { throw Object.assign(Error('Legacy API owner is not qualified'), { safeCode: 'JOB_OWNER_NOT_QUALIFIED' }); };
const execute = (command, args, cwd) => run(command, args, { cwd, timeout: 10000, maxBuffer: 8 * 1024 * 1024 });
const initialEnvironment = bytes => Object.fromEntries(bytes.toString().split('\0').filter(Boolean).map(row => {
  const at = row.indexOf('='); return [row.slice(0, at), row.slice(at + 1)];
}));

export function processIdentity(text) {
  // comm may contain spaces and parentheses. Fields after the last ')' start
  // at stat field 3; starttime is field 22 and is stable across PID reuse.
  const fields = text.slice(text.lastIndexOf(')') + 2).trim().split(/\s+/);
  const result = { parent: Number(fields[1]), started: fields[19] };
  if (!Number.isInteger(result.parent) || !/^\d+$/.test(result.started || '')) refuse();
  return result;
}

export function localRedisAddress(value) {
  const address = new URL(value || 'redis://localhost:6379');
  if (address.protocol !== 'redis:' || !['localhost', '127.0.0.1', '[::1]'].includes(address.hostname)
    || !Number.isInteger(Number(address.port || 6379)) || Number(address.port || 6379) < 1) refuse();
  return { url: address.href, port: Number(address.port || 6379) };
}

export function subscriberBelongsToOwner(clients, sockets, pid, port) {
  const endpoint = value => value?.replace(/^\[::ffff:(.+)\]:/, '$1:').replace(/^\[(.+)\]:/, '$1:');
  const ownedEndpoints = new Set(sockets.split('\n').filter(row => row.includes(`pid=${pid},`)).flatMap(row => {
    const columns = row.trim().split(/\s+/);
    // ss -Htnp: state recv-q send-q local peer process. Redis may use IPv4
    // mapped IPv6 locally; CLIENT LIST reports that endpoint as IPv4.
    if (!columns[4]?.endsWith(':' + port)) return [];
    return [endpoint(columns[3])];
  }));
  return clients.split('\n').some(row => {
    const fields = Object.fromEntries(row.trim().split(/\s+/).map(item => item.split('=')));
    return ownedEndpoints.has(endpoint(fields.addr)) && Number(fields.sub) === 3 && Number(fields.psub) === 1;
  });
}

// expectedSha is injectable only for disposable repository fixtures. Production
// qualification below always uses the fixed reviewed legacyOwnerSha.
export async function inspectLegacyProcess(appRoot, owner, expectedSha = legacyOwnerSha) {
  if (process.platform !== 'linux' || owner?.name !== 'matter-delivery-api' || owner.pm2_env?.status !== 'online'
    || !Number.isInteger(owner.pid) || owner.pid < 2 || owner.pm2_env.exec_mode !== 'fork_mode') refuse();
  appRoot = await fs.realpath(appRoot);
  const shared = path.join(appRoot, 'server');
  if (owner.pm2_env.pm_cwd !== appRoot || await fs.realpath(owner.pm2_env.pm_exec_path) !== await fs.realpath('/usr/bin/npm')) refuse();
  const args = owner.pm2_env.args;
  if (!Array.isArray(args) || args.join(' ') !== 'start --prefix server') refuse();
  const sha = (await execute('git', ['rev-parse', 'HEAD'], appRoot)).stdout.trim();
  if (sha !== expectedSha) refuse();
  await execute('git', ['diff', '--quiet', 'HEAD', '--', 'server', 'package.json', 'package-lock.json'], appRoot);
  const listener = (await execute('ss', ['-Hltnp', 'sport = :5000'])).stdout;
  const pids = [...listener.matchAll(/pid=(\d+),/g)].map(match => Number(match[1]));
  if (pids.length !== 1) refuse();
  const pid = pids[0], proc = `/proc/${pid}`;
  const nodeIdentity = processIdentity(await fs.readFile(proc + '/stat', 'utf8'));
  let cursor = pid;
  for (let depth = 0; cursor !== owner.pid && depth < 4; depth++) {
    cursor = processIdentity(await fs.readFile(`/proc/${cursor}/stat`, 'utf8')).parent;
  }
  if (cursor !== owner.pid || await fs.realpath(proc + '/cwd') !== shared
    || await fs.realpath(proc + '/exe') !== await fs.realpath('/usr/bin/node')) refuse();
  const command = (await fs.readFile(proc + '/cmdline')).toString().split('\0').filter(Boolean);
  if (command.length !== 2 || path.resolve(shared, command[1]) !== path.join(shared, 'server.js')) refuse();
  const ticks = Number((await execute('getconf', ['CLK_TCK'])).stdout.trim());
  const boot = Number((await fs.readFile('/proc/stat', 'utf8')).match(/^btime (\d+)$/m)?.[1]);
  const startedAt = (boot + Number(nodeIdentity.started) / ticks) * 1000;
  if (!Number.isFinite(startedAt) || !ticks || !boot) refuse();
  const require = createRequire(path.join(shared, 'package.json'));
  const env = initialEnvironment(await fs.readFile(proc + '/environ'));
  const files = (await execute('git', ['ls-files', '-z', '--', 'server'], appRoot)).stdout.split('\0').filter(Boolean);
  for (const file of files) {
    const stat = await fs.lstat(path.join(appRoot, file));
    if (!stat.isFile() || stat.mtimeMs > startedAt) refuse();
  }
  for (const name of ['.env', '.env.local']) {
    const file = path.join(shared, name);
    const stat = await fs.lstat(file).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (!stat) continue;
    if (!stat.isFile() || stat.mtimeMs > startedAt) refuse();
    const parsed = require('dotenv').parse(await fs.readFile(file));
    for (const [key, value] of Object.entries(parsed)) if (name === '.env.local' || env[key] === undefined) env[key] = value;
  }
  if (env.LOCAL_PREVIEW_MODE === '1' || env.MATTER_API_RELEASE || env.MATTER_API_WEB_ONLY || Number(env.PORT || 5000) !== 5000) refuse();
  const redis = localRedisAddress(env.REDIS_URL);
  const identity = { sha, pid, started: nodeIdentity.started, pm2Pid: owner.pid,
    pm2Started: processIdentity(await fs.readFile(`/proc/${owner.pid}/stat`, 'utf8')).started,
    environment: digest(JSON.stringify(Object.entries(env).sort(([a], [b]) => a.localeCompare(b)))), reportEnabled: env.DRIVER_AUDIT_ENABLED === '1' };
  return { identity, redis, require };
}

export async function probeLegacyBus({ redis, require, identity }, expectedPeers) {
  if (!Number.isInteger(expectedPeers) || expectedPeers < 1) refuse();
  const { createClient } = require('redis');
  const { Server } = require('socket.io');
  const { createAdapter } = require('@socket.io/redis-adapter');
  const pub = createClient({ url: redis.url, socket: { reconnectStrategy: false, connectTimeout: 3000 }, disableOfflineQueue: true });
  const sub = pub.duplicate();
  pub.on('error', () => {}); sub.on('error', () => {});
  let adapterFailed = false;
  // The adapter deliberately does not await its subscribe/unsubscribe calls.
  // Observe their rejections as well, including a broker drop during cleanup.
  const observe = client => new Proxy(client, { get(target, key) {
    const value = Reflect.get(target, key);
    if (typeof value !== 'function') return value;
    if (!['publish', 'pubSubNumSub', 'sendCommand', 'pSubscribe', 'subscribe', 'pUnsubscribe', 'unsubscribe'].includes(key)) return value.bind(target);
    return (...args) => {
      const pending = value.apply(target, args);
      pending.catch(() => { adapterFailed = true; });
      return pending;
    };
  } });
  let io;
  const bounded = promise => Promise.race([promise, delay(5000, undefined, { ref: false }).then(refuse)]);
  try {
    await bounded(Promise.all([pub.connect(), sub.connect()]));
    const clients = await bounded(pub.sendCommand(['CLIENT', 'LIST', 'TYPE', 'PUBSUB']));
    const sockets = (await execute('ss', ['-Htnp'])).stdout;
    if (!subscriberBelongsToOwner(clients, sockets, identity.pid, redis.port)) refuse();
    const channel = 'socket.io-request#/#';
    const count = async () => Number((await bounded(pub.sendCommand(['PUBSUB', 'NUMSUB', channel])))[1]);
    if (await count() !== expectedPeers) refuse();
    // Unlistened observer: a standard adapter request to a new empty room
    // proves round trips without collecting staff handshakes or emitting events.
    io = new Server(http.createServer());
    io.adapter(createAdapter(observe(pub), observe(sub), { requestsTimeout: 3000 }));
    let joined = false;
    for (let attempt = 0; attempt < 30; attempt++) {
      if (await count() === expectedPeers + 1) { joined = true; break; }
      await delay(50);
    }
    if (!joined) refuse();
    const socketsInProbeRoom = await bounded(io.in('matter-deployment-probe-' + randomUUID()).fetchSockets());
    if (adapterFailed || socketsInProbeRoom.length !== 0 || await count() !== expectedPeers + 1) refuse();
    return { socketBusReady: true, peers: expectedPeers };
  } finally {
    try { if (io) await io.close(); }
    finally {
      // Adapter.close queues unsubscribe operations without awaiting them. QUIT
      // drains that queue before closing; bound cleanup for broker failure.
      for (const client of [sub, pub]) if (client.isOpen) {
        await bounded(client.quit()).catch(async () => { if (client.isOpen) await client.disconnect().catch(() => {}); });
      }
    }
  }
}

export function modernOwnerReady(body) {
  return body.database === 'connected' && body.deployment?.role === 'legacy-jobs'
    && body.deployment.backgroundJobs === true && body.deployment.socketBusReady === true
    && body.deployment.ready === true && typeof body.deployment.reportEnabled === 'boolean';
}

export function publicApiMatches(body, selected, qualification, upstreamPort) {
  if (selected.role === 'jobs' && qualification.kind === 'legacy') {
    return body.success === true && body.database === 'connected' && !Object.hasOwn(body, 'deployment')
      && selected.port === 5000 && upstreamPort === 5000;
  }
  return body.database === 'connected' && body.deployment?.ready === true
    && (selected.role === 'jobs' ? body.deployment.role === 'legacy-jobs' : body.deployment.releaseId === selected.releaseId);
}

export async function qualifyJobOwner({ appRoot, owner, body, expectedPeers, previous }, dependencies = {}) {
  if (Object.hasOwn(body, 'deployment')) {
    if (previous?.kind === 'legacy' || !modernOwnerReady(body)) refuse();
    return { kind: 'modern', reportEnabled: body.deployment.reportEnabled };
  }
  if (previous?.kind === 'modern' || body.success !== true || body.database !== 'connected') refuse();
  const inspect = dependencies.inspect || inspectLegacyProcess;
  const probe = dependencies.probe || probeLegacyBus;
  const inspected = await inspect(appRoot, owner);
  if (previous && JSON.stringify(inspected.identity) !== JSON.stringify(previous.identity)) refuse();
  await probe(inspected, expectedPeers);
  // Re-read source/config/PID identity after asynchronous broker round trips.
  const after = await inspect(appRoot, owner);
  if (JSON.stringify(after.identity) !== JSON.stringify(inspected.identity)) refuse();
  return { kind: 'legacy', identity: inspected.identity, reportEnabled: inspected.identity.reportEnabled };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const appRoot = process.argv[2];
    const processes = JSON.parse((await execute('pm2', ['jlist'])).stdout);
    const owners = processes.filter(item => item.name === 'matter-delivery-api');
    if (owners.length !== 1) refuse();
    const response = await fetch('http://127.0.0.1:5000/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!response.ok) refuse();
    const expectedPeers = 1 + processes.filter(item => /^matter-api-[a-f0-9]{40}-\d+-\d+$/.test(item.name) && item.pm2_env.status === 'online').length;
    const result = await qualifyJobOwner({ appRoot, owner: owners[0], body: await response.json(), expectedPeers });
    console.log(JSON.stringify({ qualified: true, kind: result.kind, pid: result.identity?.pid, reportEnabled: result.reportEnabled, restarted: false }));
  } catch {
    // Subprocess/library errors can contain paths or broker credentials.
    console.error('JOB_OWNER_NOT_QUALIFIED: source, process, configuration or Redis verification failed. No production process was changed.');
    process.exitCode = 1;
  }
}
