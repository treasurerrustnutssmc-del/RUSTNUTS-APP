import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
test('actual Reports screen shows a content load error, retries and opens gallery by report ID', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', path.join(process.cwd(), 'src/screens/galleryReportsLifecycle.testkit.cjs')], { encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
