import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Member } from './types';
import {
  canonicalHomeSafeIntent, homeSafeBody, homeSafeCandidates, homeSafeFreshnessProblem,
  homeSafeIntentProblem, homeSafeOwnerProblem, normaliseHomeSafeIntent, type HomeSafeIntent,
} from './homeSafe';

const requestId = 'a0000000-0000-4000-8000-000000000001';
const declaredAt = '2026-12-02T13:00:00.000Z';
const member = (id: string, patch: Partial<Member> = {}): Member => ({
  id, fullName: id, roadName: null, chapterId: 'west', status: 'full', approval: 'approved',
  joinedOn: null, patchedOn: null, fngStartedOn: null, bio: null, sharePhone: false,
  appliedOn: null, onHiatus: false, ...patch,
});
const me = member('owner');
const intent = (recipientIds: string[]): HomeSafeIntent => ({ requestId, declaredAt, recipientIds });

test('one to five distinct recipient IDs are required', () => {
  const countWords = 'Choose 1 to 5 members.';
  assert.equal(homeSafeIntentProblem(intent([])), countWords);
  assert.equal(homeSafeIntentProblem(intent(['a'])), null);
  assert.equal(homeSafeIntentProblem(intent(['a', 'b', 'c', 'd', 'e'])), null);
  assert.equal(homeSafeIntentProblem(intent(['a', 'b', 'c', 'd', 'e', 'f'])), countWords);
  assert.equal(homeSafeIntentProblem(intent(['a', 'a'])), 'Choose each member only once.');
  assert.equal(homeSafeIntentProblem(intent([null as unknown as string])), countWords);
  assert.equal(homeSafeIntentProblem(intent([''])), countWords);
  assert.equal(homeSafeIntentProblem(intent(Array<string>(1))), countWords);
});

test('a room-only check-in and a mixed audience retain their exact destinations on retry', () => {
  const mixed: HomeSafeIntent = { ...intent(['b', 'a']), roomKinds: ['family', 'club'] };
  assert.equal(homeSafeIntentProblem({ ...intent([]), roomKinds: ['family'] }), null);
  assert.deepEqual(normaliseHomeSafeIntent(mixed).roomKinds, ['club', 'family']);
  assert.equal(canonicalHomeSafeIntent(mixed), JSON.stringify([2, ['a', 'b'], ['club', 'family'], declaredAt]));
  assert.notEqual(canonicalHomeSafeIntent(mixed), canonicalHomeSafeIntent(intent(['a', 'b'])));
  assert.ok(homeSafeIntentProblem({ ...mixed, roomKinds: ['family', 'family'] }));
  assert.ok(homeSafeIntentProblem({ ...mixed, roomKinds: ['board' as 'club'] }));
  assert.ok(homeSafeIntentProblem({ ...mixed, recipientIds: ['a', 'b', 'c', 'd', 'e', 'f'] }));
});

test('a malformed request or invalid instant cannot enter canonical intent', () => {
  assert.ok(homeSafeIntentProblem({ ...intent(['a']), requestId: '' }));
  assert.ok(homeSafeIntentProblem({ ...intent(['a']), declaredAt: 'bad date' }));
  assert.ok(homeSafeIntentProblem({ ...intent(['a']), declaredAt: '2026-12-02T13:00:00' }));
  assert.throws(() => canonicalHomeSafeIntent({ ...intent(['a']), declaredAt: 'bad date' }));
  assert.throws(() => homeSafeBody('bad date'));
});

test('canonical intent clones and sorts recipient IDs and normalises the UTC millisecond instant', () => {
  const upper = 'A0000000-0000-4000-8000-000000000020';
  const lower = 'a0000000-0000-4000-8000-000000000020';
  const first = 'a0000000-0000-4000-8000-000000000010';
  const recipients = [upper, first];
  const input = { requestId: requestId.toUpperCase(), recipientIds: recipients, declaredAt: '2026-12-03T00:00:00.000123+11:00' };
  const normalized = normaliseHomeSafeIntent(input);
  assert.deepEqual(input.recipientIds, [upper, first]);
  recipients[1] = 'changed';
  assert.deepEqual(normalized, { requestId, recipientIds: [first, lower], declaredAt });
  assert.equal(canonicalHomeSafeIntent(normalized), '[1,["a0000000-0000-4000-8000-000000000010","a0000000-0000-4000-8000-000000000020"],"2026-12-02T13:00:00.000Z"]');
  assert.equal(homeSafeIntentProblem(intent([upper, lower])), 'Choose each member only once.');
});

test('only current DM-eligible people enter the chooser, with no self or blocked people', () => {
  const visible = [
    me, member('good'), member('fng', { status: 'fng' }), member('family', { status: 'family' }),
    member('introduced', { status: 'introduced' }), member('pending', { approval: 'pending' }),
    member('suspended', { approval: 'suspended' }), member('blocked'), member('blocked-me'),
  ];
  const blocks = [{ blockerId: me.id, blockedId: 'blocked' }, { blockerId: 'blocked-me', blockedId: me.id }];
  assert.deepEqual(homeSafeCandidates(me, visible, blocks).map(({ id }) => id), ['good', 'fng']);
  for (const sender of [null, member('family', { status: 'family' }), member('intro', { status: 'introduced' }),
    member('pending', { approval: 'pending' }), member('suspended', { approval: 'suspended' })]) {
    assert.deepEqual(homeSafeCandidates(sender, visible, blocks), []);
  }
});

test('owner authority keeps the existing private-chat refusal words', () => {
  assert.equal(homeSafeOwnerProblem(null), 'Sign in first.');
  assert.equal(homeSafeOwnerProblem(member('family', { status: 'family' })), 'Only approved members can do that.');
  assert.equal(homeSafeOwnerProblem(member('intro', { status: 'introduced' })), 'Private chats open up once you’re an FNG.');
  assert.equal(homeSafeOwnerProblem(member('pending', { approval: 'pending' })), 'Only approved members can do that.');
  assert.equal(homeSafeOwnerProblem(member('suspended', { approval: 'suspended' })), 'Only approved members can do that.');
  assert.equal(homeSafeOwnerProblem(me), null);
});

test('fixed body displays Melbourne midnight in daylight-saving and standard time', () => {
  assert.equal(homeSafeBody(declaredAt), "I'm home safe.\nChecked in at 00:00 on 03/12/2026 (Melbourne time).");
  assert.equal(homeSafeBody('2026-06-30T14:00:00.000Z'), "I'm home safe.\nChecked in at 00:00 on 01/07/2026 (Melbourne time).");
  assert.equal(homeSafeBody('2026-06-30T21:05:00.000Z'), "I'm home safe.\nChecked in at 07:05 on 01/07/2026 (Melbourne time).");
});

test('first-send freshness accepts both exact limits and refuses one millisecond beyond', () => {
  assert.equal(homeSafeFreshnessProblem(declaredAt, '2026-12-02T12:58:00.000Z'), null);
  assert.equal(homeSafeFreshnessProblem(declaredAt, '2026-12-02T13:30:00.000Z'), null);
  assert.equal(homeSafeFreshnessProblem(declaredAt, '2026-12-02T12:57:59.999Z'), 'The check-in time is ahead of the server. Check your phone’s clock.');
  assert.equal(homeSafeFreshnessProblem(declaredAt, '2026-12-02T13:30:00.001Z'), 'This check-in is too old to send. Check your chats before starting again.');
});
