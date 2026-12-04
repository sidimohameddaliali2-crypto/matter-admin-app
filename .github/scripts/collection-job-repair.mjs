import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

// This operator is transferred independently of the retained job-owner checkout.
export const disabledJob = `// Owner: collection dates change only through explicit staff rescheduling.
export async function runMoveUncollectedCollectionsOnce() {
  return { moved: 0, disabled: true, reason: 'Collections require staff rescheduling.' };
}
export function startMoveUncollectedCollectionsJob() {
  return { enabled: false };
}
`;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const canonical = value => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const digest = value => hash(JSON.stringify(canonical(value)));
const run = promisify(execFile);
const absent = error => { if (error.code === 'ENOENT') return null; throw error; };
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const requireThat = (value, message) => { if (!value) throw Object.assign(Error(message), { safeMessage: message }); };
const jobPath = 'jobs/moveUncollectedCollections.js';

async function privateDirectory(directory) {
  await fs.mkdir(directory, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
  const stat = await fs.lstat(directory);
  requireThat(stat.isDirectory() && !stat.isSymbolicLink() && stat.uid === process.getuid() && !(stat.mode & 0o077), 'Unsafe private directory');
}
async function privateJson(file, data) {
  const handle = await fs.open(file, 'wx', 0o600);
  try { await handle.writeFile(JSON.stringify(data)); await handle.sync(); } finally { await handle.close(); }
}
async function health(port) {
  const response = await fetch(`http://127.0.0.1:${port}/api/health`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
  requireThat(response.ok, 'Unhealthy API'); return response.json();
}
async function socketStatus(socketPath) {
  return new Promise((resolve, reject) => {
    const request = http.get({ socketPath, path: '/status' }, response => {
      let body = '';
      response.on('data', chunk => { body += chunk; if (body.length > 16384) request.destroy(Error('Oversize gateway status')); });
      response.on('error', reject); response.on('aborted', () => reject(Error('Interrupted gateway status')));
      response.on('end', () => { try { requireThat(response.statusCode === 200, 'Gateway refused'); resolve(JSON.parse(body)); } catch (error) { reject(error); } });
    });
    request.on('error', reject); request.setTimeout(5000, () => request.destroy(Error('Gateway timed out')));
  });
}
export async function sourceFiles(root) {
  const rows = [];
  async function visit(relative = '') {
    for (const entry of (await fs.readdir(path.join(root, relative), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.') || ['node_modules', 'uploads', 'logs', 'tmp', 'ecosystem.config.cjs'].includes(entry.name)) continue;
      const name = path.posix.join(relative, entry.name), file = path.join(root, name), stat = await fs.lstat(file);
      requireThat(!stat.isSymbolicLink(), 'Source contains an unqualified symlink');
      if (stat.isDirectory()) await visit(name);
      else if (stat.isFile()) rows.push({ name, sha256: hash(await fs.readFile(file)), mode: stat.mode & 0o777 });
      else throw Error('Unsupported source entry');
    }
  }
  await visit();
  requireThat(rows.some(row => row.name === 'server.js') && rows.some(row => row.name === jobPath), 'Legacy source is incomplete');
  return rows;
}
export async function disableLegacyJob(sourceRoot, files) {
  const target = path.join(sourceRoot, jobPath), temporary = target + `.disabled-${randomUUID()}`;
  const row = files.find(row => row.name === jobPath);
  requireThat(row && hash(await fs.readFile(target)) === row.sha256, 'Job source changed');
  const handle = await fs.open(temporary, 'wx', row.mode);
  try { await handle.chmod(row.mode); await handle.writeFile(disabledJob); await handle.sync(); } finally { await handle.close(); }
  await fs.rename(temporary, target);
}
function healthyOwner(body) {
  return body.database === 'connected' && body.deployment?.role === 'legacy-jobs'
    && body.deployment.backgroundJobs === true && body.deployment.socketBusReady === true && body.deployment.ready === true;
}
export function qualifiesStartup({ script, args, sourceRoot, cwd = sourceRoot, appRoot = path.dirname(sourceRoot), startCommand, execMode, instances }) {
  if (!['fork', 'fork_mode'].includes(execMode) || Number(instances || 1) !== 1) return false;
  if (script === path.join(sourceRoot, 'server.js')) return cwd === sourceRoot;
  const argumentsList = Array.isArray(args) ? args : typeof args === 'string' ? args.trim().split(/\s+/) : [];
  return ['npm', 'npm-cli.js'].includes(path.basename(script || ''))
    && startCommand === 'node server.js' && (
      (cwd === sourceRoot && JSON.stringify(argumentsList) === '["start"]')
      || (cwd === appRoot && JSON.stringify(argumentsList) === '["start","--prefix","server"]')
    );
}
export async function qualifiedProcessTree(ownerPid, npmStartup, sourceRoot, readProcess, ownerCwd = sourceRoot) {
  const root = await readProcess(ownerPid), nodes = [root];
  requireThat(root.cwd === ownerCwd, 'Actual owner working directory differs');
  if (!npmStartup) {
    requireThat(root.children.length === 0, 'Legacy server has child work');
    return { applicationPid: ownerPid, nodes };
  }
  requireThat(root.children.length === 1, 'Unexpected npm process tree');
  let app = await readProcess(root.children[0]); nodes.push(app);
  if (['sh', 'dash', 'bash'].includes(path.basename(app.argv[0] || ''))) {
    requireThat(app.argv.length === 3 && app.argv[1] === '-c' && app.argv[2] === 'node server.js'
      && app.cwd === sourceRoot && app.children.length === 1, 'Unexpected npm launcher');
    app = await readProcess(app.children[0]); nodes.push(app);
  }
  requireThat(path.basename(app.argv[0] || '') === 'node' && app.argv.length === 2
    && path.resolve(app.cwd, app.argv[1]) === path.join(sourceRoot, 'server.js') && app.cwd === sourceRoot
    && app.children.length === 0, 'Unexpected server child work');
  return { applicationPid: app.pid, nodes };
}
export function listenerInodes(contents, port) {
  return contents.flatMap(content => content.trim().split('\n').slice(1)).map(line => line.trim().split(/\s+/))
    .filter(fields => fields[3] === '0A' && Number.parseInt(fields[1]?.split(':').at(-1), 16) === port)
    .map(fields => fields[9]);
}
export async function requireOldApplicationStopped(tree, readProcess) {
  const original = tree.nodes.find(node => node.pid === tree.applicationPid);
  let current;
  try { current = await readProcess(original.pid); }
  catch (error) { if (['ENOENT', 'ESRCH'].includes(error.code)) return; throw error; }
  requireThat(current.startTicks !== original.startTicks || current.state === 'Z', 'Old application still runs; its timer may still be active');
}
export function inspectionFingerprint(snapshot) { return digest(snapshot.identity); }

// No source, process, routing or environment changes occur before the backup and final recheck.
export async function repairCollectionJob({ mode, expectedInspection, quietWindowReference, ops }) {
  requireThat(['inspect', 'apply'].includes(mode), 'Choose inspect or apply');
  const before = await ops.inspect();
  const inspectionSha256 = inspectionFingerprint(before);
  if (mode === 'inspect') {
    const inspectionId = await ops.recordInspection(before);
    return { status: 'inspection-only', inspectionId, inspectionSha256, ...before.summary };
  }
  requireThat(/^[a-f0-9]{64}$/.test(expectedInspection || '') && expectedInspection === inspectionSha256, 'Inspection changed; inspect and review again');
  // This is an explicit operator acknowledgement, not an automated claim that async jobs drained.
  requireThat(typeof quietWindowReference === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9 .:_/-]{7,159}$/.test(quietWindowReference), 'Record the owner-confirmed quiet restart window reference');
  const backup = await ops.backup(before, quietWindowReference);
  requireThat(inspectionFingerprint(await ops.inspect()) === inspectionSha256, 'Owner changed after backup; nothing restarted');
  await ops.disable(before);
  await ops.verifyDisabled(before);
  // Restart only the captured registration. Never reload all, recreate it, or update its environment.
  await ops.restart(before);
  const after = await ops.verifyRestart(before);
  await ops.complete(backup, before, after);
  return { status: 'disabled-and-restarted', backupId: backup.id, previousPid: before.identity.owner.pid, pid: after.identity.owner.pid, jobSha256: hash(disabledJob) };
}

export async function hostOperations(appRoot) {
  requireThat(process.platform === 'linux', 'Linux required');
  appRoot = await fs.realpath(appRoot);
  const root = path.join(appRoot, '.api'); await privateDirectory(root);
  const lock = path.join(root, 'deploy.lock'); await fs.mkdir(lock, { mode: 0o700 });
  const pm2 = async args => run('pm2', args, { timeout: 180000, maxBuffer: 16 * 1024 * 1024 });
  const readProcess = async pid => {
    requireThat(Number.isSafeInteger(Number(pid)) && Number(pid) > 0, 'Invalid process ID');
    const proc = `/proc/${pid}`;
    const stat = await fs.readFile(`${proc}/stat`, 'utf8');
    const children = (await fs.readFile(`${proc}/task/${pid}/children`, 'utf8')).trim();
    return { pid: Number(pid), startTicks: stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19],
      state: stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0],
      argv: (await fs.readFile(`${proc}/cmdline`, 'utf8')).split('\0').filter(Boolean),
      cwd: await fs.realpath(`${proc}/cwd`), children: children ? children.split(/\s+/).map(Number) : [] };
  };
  const requireListener = async (pid, port) => {
    const tcp = await Promise.all(['tcp', 'tcp6'].map(name => fs.readFile(`/proc/net/${name}`, 'utf8')));
    const listeners = listenerInodes(tcp, port);
    const descriptors = await fs.readdir(`/proc/${pid}/fd`);
    const links = await Promise.all(descriptors.map(fd => fs.readlink(`/proc/${pid}/fd/${fd}`).catch(error => {
      if (error.code === 'ENOENT') return ''; throw error;
    })));
    const owned = new Set(links.map(link => /^socket:\[(\d+)\]$/.exec(link)?.[1]).filter(Boolean));
    requireThat(listeners.length > 0 && listeners.every(inode => owned.has(inode)), 'Port 5000 is not owned exclusively by the qualified application');
  };
  const inspect = async () => {
    requireThat(!await fs.lstat(path.join(root, 'pending.json')).catch(absent), 'Pending API handoff');
    const current = await readJson(path.join(root, 'current.json'));
    requireThat(!current.retirementPending && current.candidate?.role === 'web', 'A settled managed web release is required');
    const config = await readJson(path.join(root, 'gateway.private.json'));
    requireThat(config.socketPath === path.join(root, 'control/gateway.sock'), 'Unqualified gateway socket');
    const gateway = await socketStatus(config.socketPath);
    requireThat(gateway.sha256 === config.sha256 && gateway.protocol === config.protocol && gateway.instanceId
      && gateway.port === current.candidate.port && gateway.port !== 5000 && !(gateway.active?.[5000] > 0), 'Job owner still serves traffic or gateway changed');
    const processes = JSON.parse((await pm2(['jlist'])).stdout);
    const owners = processes.filter(p => p.name === 'matter-delivery-api');
    requireThat(owners.length === 1 && owners[0].pm2_env.status === 'online' && owners[0].pid > 0, 'Exactly one online legacy job owner is required');
    const owner = owners[0], env = owner.pm2_env;
    const sourceRoot = await fs.realpath(path.join(appRoot, 'server'));
    const ownerCwd = await fs.realpath(env.pm_cwd);
    requireThat(sourceRoot === path.join(appRoot, 'server') && [appRoot, sourceRoot].includes(ownerCwd), 'Unexpected legacy checkout');
    const packageJson = await readJson(path.join(sourceRoot, 'package.json'));
    requireThat(qualifiesStartup({ script: env.pm_exec_path, args: env.args, sourceRoot,
      cwd: ownerCwd, appRoot, startCommand: packageJson.scripts?.start, execMode: env.exec_mode, instances: env.instances }), 'Unqualified legacy startup path');
    const files = await sourceFiles(sourceRoot);
    const configuration = {};
    for (const name of ['.env', '.env.local', 'ecosystem.config.cjs']) {
      const file = path.join(sourceRoot, name), stat = await fs.lstat(file).catch(absent);
      if (stat) { requireThat(stat.isFile() && !stat.isSymbolicLink(), 'Unsafe legacy configuration'); configuration[name] = hash(await fs.readFile(file)); }
    }
    const tree = await qualifiedProcessTree(owner.pid, ['npm', 'npm-cli.js'].includes(path.basename(env.pm_exec_path)), sourceRoot, readProcess, ownerCwd);
    const startTicks = tree.nodes[0].startTicks;
    const ownerHealth = await health(5000), webHealth = await health(gateway.port);
    requireThat(healthyOwner(ownerHealth), 'Legacy job owner is not ready');
    await requireListener(tree.applicationPid, 5000);
    requireThat((await readProcess(tree.applicationPid)).startTicks === tree.nodes.find(node => node.pid === tree.applicationPid).startTicks, 'Application changed during inspection');
    requireThat(webHealth.database === 'connected' && webHealth.deployment?.ready && webHealth.deployment?.releaseId === current.candidate.releaseId, 'Serving web release is not ready');
    // Pin startup configuration without ever printing its secrets.
    const effectiveEnvironment = { ...(env.env || {}) };
    for (const [key, value] of Object.entries(env)) if (/^[A-Z][A-Z0-9_]*$/.test(key) && ['string', 'number', 'boolean'].includes(typeof value)) effectiveEnvironment[key] = value;
    const runtime = { cwd: env.pm_cwd, script: env.pm_exec_path, args: env.args, interpreter: env.exec_interpreter,
      execMode: env.exec_mode, instances: env.instances, nodeArgs: env.node_args, environment: effectiveEnvironment };
    const processIdentity = { pmId: owner.pm_id, pid: owner.pid, startTicks, runtimeSha256: digest(runtime) };
    const treeIdentity = { ...tree, nodes: tree.nodes.map(({ state, ...node }) => node) };
    const identity = { owner: processIdentity, processTreeSha256: digest(treeIdentity), sourceSha256: digest(files), configurationSha256: digest(configuration),
      gateway: { instanceId: gateway.instanceId, sha256: gateway.sha256, port: gateway.port }, webRelease: current.candidate.releaseId };
    return { identity, tree, files, configuration, sourceRoot, processes, runtime, ownerHealth, summary: {
      pid: owner.pid, pmId: owner.pm_id, sourceSha256: identity.sourceSha256,
      cwd: runtime.cwd, executable: runtime.script, interpreter: runtime.interpreter, argsSha256: digest(runtime.args),
      startTicks, applicationPid: tree.applicationPid, runtimeSha256: processIdentity.runtimeSha256, sourceManifest: files, configurationHashes: configuration,
      jobSha256: files.find(row => row.name === jobPath).sha256, disabledJobSha256: hash(disabledJob),
      webRelease: identity.webRelease, quietRestartWindowRequired: true
    } };
  };
  let backup;
  return { inspect, close: () => fs.rmdir(lock),
    recordInspection: async before => {
      const parent = path.join(root, 'collection-job-inspections'); await privateDirectory(parent);
      const id = randomUUID();
      await privateJson(path.join(parent, `${id}.private.json`), { identity: before.identity, files: before.files,
        configuration: before.configuration, runtime: before.runtime, tree: before.tree, observedAt: new Date().toISOString() });
      return id;
    },
    backup: async (before, quietWindowReference) => {
      const parent = path.join(root, 'collection-job-repairs'); await privateDirectory(parent);
      const id = randomUUID(), directory = path.join(parent, id); await privateDirectory(directory);
      backup = { id, directory };
      await privateJson(path.join(directory, 'before.private.json'), { identity: before.identity, tree: before.tree, files: before.files, configuration: before.configuration, quietWindowReference, recordedAt: new Date().toISOString() });
      await privateJson(path.join(directory, 'pm2.private.json'), before.processes);
      for (const row of before.files) {
        const bytes = await fs.readFile(path.join(before.sourceRoot, row.name));
        requireThat(hash(bytes) === row.sha256, 'Source changed during backup');
        const file = path.join(directory, 'source', row.name); await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        await fs.writeFile(file, bytes, { mode: 0o600, flag: 'wx' });
        requireThat(hash(await fs.readFile(file)) === row.sha256, 'Backup verification failed');
      }
      for (const [name, sha256] of Object.entries(before.configuration)) {
        const bytes = await fs.readFile(path.join(before.sourceRoot, name)); requireThat(hash(bytes) === sha256, 'Configuration changed');
        await fs.writeFile(path.join(directory, name), bytes, { mode: 0o600, flag: 'wx' });
      }
      return backup;
    },
    disable: before => disableLegacyJob(before.sourceRoot, before.files),
    verifyDisabled: async before => {
      const after = await inspect();
      const expected = before.files.map(row => row.name === jobPath ? { ...row, sha256: hash(disabledJob) } : row);
      requireThat(digest(after.files) === digest(expected), 'Unexpected source change; retain backup and investigate');
      requireThat(digest({ ...after.identity, sourceSha256: before.identity.sourceSha256 }) === digest(before.identity), 'Process, configuration or routing changed before restart');
    },
    restart: async before => {
      const processes = JSON.parse((await pm2(['jlist'])).stdout);
      const owner = processes.find(p => p.pm_id === before.identity.owner.pmId);
      requireThat(owner?.name === 'matter-delivery-api' && owner.pid === before.identity.owner.pid && owner.pm2_env.status === 'online', 'Captured registration changed; do not restart');
      return pm2(['restart', String(before.identity.owner.pmId)]);
    },
    verifyRestart: async before => {
      let after;
      for (let attempt = 0; attempt < 90; attempt++) {
        try {
          after = await inspect();
          await requireOldApplicationStopped(before.tree, readProcess);
          requireThat(after.identity.owner.pid !== before.identity.owner.pid, 'Old process still running');
          requireThat(after.identity.owner.pmId === before.identity.owner.pmId && after.identity.owner.runtimeSha256 === before.identity.owner.runtimeSha256, 'Restart configuration changed');
          requireThat(after.identity.configurationSha256 === before.identity.configurationSha256 && digest(after.identity.gateway) === digest(before.identity.gateway)
            && after.identity.webRelease === before.identity.webRelease && after.ownerHealth.deployment.reportEnabled === before.ownerHealth.deployment.reportEnabled, 'Runtime ownership changed');
          const expected = before.files.map(row => row.name === jobPath ? { ...row, sha256: hash(disabledJob) } : row);
          requireThat(digest(after.files) === digest(expected), 'Restart source changed');
          return after;
        } catch (error) { if (attempt === 89) throw error; await delay(1000); }
      }
    },
    complete: async (saved, before, after) => {
      await pm2(['save']);
      await privateJson(path.join(saved.directory, 'completed.private.json'), { previous: before.identity, current: after.identity, completedAt: new Date().toISOString(), jobSha256: hash(disabledJob) });
    }
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let ops;
  try {
    const request = JSON.parse(Buffer.from(process.argv[2], 'base64').toString('utf8'));
    ops = await hostOperations(request.appRoot);
    console.log(JSON.stringify(await repairCollectionJob({ ...request, ops })));
  } catch (error) {
    // Never restore the automatic mover on a failed restart or print private runtime data.
    console.error('Collection job repair stopped. ' + (error.safeMessage || 'Inspect private host state.') + ' Retain private backup/source before recovery.'); process.exitCode = 1;
  } finally { if (ops) await ops.close(); }
}
