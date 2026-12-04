import test from 'node:test';
import assert from 'node:assert/strict';
import { validateContainerRuntime, verifyDependencyImports, verifySyntheticImages } from './verifyDependencyContainer.mjs';

const runtime = () => ({ node: 'v22.23.5', platform: 'linux', arch: 'x64', alpine: '3.24.2',
  muslLoader: true, glibc: null, uid: 1000, networkInterfaces: ['lo'], providerEnvironmentPresent: [] });

test('the container guard accepts only the reviewed Node Alpine native runtime', () => {
  assert.doesNotThrow(() => validateContainerRuntime(runtime()));
  for (const changed of [{ node: 'v18.20.8' }, { node: 'v24.22.3' }, { platform: 'darwin' },
    { arch: 'arm64' }, { alpine: '3.23.0' }, { muslLoader: false }, { glibc: '2.39' }]) {
    assert.throws(() => validateContainerRuntime({ ...runtime(), ...changed }));
  }
});

test('the container guard rejects root, external networking and provider configuration', () => {
  for (const changed of [{ uid: 0 }, { networkInterfaces: ['eth0', 'lo'] },
    { providerEnvironmentPresent: ['MONGODB_URI'] }, { providerEnvironmentPresent: ['SPACES_SECRET'] }]) {
    assert.throws(() => validateContainerRuntime({ ...runtime(), ...changed }));
  }
});

test('the real installed production SDK exports and versions match the image lock', async () => {
  const versions = await verifyDependencyImports();
  assert.equal(versions.sharp, '0.35.6');
  assert.equal(versions.xlsx, '0.20.3');
  assert.ok(versions['@modelcontextprotocol/sdk']);
});

test('actual JPEG PNG and WebP bytes decode and resize through the unchanged helper', async () => {
  const result = await verifySyntheticImages();
  assert.deepEqual(result.formats.map(item => item.input), ['jpeg', 'png', 'webp']);
  assert.equal(result.invalidInputRejected, true);
  assert.equal(result.originalHelperUsed, true);
  assert.ok(result.formats.every(item => item.decoded && item.output === 'jpeg' && item.width === 1280 && item.height === 640));
});
