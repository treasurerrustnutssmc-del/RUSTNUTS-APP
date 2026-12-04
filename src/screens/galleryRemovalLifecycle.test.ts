import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';

test('actual gallery viewer waits for current source and unmounts media on hide, blur, background and account changes', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', path.join(process.cwd(), 'src/screens/galleryRemovalLifecycle.testkit.cjs')], { encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Gallery viewer lifecycle cases passed/);
});
