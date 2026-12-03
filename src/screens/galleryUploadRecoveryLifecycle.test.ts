import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';

for (const scenario of ['blocked-read', 'restored-share', 'restored-ride', 'uncached-restored-ride', 'uncertain-check', 'confirmed-navigation', 'cleanup-success', 'account-check', 'preparing', 'photos-row']) {
  test(`actual gallery recovery UI: ${scenario}`, () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', path.join(process.cwd(), 'src/screens/galleryUploadRecoveryLifecycle.testkit.cjs'), scenario],
      { encoding: 'utf8', timeout: 20000 });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /Gallery upload recovery lifecycle passed/);
  });
}
