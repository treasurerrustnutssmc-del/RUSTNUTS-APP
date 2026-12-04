import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
test('gallery request/history components retain immutable retries and distinguish failed, empty and paged history', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', path.join(process.cwd(), 'src/screens/galleryRemovalScreens.testkit.cjs')], { encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
