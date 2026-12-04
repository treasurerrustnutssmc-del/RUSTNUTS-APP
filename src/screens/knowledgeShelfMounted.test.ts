import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

for (const scenario of [
  'introduced-agreed', 'introduced-consent', 'version-earlier', 'version-newest', 'version-stale-day', 'sibling-success', 'sibling-failure', 'sibling-report', 'historical-reference',
  'day-search', 'day-search-retired', 'day-search-session',
  'navigation', 'documents', 'shelf', 'entries', 'restart', 'reports', 'queue', 'demo',
  'handoff-web', 'handoff-ios', 'handoff-android', 'android-lookup-blur', 'android-return',
  'owner-worker', 'queue-survivor', 'cancel-removal', 'cancel-delayed', 'cancel-session',
  'cancel-sent-applied', 'cancel-sent-lost', 'cancel-sent-day', 'cancel-sent-route', 'cancel-sent-session',
  'day-cross-report', 'day-pending-report', 'day-officer-inspect', 'day-officer-dismiss', 'day-reader-recheck', 'day-reader-command',
  'retired-create', 'retired-correction', 'unconfirmed-share',
  'day-current-entry', 'day-current-form', 'day-reference', 'day-withdraw', 'day-correct',
  'consent-road-rules', 'restricted-publisher', 'agreed-publisher', 'retired-road-sign', 'agreed-road-sign', 'agreed-guide',
  'partial-chat-dismiss', 'partial-chat-remove',
  'reader-save', 'reader-publish', 'reader-approval', 'reader-signoffs', 'reader-awaiting', 'reader-null-body', 'saved-current',
]) {
  test(`Knowledge shelf mounted ${scenario}`, () => {
    const run = spawnSync(process.execPath, ['--import', 'tsx', 'src/screens/knowledgeShelfMounted.testkit.cjs', scenario],
      { encoding: 'utf8', timeout: 90_000 });
    assert.equal(run.status, 0, run.stderr || run.stdout || String(run.error));
  });
}
