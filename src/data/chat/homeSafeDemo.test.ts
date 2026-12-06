import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { editMessage, openDirect, removeMessage, setBlock, type ChatCtx, type ChatData } from './demoChatActions';
import { createHomeSafeDemoReceipts } from './homeSafeDemo';
import { buildDemoData } from '../demoData';
import { NotAllowedError } from '../clubContext';
import type { Conversation } from '../../domain/chat';
import { HomeSafeError, type HomeSafeIntent, type HomeSafeReceipt } from '../../domain/homeSafe';

const sentAt = '2026-12-02T13:00:00.000Z';
const now = '2026-12-02T13:00:02.000Z';
const requestId = 'a0000000-0000-4000-8000-000000000001';
const intent: HomeSafeIntent = { requestId, recipientIds: ['m-torque', 'm-diesel'], declaredAt: sentAt };
const sha256 = async (text: string) => createHash('sha256').update(text).digest('hex');
const room = (kind: 'club' | 'family'): Conversation => ({
  id: kind, kind, chapterId: null, rideId: null, committee: null, pinnedMessageId: null, memberIds: [],
});

function setup(digest = sha256) {
  const club = buildDemoData(new Date(now));
  const chat: ChatData = { conversations: [], messages: [], reads: [], blocks: [], reports: [] };
  const context: Omit<ChatCtx, 'chat'> = { club, me: club.members.find(m => m.id === 'm-rusty')!, now };
  const store = createHomeSafeDemoReceipts(digest, chat);
  let notices = 0;
  store.subscribe(() => { notices++; });
  return {
    context, store, notices: () => notices,
    get chat() { return store.getChat(); },
    actionContext: (): ChatCtx => ({ ...context, chat: store.getChat() }),
    send: (input = intent, guard?: () => void) => store.send(input, () => context, guard),
    check: () => store.check(requestId, context),
  };
}

test('mixed and room-only requests commit ordinary messages to existing rooms and replay once', async () => {
  for (const recipientIds of [[], ['m-diesel']]) {
    const f = setup();
    f.store.setChat(chat => ({ ...chat, conversations: [room('family'), room('club')] }));
    const mixed: HomeSafeIntent = { ...intent, recipientIds, roomKinds: ['family', 'club'] };
    const result = await f.send(mixed);
    assert.equal(result.version, 2);
    assert.deepEqual(result.items.map(item => item.roomKind ?? item.recipientId), [...recipientIds, 'club', 'family']);
    assert.deepEqual(result.items.slice(-2).map(item => [item.recipientId, item.conversationId, item.outcome]),
      [[null, 'club', 'saved'], [null, 'family', 'saved']]);
    assert.deepEqual(f.chat.messages.map(m => m.conversationId), result.items.map(item => item.conversationId));
    assert.equal(f.chat.reads.length, result.total);
    assert.deepEqual(await f.send({ ...mixed, roomKinds: ['club', 'family'] }), result);
    assert.deepEqual(f.check(), result);
    await assert.rejects(f.send({ ...mixed, roomKinds: ['club'] }), { kind: 'conflict' });
    assert.equal(f.notices(), 2);
    const familyMessage = result.items.at(-1)!.messageId!;
    f.store.setChat(removeMessage(f.actionContext(), familyMessage));
    assert.deepEqual(f.check()!.items.at(-1), { recipientId: null, roomKind: 'family', conversationId: 'family', messageId: null, outcome: 'removed' });
    f.store.setChat(chat => ({ ...chat, conversations: chat.conversations.filter(c => c.kind !== 'family') }));
    f.store.setChat(chat => ({ ...chat, conversations: [...chat.conversations, room('family')] }));
    assert.deepEqual(f.check()!.items.at(-1), { recipientId: null, conversationId: null, messageId: null, outcome: 'unavailable' });
  }
});

test('a missing or ambiguous selected room rolls back earlier DMs and room messages', async () => {
  for (const extra of [[], [room('family'), { ...room('family'), id: 'duplicate' }]]) {
    const f = setup();
    f.store.setChat(chat => ({ ...chat, conversations: [room('club'), ...extra] }));
    const original = f.chat;
    await assert.rejects(f.send({ ...intent, roomKinds: ['club', 'family'] }), { kind: 'changed' });
    assert.equal(f.chat, original);
    assert.deepEqual(f.chat.messages, []);
    assert.deepEqual(f.chat.reads, []);
    assert.equal(f.check(), null);
    assert.equal(f.notices(), 1);
  }
});

test('a home-safe batch publishes once with two separate ordinary messages and read markers', async () => {
  const f = setup();
  const result = await f.send();
  const { conversations, messages, reads } = f.chat;
  assert.equal(f.notices(), 1);
  assert.equal(result.declaredAt, sentAt);
  assert.equal(result.recordedAt, now);
  assert.equal(result.total, 2);
  assert.deepEqual(conversations.map(c => [c.kind, c.memberIds]), [
    ['direct', ['m-rusty', 'm-diesel']], ['direct', ['m-rusty', 'm-torque']],
  ]);
  assert.deepEqual(result.items, [
    { recipientId: 'm-diesel', conversationId: conversations[0].id, messageId: messages[0].id, outcome: 'saved' },
    { recipientId: 'm-torque', conversationId: conversations[1].id, messageId: messages[1].id, outcome: 'saved' },
  ]);
  for (const message of messages) {
    assert.equal(message.authorId, 'm-rusty');
    assert.equal(message.createdAt, now);
    assert.equal(message.body, "I'm home safe.\nChecked in at 00:00 on 03/12/2026 (Melbourne time).");
    assert.deepEqual(message.media, []);
    assert.equal(message.replyToId, null);
  }
  assert.deepEqual(reads, conversations.map(c => ({ conversationId: c.id, memberId: 'm-rusty', readAt: now })));
});

test('last-target refusal leaves the original chat and request untouched', async () => {
  const f = setup();
  const original = setBlock({ ...f.actionContext(), me: f.context.club.members.find(m => m.id === 'm-torque')! }, 'm-rusty', true);
  f.store.setChat(original);
  await assert.rejects(f.send(), { kind: 'changed', message: 'Your recipients changed. Review who you’re messaging.' });
  assert.equal(f.chat, original);
  assert.deepEqual(original.conversations, []);
  assert.deepEqual(original.messages, []);
  assert.deepEqual(original.reads, []);
  assert.equal(f.check(), null);
  assert.equal(f.notices(), 1);
});

test('self, missing and newly ineligible recipients all refuse a whole batch', async () => {
  for (const recipient of ['m-rusty', 'missing-member', 'm-diesel']) {
    const f = setup();
    f.context.club.members = f.context.club.members.map(m => m.id === 'm-diesel' ? { ...m, approval: 'pending' } : m);
    await assert.rejects(f.send({ ...intent, recipientIds: [recipient] }), {
      kind: 'changed', message: 'Your recipients changed. Review who you’re messaging.',
    });
    assert.equal(f.notices(), 0);
  }
});

test('posting rules use the existing refusal and leave no receipt', async () => {
  const f = setup();
  f.context.me = { ...f.context.me!, postingRulesAcceptedOn: null };
  await assert.rejects(f.send(), { message: 'Agree to the club rules for chats and posts first.' });
  assert.equal(f.check(), null);
  assert.equal(f.notices(), 0);
});

test('canonical concurrent retries save once and an old replay preserves the original result', async () => {
  const f = setup();
  const same = { requestId: requestId.toUpperCase(), recipientIds: ['m-diesel', 'm-torque'], declaredAt: '2026-12-03T00:00:00+11:00' };
  const [first, replay] = await Promise.all([f.send(), f.send(same)]);
  assert.deepEqual(replay, first);
  f.context.now = '2026-12-03T13:00:00.000Z';
  assert.deepEqual(await f.send(same), first);
  assert.equal(f.notices(), 1);
  assert.equal(f.chat.messages.length, 2);
});

test('reuse of a consumed key with changed recipients or timestamp refuses', async () => {
  const f = setup();
  const first = await f.send();
  for (const changed of [{ ...intent, recipientIds: ['m-diesel'] }, { ...intent, declaredAt: now }]) {
    await assert.rejects(f.send(changed), {
      kind: 'conflict', message: 'This check-in request was already used for different details.',
    });
  }
  assert.deepEqual(f.check(), first);
  assert.equal(f.notices(), 1);
});

test('two owners using the same key see only their own receipts', async () => {
  const f = setup();
  const first = await f.send();
  const originalOwner = f.context.me!;
  f.context.me = f.context.club.members.find(m => m.id === 'm-torque')!;
  assert.equal(f.check(), null);
  const second = await f.send({ ...intent, recipientIds: ['m-rusty'] });
  assert.deepEqual(f.check(), second);
  f.context.me = originalOwner;
  assert.deepEqual(f.check(), first);
  assert.equal(f.chat.messages.length, 3);
});

test('edited messages remain saved references and removed messages never reappear on retry', async () => {
  const f = setup();
  const first = await f.send();
  const [diesel, torque] = first.items;
  f.store.setChat(editMessage(f.actionContext(), torque.messageId!, 'Edited words'));
  f.store.setChat(removeMessage(f.actionContext(), diesel.messageId!));
  const checked = f.check();
  assert.deepEqual(checked?.items, [{ ...diesel, messageId: null, outcome: 'removed' }, torque]);
  assert.equal(f.chat.messages.find(m => m.id === diesel.messageId)?.body, null);
  assert.equal(f.chat.messages.find(m => m.id === torque.messageId)?.body, 'Edited words');
  f.store.setChat(chat => ({ ...chat, messages: chat.messages.filter(m => m.id !== diesel.messageId) }));
  assert.deepEqual(await f.send(), checked);
  await assert.rejects(f.send({ ...intent, recipientIds: ['m-torque'] }), { kind: 'conflict' });
  assert.equal(f.chat.messages.length, 1);
  assert.equal(f.notices(), 4);
});

test('receipt-only lookup rechecks access and never writes chat state', async () => {
  const f = setup();
  const original = f.chat;
  assert.equal(f.check(), null);
  assert.equal(f.chat, original);
  const saved = await f.send();
  const blocked = setBlock(f.actionContext(), 'm-diesel', true);
  f.store.setChat(blocked);
  const hidden = { recipientId: null, conversationId: null, messageId: null, outcome: 'unavailable' };
  assert.deepEqual(f.check(), { ...saved, items: [hidden, saved.items[1]] });
  assert.deepEqual(await f.send(), f.check());
  f.context.me = { ...f.context.me!, approval: 'suspended' };
  assert.throws(() => f.check(), { message: 'Only approved members can do that.' });
  assert.equal(f.chat, blocked);
  assert.equal(f.notices(), 2);
});

test('selection changes during hashing cannot alter the frozen intent', async () => {
  let resolveHash!: (value: string) => void;
  let hashed = '';
  const f = setup(value => {
    hashed = value;
    return new Promise(resolve => { resolveHash = resolve; });
  });
  const input = { ...intent, recipientIds: [...intent.recipientIds] };
  const pending = f.send(input);
  input.recipientIds[0] = 'm-rusty';
  resolveHash(await sha256(hashed));
  const saved = await pending;
  assert.deepEqual(saved.items.map(i => i.recipientId), ['m-diesel', 'm-torque']);
});

test('access loss or expiry during fingerprinting prevents publication', async () => {
  for (const change of ['account', 'time']) {
    let resolveHash!: (value: string) => void;
    const f = setup(value => new Promise(resolve => {
      resolveHash = valueHash => resolve(valueHash);
      assert.ok(value);
    }));
    const pending = f.send();
    if (change === 'account') {
      f.context.me = f.context.club.members.find(m => m.id === 'm-torque')!;
    } else {
      f.context.now = '2026-12-02T13:30:00.001Z';
    }
    resolveHash('synthetic-hash');
    await assert.rejects(pending, { kind: change === 'account' ? 'account_changed' : 'invalid' });
    assert.equal(f.notices(), 0);
  }
});

test('account deletion clears only that owner’s receipt keys', async () => {
  const f = setup();
  await f.send();
  const originalOwner = f.context.me!;
  f.context.me = f.context.club.members.find(m => m.id === 'm-torque')!;
  const second = await f.send({ ...intent, recipientIds: ['m-rusty'] });
  f.store.removeOwner(originalOwner.id);
  assert.deepEqual(f.check(), { ...second, items: [{ recipientId: null, conversationId: null, messageId: null, outcome: 'unavailable' }] });
  f.context.me = originalOwner;
  assert.throws(() => f.check(), { kind: 'account_changed' });
});

test('confirmed account erasure during fingerprinting prevents a new receipt', async () => {
  let resolveHash!: (value: string) => void;
  const f = setup(() => new Promise(resolve => { resolveHash = resolve; }));
  const pending = f.send();
  f.store.removeOwner(f.context.me!.id);
  resolveHash('synthetic-hash');
  await assert.rejects(pending, { kind: 'account_changed' });
  assert.equal(f.notices(), 0);
});

test('confirmed recipient erasure during hashing refuses despite a stale roster', async () => {
  let resolveHash!: (value: string) => void;
  const f = setup(() => new Promise(resolve => { resolveHash = resolve; }));
  const pending = f.send();
  f.store.removeOwner('m-torque');
  resolveHash('synthetic-hash');
  await assert.rejects(pending, { kind: 'changed', message: 'Your recipients changed. Review who you’re messaging.' });
  assert.equal(f.notices(), 0);
  assert.equal(f.check(), null);
});

test('confirmed recipient erasure hides historical IDs despite a stale roster', async () => {
  const f = setup();
  const original = await f.send();
  f.store.removeOwner('m-torque');
  const expected = { ...original, items: [
    original.items[0],
    { recipientId: null, conversationId: null, messageId: null, outcome: 'unavailable' },
  ] };
  assert.deepEqual(f.check(), expected);
  assert.deepEqual(await f.send(), expected);
  await assert.rejects(f.send({ ...intent, recipientIds: ['m-diesel'] }), { kind: 'conflict' });
  assert.equal(f.notices(), 1);
});

for (const checkBeforeReopen of [true, false]) {
  test('a deleted direct chat stays detached on reopening ' + (checkBeforeReopen ? 'after an intervening Check' : 'without an intervening Check'), async () => {
    const f = setup();
    const original = await f.send();
    const diesel = original.items[0];
    f.store.setChat(chat => ({
      ...chat,
      conversations: chat.conversations.filter(c => c.id !== diesel.conversationId),
      messages: chat.messages.filter(m => m.conversationId !== diesel.conversationId),
    }));
    const expected = { ...original, items: [
      { recipientId: 'm-diesel', conversationId: null, messageId: null, outcome: 'removed' },
      original.items[1],
    ] };
    if (checkBeforeReopen) assert.deepEqual(f.check(), expected);
    const reopened = openDirect(f.actionContext(), 'm-diesel');
    assert.equal(reopened.id, diesel.conversationId);
    f.store.setChat(reopened.chat);
    assert.deepEqual(f.check(), expected);
    assert.deepEqual(await f.send(), expected);
    assert.equal(f.chat.messages.length, 1);
  });
}

test('a failure before committing leaves both chat and receipt unchanged', async () => {
  const f = setup();
  const original = f.chat;
  const fault = new Error('failed before committing');
  let checks = 0;
  await assert.rejects(f.send(intent, () => {
    if (++checks === 2) throw fault;
  }), fault);
  assert.throws(() => f.store.setChat(current => {
    assert.equal(current, original);
    throw fault;
  }), fault);
  assert.equal(f.chat, original);
  assert.equal(f.check(), null);
  assert.equal(f.notices(), 0);
  assert.equal((await f.send()).total, 2);
  assert.equal(f.notices(), 1);
});

test('a post-commit notification failure preserves the receipt and exact retry saves no duplicates', async () => {
  const f = setup();
  const fault = new HomeSafeError('observer raised a definitive-looking error', 'invalid');
  let checkedDuringNotification: HomeSafeReceipt | null | undefined;
  const stop = f.store.subscribe(() => {
    assert.equal(f.chat.messages.length, 2);
    checkedDuringNotification = f.check();
    throw fault;
  });
  let otherNotices = 0;
  const stopOther = f.store.subscribe(() => { otherNotices++; });
  await assert.rejects(f.send(), { kind: 'uncertain' });
  stop();
  stopOther();
  assert.equal(otherNotices, 1);
  const checked = f.check();
  assert.ok(checked);
  assert.deepEqual(checkedDuringNotification, checked);
  assert.equal(checked.total, 2);
  assert.deepEqual(await f.send(), checked);
  assert.equal(f.chat.messages.length, 2);
  assert.equal(f.notices(), 1);
});

const invalidAudiences: [string, Partial<Conversation>][] = [
  ['a missing peer', { memberIds: ['m-rusty'] }],
  ['a substituted peer', { memberIds: ['m-rusty', 'm-spanner'] }],
  ['an extra peer', { memberIds: ['m-rusty', 'm-torque', 'm-spanner'] }],
  ['the wrong kind', { kind: 'club' }],
];

for (const [description, damage] of invalidAudiences) {
  test('a last-target chat with ' + description + ' refuses atomically and allows the repaired same-key retry', async () => {
    const f = setup();
    // Torque sorts last. The first recipient would provisionally open a new chat and get a message.
    const opened = openDirect(f.actionContext(), 'm-torque');
    const original = { ...opened.chat, conversations: opened.chat.conversations.map(c => ({ ...c, ...damage })) };
    f.store.setChat(original);

    await assert.rejects(f.send(), { kind: 'changed', message: 'Your recipients changed. Review who you’re messaging.' });
    assert.equal(f.chat, original);
    assert.equal(f.chat.conversations.length, 1);
    assert.deepEqual(f.chat.messages, []);
    assert.deepEqual(f.chat.reads, []);
    assert.equal(f.check(), null);
    assert.equal(f.notices(), 1);

    f.store.setChat(opened.chat);
    const receipt = await f.send();
    assert.equal(receipt.requestId, requestId);
    assert.equal(receipt.total, 2);
    assert.deepEqual(receipt.items.map(item => [item.recipientId, item.outcome]), [['m-diesel', 'saved'], ['m-torque', 'saved']]);
    assert.deepEqual(f.check(), receipt);
    assert.equal(f.chat.messages.length, 2);
    assert.equal(f.notices(), 3);
  });
}

test('an unreadable last-target chat keeps the ordinary private-chat refusal', async () => {
  const f = setup();
  const opened = openDirect(f.actionContext(), 'm-torque');
  const original = { ...opened.chat, conversations: opened.chat.conversations.map(c => ({
    ...c, memberIds: ['m-diesel', 'm-torque'],
  })) };
  f.store.setChat(original);

  await assert.rejects(f.send(), error => error instanceof NotAllowedError && error.message === 'That’s a private chat.');
  assert.equal(f.chat, original);
  assert.deepEqual(f.chat.messages, []);
  assert.equal(f.check(), null);
});
