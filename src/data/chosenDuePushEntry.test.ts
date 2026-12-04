import assert from 'node:assert/strict';
import test from 'node:test';
import { runEdge } from './chosenDuePushEntry.testkit.cjs';

const key = '3e3b76e2-b075-4b07-bba0-812fc73749fd';
const expiry = Math.floor(Date.now() / 1000) + 900;
const claim = { openKey: key, expiresAt: expiry, tokens: ['ExpoPushToken[one]', 'ExponentPushToken[two]'], sound: 'indian' };
const envelope = { claims: [claim] };
const worker = 'take_chosen_due_reminders';
const ordinary = [
  { id: 3, data: { kind: 'ride', rideId: 'r' }, sound: 'plain' },
  { id: 4, data: { kind: 'live-alert', rideId: 'r' }, sound: 'indian' },
  { id: 5, data: { kind: 'vote', voteId: 'v' }, sound: 'redline' },
  { id: 6, data: { kind: 'chat', chatId: 'c' }, sound: 'plain' },
].map(row => ({ ...row, title: 'Legacy title', body: 'Legacy body', tokens: ['ExponentPushToken[old]'] }));
const quiet = { enabled: true, sent: 0, failed: 0 };
const ordinaryResult = { enabled: true, sent: 4, failed: 0 };
const outcomes = [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }];

test('regular ride, urgent, vote and chat keep their wire payloads and finish before mixed reminder tickets', () => {
  const result = runEdge({ envelope, messages: ordinary, tickets: outcomes });
  assert.equal(result.status, 200);
  assert.deepEqual(result.result, ordinaryResult);
  assert.deepEqual(result.calls.map(call => call.name), ['push_take', 'ordinary-post', 'push_done', worker, 'chosen-post']);
  assert.deepEqual(result.calls.filter(call => call.redirect).map(call => call.redirect), ['follow', 'follow', 'error']);
  const base = { to: 'ExponentPushToken[old]', title: 'Legacy title', body: 'Legacy body', priority: 'high' };
  assert.deepEqual(result.calls[1].body, [
    { ...base, data: { kind: 'ride', rideId: 'r' }, channelId: 'club', sound: 'default' },
    { ...base, data: { kind: 'live-alert', rideId: 'r' }, channelId: 'ride-alerts', sound: 'default', interruptionLevel: 'time-sensitive' },
    { ...base, data: { kind: 'vote', voteId: 'v' }, channelId: 'club-redline1', sound: 'sport_bike_redline_1.wav' },
    { ...base, data: { kind: 'chat', chatId: 'c' }, channelId: 'chat', sound: 'default', tag: 'chat-c', collapseId: 'chat-c' },
  ]);
  assert.deepEqual(result.calls[2].body, { p_sent: [3,4,5,6], p_failed: [], p_dead_tokens: [] });
  assert.deepEqual(result.calls[4].body, claim.tokens.map(to => ({
    to, title: 'Personal reminder', body: 'Open Rustnuts to check what’s due.', priority: 'normal',
    data: { kind: 'chosen-due', openKey: key }, channelId: 'club-indian1', sound: 'indian_rider_1.wav', expiration: expiry,
  })));
  assert.equal(result.logs, 'Chosen reminder dispatch failed.');
});

for (const options of [{ secret: '' }, { header: '' }, { header: 'wrong' }]) {
  test('cron refusal precedes both lanes with ' + JSON.stringify(options), () => {
    const result = runEdge({ ...options, envelope });
    assert.equal(result.status, 401);
    assert.deepEqual(result.result, { error: 'Not allowed.' });
    assert.deepEqual(result.calls, []);
  });
}
for (const enabled of [false, null, 'true']) {
  test('only a confirmed true master enables dispatch, received ' + JSON.stringify(enabled), () => {
    const result = runEdge({ enabled, envelope });
    assert.equal(result.status, 200);
    assert.deepEqual(result.result, { enabled, sent: 0, failed: 0 });
    assert.deepEqual(result.calls.map(call => call.name), ['push_take']);
  });
}
for (const failAt of ['push_take', 'push_done']) {
  test('regular ' + failAt + ' failure preserves its error without a reminder claim', () => {
    const result = runEdge({ failAt, envelope, messages: ordinary });
    assert.equal(result.status, 500);
    assert.deepEqual(result.result, { error: failAt === 'push_take' ? 'ordinary take failed' : 'ordinary done failed' });
    assert.deepEqual(result.calls.map(call => call.name), failAt === 'push_take' ? ['push_take'] : ['push_take', 'ordinary-post', 'push_done']);
  });
}

test('the enabled empty legacy and gated empty reminder lanes issue one claim and no post', () => {
  const result = runEdge({ envelope: { claims: [] } });
  assert.equal(result.status, 200);
  assert.deepEqual(result.result, quiet);
  assert.deepEqual(result.calls.map(call => call.name), ['push_take', worker]);
  assert.equal(result.logs, '');
});
for (const failAt of ['missing', 'claim-ambiguous', 'claim-redirect-307', 'claim-redirect-308', 'bad-envelope', 'post-ambiguous', 'post-malformed', 'post-503']) {
  test('optional ' + failAt + ' preserves the acknowledged result and never retries', () => {
    const result = runEdge({ envelope: failAt === 'bad-envelope' ? { claims: [{ ...claim, source: 'private' }] } : envelope,
      failAt, messages: ordinary });
    assert.equal(result.status, 200);
    assert.deepEqual(result.result, ordinaryResult);
    assert.deepEqual(result.calls.map(call => call.name), ['push_take', 'ordinary-post', 'push_done', worker,
      ...(failAt.startsWith('post-') ? ['chosen-post'] : [])]);
    assert.equal(result.logs, 'Chosen reminder dispatch failed.');
  });
}
for (const [name, expiresAt] of [
  ['milliseconds', Date.now() + 60_000],
  ['distant seconds', Math.floor(Date.now() / 1000) + 24 * 60 * 60],
] as const) {
  test('valid claim followed by ' + name + ' rejects every chosen message at the real entry', () => {
    const other = { ...claim, expiresAt, openKey: 'cdb55190-6caf-47a2-89be-681e42c76160', tokens: ['ExpoPushToken[other]'] };
    const result = runEdge({ envelope: { claims: [claim, other] }, messages: ordinary });
    assert.equal(result.status, 200);
    assert.deepEqual(result.result, ordinaryResult);
    assert.deepEqual(result.calls.map(call => call.name), ['push_take', 'ordinary-post', 'push_done', worker]);
    assert.equal(result.logs, 'Chosen reminder dispatch failed.');
  });
}
for (const failAt of ['claim-timeout', 'post-timeout', 'claim-body-timeout', 'post-body-timeout']) {
  test('five-second shared claim and post deadline bounds ' + failAt, () => {
    const reachedPost = failAt.startsWith('post-');
    const result = runEdge({ envelope, failAt, delayClaimMs: reachedPost ? 2500 : 0 });
    assert.equal(result.status, 200);
    assert.deepEqual(result.result, quiet);
    assert.deepEqual(result.calls.map(call => call.name), ['push_take', worker, ...(reachedPost ? ['chosen-post'] : [])]);
    assert.equal(result.claimAborted, true);
    assert.equal(result.postAborted, reachedPost);
    assert.equal(result.sameAbort, reachedPost);
    assert.ok(result.elapsedMs >= 4750 && result.elapsedMs < 9000, 'elapsed ' + result.elapsedMs);
    assert.equal(result.logs, 'Chosen reminder dispatch failed.');
  });
}

