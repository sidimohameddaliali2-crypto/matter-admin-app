import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const repository = fileURLToPath(new URL('../..', import.meta.url));

test('the deployment archive resolves shared kitchen/menu imports without the live checkout or client dependencies', async () => {
  // Read the path selection used by the workflow itself. Archive tracked HEAD,
  // not the working directory: .env, uploads and untracked files cannot enter.
  const workflow = await fs.readFile(path.join(repository, '.github/workflows/deploy-digitalocean.yml'), 'utf8');
  const match = workflow.match(/^\s*git archive --format=tar HEAD (.+) \| gzip > api-source\.tar\.gz\s*$/m);
  assert.ok(match, 'Locate the production API archive command');
  const selected = match[1].trim().split(/\s+/);
  assert.ok(selected.every(value => /^[a-zA-Z0-9./_-]+$/.test(value)));
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'matter-api-package-'));
  const extract = async (name, paths) => {
    const directory = path.join(temporary, name); await fs.mkdir(directory);
    const { stdout } = await run('git', ['archive', '--format=tar', 'HEAD', ...paths], {
      cwd: repository, encoding: 'buffer', maxBuffer: 64 * 1024 * 1024,
    });
    const archive = path.join(temporary, name + '.tar'); await fs.writeFile(archive, stdout);
    await run('tar', ['-xf', archive, '-C', directory]);
    return directory;
  };
  try {
    const old = await extract('old', ['server', '.github/scripts']);
    await run(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      await assert.rejects(import('./server/services/kitchenSnackPresets.js'), error =>
        error.code === 'ERR_MODULE_NOT_FOUND' && error.url.endsWith('/client/src/constants/kitchenFallbackSnacks.js'));
    `], { cwd: old, timeout: 10000 });

    const release = await extract('fixed', selected);
    await run(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { snackPresetUpdate } from './server/services/kitchenSnackPresets.js';
      import * as exclusions from './server/services/kitchenExclusions.js';
      import { evaluateComponentSelection } from './client/src/constants/componentSelectionRules/index.js';
      import { allergenMatchesAny } from './client/src/constants/exclusionMatching/index.js';
      assert.equal(typeof evaluateComponentSelection, 'function');
      assert.equal(typeof allergenMatchesAny, 'function');
      assert.ok(Object.keys(exclusions).length > 0);
      const update = snackPresetUpdate({presets:[{snackName:'Fixture snack',C:1,P:2,F:3}]});
      assert.equal(update.$set['presetsByName.fixture snack'].P, 2);
    `], { cwd: release, timeout: 10000 });
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(release, 'client/package.json'), 'utf8')),
      JSON.parse((await run('git', ['show', 'HEAD:client/package.json'], { cwd: repository })).stdout));
    for (const omitted of ['server/.env', 'server/.env.local', 'server/node_modules', 'server/uploads', 'client/node_modules', 'client/build']) {
      await assert.rejects(fs.stat(path.join(release, omitted)), { code: 'ENOENT' });
    }
  } finally {
    // Only the unique temporary extraction directory is removed.
    assert.equal(path.dirname(await fs.realpath(temporary)), await fs.realpath(os.tmpdir()));
    await fs.rm(temporary, { recursive: true, force: true });
  }
});
