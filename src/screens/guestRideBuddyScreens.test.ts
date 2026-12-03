import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

for (const scenario of ['guest-flow', 'guest-lifecycle', 'guest-refresh', 'guest-retry-scope', 'source-cycle', 'member-flow', 'member-lifecycle', 'member-delayed-cutoff', 'optional-member-review', 'member-slot-and-photo-choice', 'editor-refresh', 'editor-boundaries', 'member-offer-retry']) {
  test(`mounted Ride Buddy ${scenario}`, () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/screens/guestRideBuddyScreens.testkit.cjs', scenario],
      { cwd: process.cwd(), encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
}
