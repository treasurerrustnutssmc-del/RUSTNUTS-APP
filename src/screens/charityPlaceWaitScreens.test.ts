import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

for (const scenario of ['member', 'member-helper', 'member-reconcile', 'member-booking-proof', 'member-confirmed-absence', 'guest', 'guest-refresh', 'stale-occurrence', 'helper',
  'recovery', 'terminal', 'manager', 'manager-current-capacity', 'ordinary', 'ordinary-remount', 'ordinary-accepted-lost', 'ordinary-account',
  'guest-declaration-refresh', 'guest-booking-expiry', 'confirmation-idle', 'member-fits', 'member-helper-fits', 'member-fits-blur', 'member-fits-save', 'member-helper-fits-save', 'ordinary-corrected', 'ordinary-refused-remount', 'helper-poll', 'buddy']) {
  test(`mounted charity waiting list ${scenario}`, () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/screens/charityPlaceWaitScreens.testkit.cjs', scenario],
      { cwd: process.cwd(), encoding: 'utf8', timeout: 15000 });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
}
