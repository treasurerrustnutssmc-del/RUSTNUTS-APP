import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';

test('actual website waiting and gallery cards discard removed media, private text and late reads across source/session/focus changes', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', path.join(process.cwd(), 'src/screens/sitePhotosGalleryLifecycle.testkit.cjs')],
    { encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Website gallery lifecycle cases passed/);
});
