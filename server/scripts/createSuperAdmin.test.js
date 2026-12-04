import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const scripts = [
  ['../createAdmin.js', 'MATTER_ADMIN_PASSWORD'],
  ['./createSuperAdmin.js', 'MATTER_SUPER_ADMIN_PASSWORD'],
];

for (const [path, variable] of scripts) {
  test(`${path} requires private input before connecting to the database`, () => {
    const script = fileURLToPath(new URL(path, import.meta.url));
    for (const value of [undefined, '   ']) {
      const env = { MONGODB_URI: 'invalid-fixture-uri' };
      if (value !== undefined) env[variable] = value;
      const result = spawnSync(process.execPath, [script], {
        cwd: fileURLToPath(new URL('.', import.meta.url)),
        env,
        encoding: 'utf8',
        timeout: 8000,
      });

      assert.ifError(result.error);
      assert.equal(result.status, 1);
      assert.equal(result.stderr.trim(), `${variable} must be supplied before provisioning.`);
    }
  });
}
