import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_DATA } from '../demoStory.testkit';
import { demoSocialData } from './demoSocialData';
import { saveHelpPost, setHelpPostStatus, loadHelpPost, loadHelpPosts, reportContent, resolveContentReport, type SocialCtx } from './demoSocialActions';
import type { HelpPostInput } from '../../domain/social/helpPosts';

const now = '2026-12-02T01:00:00.000Z';
function ctx(): SocialCtx {
  const base = DEMO_DATA.members.find(m => m.id === 'm-rusty')!;
  const owner = { ...base, id: 'owner', status: 'full' as const, postingRulesAcceptedOn: '2026-11-01' };
  const reader = { ...owner, id: 'reader' };
  const board = { ...owner, id: 'board' };
  return { me: owner, now, today: '2026-12-02', blocks: [], social: { ...demoSocialData('2026-12-02'), helpPosts: [], contentReports: [] },
    club: { ...DEMO_DATA, members: [owner,reader,board], positions: [{ id: 'board-seat', memberId: 'board', chapterId: owner.chapterId, role: 'president', startedOn: '2026-01-01', endedOn: null }] } };
}
const input: HelpPostInput = { id: null, kind: 'request', category: 'lift', skill: null, title: 'Lift to collect the bike', details: 'Arrange privately.', area: 'Sunshine', audienceChapterId: null, expiresOn: '2026-12-09' };
test('demo persists content and lifecycle with current owner, original creation and outcome history', () => {
  let c = ctx();
  const saved = saveHelpPost(c,input); c = { ...c,social:saved.social };
  assert.equal(loadHelpPosts(c,{ scope:'open' }).total,1);
  c = { ...c,social:setHelpPostStatus(c,saved.id,'answered') };
  assert.equal(loadHelpPosts(c,{ scope:'open' }).total,0);
  assert.equal(loadHelpPosts(c,{ scope:'mine' }).total,1);
  c = { ...c,social:setHelpPostStatus(c,saved.id,'closed'),now:'2026-12-03T01:00:00Z' };
  c = { ...c,social:setHelpPostStatus(c,saved.id,'reopen','2026-12-10',null) };
  const reopened = loadHelpPost(c,saved.id)!;
  assert.equal(reopened.createdAt,now); assert.equal(reopened.answeredAt,now); assert.equal(reopened.closedAt,now);
  assert.equal(reopened.openedAt,c.now);
  const other = { ...c, me:c.club.members[1] };
  assert.throws(() => setHelpPostStatus(other,saved.id,'closed'),/Only the member/);
});
test('persona switching checks both block directions on pages, direct opens and reporting', () => {
  let c = ctx(); const saved = saveHelpPost(c,input); c = { ...c,social:saved.social };
  const reader = c.club.members[1];
  for (const blocks of [[{ blockerId:'owner',blockedId:'reader' }],[{ blockerId:'reader',blockedId:'owner' }]]) {
    const switched = { ...c,me:reader,blocks };
    assert.equal(loadHelpPosts(switched,{ scope:'open' }).total,0);
    assert.equal(loadHelpPost(switched,saved.id),null);
    assert.throws(() => reportContent(switched,'help_post',saved.id,''),/no longer available/);
  }
  assert.equal(loadHelpPosts({ ...c,me:reader },{ scope:'open' }).total,1);
});
test('reporting hides immediately and existing board resolution removes without deleting owner history', () => {
  let c = ctx(); const saved = saveHelpPost(c,input); c = { ...c,social:saved.social,me:c.club.members[1] };
  const reported = reportContent(c,'help_post',saved.id,'Not on'); c = { ...c,social:reported.social };
  assert.equal(loadHelpPost(c,saved.id),null); assert.equal(loadHelpPosts(c,{ scope:'open' }).total,0);
  const resolved = resolveContentReport({ ...c,me:c.club.members[2] },reported.id,true);
  c = { ...c,social:resolved.social };
  assert.equal(loadHelpPost(c,saved.id),null);
  const owner = { ...c,me:c.club.members[0] };
  assert.equal(loadHelpPosts(owner,{ scope:'mine' }).total,1);
  assert.throws(() => setHelpPostStatus(owner,saved.id,'reopen','2026-12-09'),/taken down/);
  assert.equal(c.social.contentReports[0].outcome,'removed');
});
