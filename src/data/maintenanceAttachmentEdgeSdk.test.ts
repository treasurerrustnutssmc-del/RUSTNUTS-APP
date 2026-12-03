import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('the real Edge entrypoint uses the installed SDK with bounded private bytes and honest authentication failures', () => {
  // Isolate synthetic Deno/fetch globals from the rest of the application test process.
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-reporter=tap', fileURLToPath(new URL('./maintenanceAttachmentEdgeSdk.testkit.cjs', import.meta.url))], {
    encoding: 'utf8', env, timeout: 45_000, maxBuffer: 2 * 1024 * 1024,
  });
  assert.equal(result.status, 0, `${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /# tests [1-9]\d*/);
});
