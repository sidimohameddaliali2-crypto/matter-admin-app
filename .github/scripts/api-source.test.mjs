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

test('the deployment archive resolves shared rules and runtime assets without the live checkout or client dependencies', async () => {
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

    const dependencies = await fs.realpath(path.join(repository, 'server/node_modules'));
    const linkDependencies = directory => fs.symlink(dependencies, path.join(directory, 'server/node_modules'), 'junction');
    const beforeAssets = await extract('before-assets', ['server', '.github/scripts', 'client/package.json', 'client/src/constants']);
    await linkDependencies(beforeAssets);
    await run(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      await assert.rejects(import('./server/observability/routeCatalog.js'), error =>
        error.code === 'ENOENT' && error.path.replaceAll('\\\\','/').endsWith('/docs/traceability/routes.json'));
    `], { cwd: beforeAssets, timeout: 10000 });

    const release = await extract('fixed', selected);
    for (const omitted of ['server/.env', 'server/.env.local', 'server/node_modules', 'server/uploads', 'client/node_modules', 'client/build']) {
      await assert.rejects(fs.stat(path.join(release, omitted)), { code: 'ENOENT' });
    }
    // All dependencies come from the runner's exact server lockfile, as with a
    // real release npm ci. No source files link back to the live checkout.
    await linkDependencies(release);
    await run(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { snackPresetUpdate } from './server/services/kitchenSnackPresets.js';
      import * as exclusions from './server/services/kitchenExclusions.js';
      import { evaluateComponentSelection } from './client/src/constants/componentSelectionRules/index.js';
      import { allergenMatchesAny } from './client/src/constants/exclusionMatching/index.js';
      import { resolveTraceRoute } from './server/observability/routeCatalog.js';
      import { createGallaboxSubscriptionLookupRouter } from './server/routes/gallaboxSubscriptionLookup.js';
      assert.equal(typeof createGallaboxSubscriptionLookupRouter, 'function');
      assert.equal(resolveTraceRoute('POST', '/api/integrations/gallabox/subscription-lookup').path,
        '/api/integrations/gallabox/subscription-lookup');
      assert.equal(typeof evaluateComponentSelection, 'function');
      assert.equal(typeof allergenMatchesAny, 'function');
      assert.ok(Object.keys(exclusions).length > 0);
      const update = snackPresetUpdate({presets:[{snackName:'Fixture snack',C:1,P:2,F:3}]});
      assert.equal(update.$set['presetsByName.fixture snack'].P, 2);
      assert.equal(resolveTraceRoute('GET', '/api/matter/import-deliveries/jobs/fixture?private=value').path,
        '/api/matter/import-deliveries/jobs/:id');
    `], { cwd: release, timeout: 10000 });
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(release, 'client/package.json'), 'utf8')),
      JSON.parse((await run('git', ['show', 'HEAD:client/package.json'], { cwd: repository })).stdout));
    // Check literal module-relative assets in runtime source, not just imports.
    // Private per-host state within server remains a separately shared input.
    const sources = (await run('git', ['ls-files', '-z', '--', 'server/observability', 'server/routes', 'server/services', 'server/config', 'server/middleware'], { cwd: repository })).stdout.split('\0')
      .filter(file => /\.(?:js|mjs)$/.test(file) && !/\.test\./.test(file));
    const assets = new Set();
    for (const file of sources) {
      const source = await fs.readFile(path.join(release, file), 'utf8');
      for (const match of source.matchAll(/new\s+URL\(\s*(['"])(\.{1,2}\/[^'"]+)\1\s*,\s*import\.meta\.url\s*\)/g)) {
        const target = path.resolve(path.dirname(path.join(release, file)), match[2]);
        const relative = path.relative(release, target).replaceAll(path.sep, '/');
        if (relative.startsWith('server/')) continue;
        assert.ok(!relative.startsWith('../'), `${file} declares an asset outside the release`);
        assert.ok((await fs.stat(target).catch(() => null))?.isFile(), `${file} requires missing runtime asset ${relative}`);
        assets.add(relative);
      }
    }
    assert.ok(assets.has('docs/traceability/routes.json'));
    assert.ok(assets.has('supabase/migrations/20261109120000_gallabox_request_issue_keys.sql'));
  } finally {
    // Only the unique temporary extraction directory is removed.
    assert.equal(path.dirname(await fs.realpath(temporary)), await fs.realpath(os.tmpdir()));
    await fs.rm(temporary, { recursive: true, force: true });
  }
});
