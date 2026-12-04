import assert from 'node:assert/strict';
import test from 'node:test';
import { sendChosenDue, toChosenDueMessages } from '../../supabase/functions/_shared/chosenDuePush';

const now = 2_000_000_000; // Unix seconds, while Date.now and the injected clock use milliseconds.
const key = (n: number) => '00000000-abcd-4321-abcd-' + String(n).padStart(12, '0');
const token = (n: number) => 'ExpoPushToken[' + n + ']';
const claim = (n: number) => ({ openKey: key(n), sound: 'plain', tokens: [token(n)], expiresAt: now + 2 });
const first = claim(1);
const token256 = 'ExpoPushToken[' + 'a'.repeat(241) + ']';

function dispatch(envelope: unknown) {
  const batches: { to: string; expiration: number }[][] = [];
  let claims = 0;
  const signal = new AbortController().signal;
  const pending = sendChosenDue({
    now: () => now * 1000,
    take: async received => { assert.equal(received, signal); claims++; return envelope; },
    post: async (messages, received) => { assert.equal(received, signal); batches.push(messages); },
  }, signal);
  return { batches, pending, claims: () => claims };
}

test('a full ten-account round makes one claim and one 50-destination post', async () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    ...claim(i), tokens: Array.from({ length: 5 }, (_, j) => token(i * 5 + j)),
  }));
  const { pending, batches, claims } = dispatch({ claims: rows });
  await pending;
  assert.equal(claims(), 1);
  assert.deepEqual(batches.map(batch => batch.map(m => m.to)), [Array.from({ length: 50 }, (_, i) => token(i))]);
});

test('the approved SQL token forms and 256-byte boundary keep the exact destination bytes', async () => {
  const tokens = [token256, 'ExponentPushToken[Ab_9-]', 'ZXY12345-Zx92-hJ88-T3H3-Ywvvu7985776'];
  const { pending, batches } = dispatch({ claims: [{ ...first, tokens }] });
  await pending;
  assert.deepEqual(batches[0].map(m => m.to), tokens);
});

test('each approved sound uses its ordinary club channel and file', async () => {
  const choices = [
    ['plain', 'club', 'default'], ['harley', 'club-rev2', 'v_twin_rev_2.wav'],
    ['sportbike', 'club-sport1', 'sport_bike_rev_1.wav'], ['redline', 'club-redline1', 'sport_bike_redline_1.wav'],
    ['flyby', 'club-flyby1', 'sport_bike_flyby_1.wav'], ['indian', 'club-indian1', 'indian_rider_1.wav'],
  ];
  const channels: string[][] = [];
  await sendChosenDue({
    now: () => now * 1000,
    take: async () => ({ claims: choices.map(([sound], i) => ({ ...claim(i), sound })) }),
    post: async messages => { channels.push(...messages.map(m => [m.channelId, m.sound])); },
  }, new AbortController().signal);
  assert.deepEqual(channels, choices.map(([, channel, file]) => [channel, file]));
});

const malformed: [string, unknown][] = [
  ['null', null], ['claims missing', {}], ['array instead of envelope', []], ['null claims', { claims: null }],
  ['extra envelope field', { claims: [], extra: 'x' }], ['invalid row', { claims: [first, null] }],
  ['eleven accounts', { claims: Array.from({ length: 11 }, (_, i) => claim(i)) }],
  ...(['sound', 'openKey', 'expiresAt', 'tokens'] as const).map((field): [string, unknown] => {
    const row: Partial<typeof first> = { ...first }; delete row[field]; return ['missing ' + field, { claims: [row] }];
  }),
  ...Object.entries({
    'extra row field': { memberId: 'x' }, 'empty destinations': { tokens: [] }, 'null destinations': { tokens: null },
    'six destinations': { tokens: Array.from({ length: 6 }, (_, i) => token(i)) }, 'duplicate within account': { tokens: [token(1), token(1)] },
    'unrecognised sound': { sound: 'future' }, 'inherited sound name': { sound: '__proto__' }, 'null sound': { sound: null },
    'bad key': { openKey: 'not-a-key' }, 'key with newline': { openKey: key(1) + '\n' }, 'null key': { openKey: null },
    'string expiry': { expiresAt: '2000000000' }, 'infinite expiry': { expiresAt: Infinity }, 'NaN expiry': { expiresAt: NaN },
    'fractional expiry': { expiresAt: now + 0.1 }, 'unsafe expiry': { expiresAt: Number.MAX_SAFE_INTEGER + 1 }, 'zero expiry': { expiresAt: 0 },
    'millisecond expiry': { expiresAt: now * 1000 + 60_000 }, 'beyond the SQL claim window': { expiresAt: now + 901 },
  }).map(([name, change]): [string, unknown] => [name, { claims: [claim(9), { ...first, ...change }] }]),
  ['repeated key', { claims: [first, { ...claim(2), openKey: first.openKey }] }],
  ['repeated token across accounts', { claims: [first, { ...claim(2), tokens: first.tokens }] }],
];
const badTokens = ['', '  ', ' ExpoPushToken[a]', 'ExpoPushToken[a] ', 'ExpoPushToken[a]\n', 'ExpoPushToken[a\r]',
  'ExpoPushToken[é]', 'ExpoPushToken[a]]', 'expoPushToken[a]', 'ExpoPushToken[]', 'ExponentPushToken[a]x',
  'ZZZZZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZZZZZZZZ', 'ZZZZZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZZZZZZZZ?', token256.replace(']', 'a]'), null];
badTokens.forEach((bad, i) => malformed.push(['unusable SQL token vector ' + i, { claims: [claim(9), { ...first, tokens: [bad] }] }]));
for (const [name, envelope] of malformed) {
  test('the entire batch fails closed for ' + name, async () => {
    const { pending, batches, claims } = dispatch(envelope);
    await assert.rejects(pending);
    assert.deepEqual(batches, []);
    assert.equal(claims(), 1);
  });
}

test('a claim at the opening of the 15-minute window preserves its exact closing second', async () => {
  const { pending, batches } = dispatch({ claims: [{ ...first, expiresAt: now + 900 }] });
  await pending;
  assert.equal(batches[0][0].expiration, now + 900);
});

test('the standalone payload builder validates Unix seconds against the current clock', () => {
  const expiresAt = Math.floor(Date.now() / 1000) + 60;
  const valid = { ...first, expiresAt };
  assert.equal(toChosenDueMessages({ claims: [valid] })[0].expiration, expiresAt);
  assert.throws(() => toChosenDueMessages({ claims: [valid, { ...claim(2), expiresAt: Date.now() + 60_000 }] }));
});

test('last-second expiry is measured after the claim and only future destinations can be posted', async () => {
  let current = now;
  const posted: string[][] = [];
  await sendChosenDue({
    now: () => current * 1000,
    take: async () => {
      current += 2;
      return { claims: [first, { ...claim(2), expiresAt: now + 3 }] };
    },
    post: async messages => { posted.push(messages.map(m => m.to)); },
  }, new AbortController().signal);
  assert.deepEqual(posted, [[token(2)]]);
  const allExpired = dispatch({ claims: [{ ...first, expiresAt: now }] });
  await allExpired.pending;
  assert.deepEqual(allExpired.batches, []);
});

test('an abort before or during claim prevents any later post', async () => {
  for (const abortBefore of [true, false]) {
    const controller = new AbortController();
    if (abortBefore) controller.abort();
    let claims = 0, posts = 0;
    await assert.rejects(sendChosenDue({
      now: () => now * 1000,
      take: async () => { claims++; controller.abort(); return { claims: [first] }; },
      post: async () => { posts++; },
    }, controller.signal));
    assert.equal(claims, abortBefore ? 0 : 1);
    assert.equal(posts, 0);
  }
});

test('expiry reached between envelope validation and the final clock read suppresses the post', async () => {
  const times = [now * 1000, (now + 2) * 1000];
  let posts = 0;
  await sendChosenDue({
    now: () => { const time = times.shift(); assert.ok(time); return time; },
    take: async () => ({ claims: [first] }),
    post: async () => { posts++; },
  }, new AbortController().signal);
  assert.equal(posts, 0);
});

