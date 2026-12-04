import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHelpRequestGuard, appendHelpPosts, helpPostWords } from './helpPostsModel';
import type { HelpPost } from '../domain/social/helpPosts';
const p = { id:'1',kind:'offer',category:'tools',title:'Torque wrench',expiresOn:'2026-12-09',status:'open',takenDownAt:null } as HelpPost;
test('list words expose kind, category, status and local expiry without colour dependence', () => {
  assert.deepEqual(helpPostWords(p,'2026-12-02T01:00:00Z'), { kind:'Can help', category:'Tools', status:'Open', expiry:'Open until 09/12/2026 (Melbourne)', answeredAction:'Mark taken up' });
  assert.equal(helpPostWords({ ...p,kind:'request',status:'answered' },'2026-12-02T01:00:00Z').status,'Answered');
  assert.equal(helpPostWords({ ...p,status:'answered' },'2026-12-02T01:00:00Z').status,'Taken up');
  assert.equal(helpPostWords(p,'2026-12-10T01:00:00Z').status,'Expired');
});
test('a changed viewer/filter or newer request invalidates every older completion', () => {
  const guard = createHelpRequestGuard();
  const a = guard.begin('member-a|open');
  const b = guard.begin('member-a|mine');
  assert.equal(guard.current(a,'member-a|open'),false);
  assert.equal(guard.current(b,'member-a|mine'),true);
  assert.equal(guard.current(b,'member-b|mine'),false);
  guard.cancel(); assert.equal(guard.current(b,'member-a|mine'),false);
});
test('page append keeps one record per ID and accepts its latest content', () => {
  assert.deepEqual(appendHelpPosts([p],[{ ...p,title:'Updated' },{ ...p,id:'2' }]).map(x => [x.id,x.title]),[['1','Updated'],['2','Torque wrench']]);
});
test('a stale mutation callback cannot invalidate the detail read started by its new revision', async () => {
  const guard = createHelpRequestGuard();
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const latest = guard.begin('owner|revision-1', 'owner|revision-1');
  const stale = guard.begin('owner|revision-0', 'owner|revision-1');
  assert.equal(stale, null, 'old refresh must stop before setting Loading or cancelling the new request');
  finish(); await pending;
  assert.equal(guard.current(latest!, 'owner|revision-1'), true, 'new response can finish the loading state');
});
