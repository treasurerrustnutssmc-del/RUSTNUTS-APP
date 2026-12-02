// Test-only adapter: shared permission cases run the actual atomic demo chat store.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { HomeSafeIntent, HomeSafeItem, HomeSafeReceipt } from '../domain/homeSafe';
import type { ClubData, Member } from '../domain/types';
import { openDirect, removeMessage, type ChatData } from './chat/demoChatActions';
import { createHomeSafeDemoReceipts } from './chat/homeSafeDemo';
import type { ParityCase } from './parityFixture.testkit';

const REQUEST = 'e1700000-0000-4000-8000-000000000001';

const melbourne = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Australia/Melbourne',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function expectedBody(instant: string): string {
  const parts = Object.fromEntries(melbourne.formatToParts(new Date(instant)).map(part => [part.type, part.value]));
  const { year, month, day, hour, minute } = parts;
  return "I'm home safe.\nChecked in at " + hour + ':' + minute + ' on ' + day + '/' + month + '/' + year + ' (Melbourne time).';
}

function assertSaved(result: HomeSafeReceipt, chat: ChatData, intent: HomeSafeIntent, sender: string | null, now: string): void {
  assert.ok(sender, 'A saved batch must have a sending member');
  const recipients = [...intent.recipientIds].sort();
  assert.equal(chat.messages.length, recipients.length, 'Batch did not create one message per selected recipient');
  assert.equal(chat.conversations.length, recipients.length, 'Batch did not create separate private conversations');
  const saved = new Map<string, HomeSafeItem>();
  const body = expectedBody(intent.declaredAt);
  for (const message of chat.messages) {
    assert.equal(message.authorId, sender);
    assert.equal(message.body, body, 'Message was not the fixed body for the declared instant');
    assert.deepEqual(message.media, []);
    assert.equal(message.replyToId, null);
    assert.equal(message.removedAt, null);
    const conversation = chat.conversations.find(item => item.id === message.conversationId);
    assert.ok(conversation && conversation.kind === 'direct', 'Message source must be a private chat');
    const peer: string | undefined = conversation.memberIds.find(memberId => memberId !== sender);
    assert.ok(peer, 'Message source has no private-chat peer');
    assert.deepEqual([...conversation.memberIds].sort(), [sender, peer].sort());
    assert.ok(!saved.has(peer), 'Batch sent more than once to one peer');
    saved.set(peer, { recipientId: peer, conversationId: conversation.id, messageId: message.id, outcome: 'saved' });
  }
  assert.deepEqual([...saved.keys()].sort(), recipients, 'Private-chat peers must match the selected audience');
  assert.deepEqual(result, {
    requestId: intent.requestId, declaredAt: intent.declaredAt, recordedAt: now, total: recipients.length,
    items: recipients.map(recipient => saved.get(recipient)),
  }, 'Saved receipt must refer to exactly the selected audience and ordinary sources');
}

function expectedHistory(first: HomeSafeReceipt, c: ParityCase, index: number): HomeSafeReceipt {
  if (!c.expectedOutcome) return first;
  const original = first.items[index];
  assert.ok(original, 'Historical scenario needs an actual saved target');
  assert.ok(c.expectedOutcome === 'removed' || c.expectedOutcome === 'unavailable');
  const item: HomeSafeItem = c.expectedOutcome === 'unavailable'
    ? { recipientId: null, conversationId: null, messageId: null, outcome: 'unavailable' }
    : {
      ...original, messageId: null, outcome: 'removed',
      conversationId: c.removeSource === 'message' ? original.conversationId : null,
    };
  return { ...first, items: first.items.map((existing, i) => i === index ? item : existing) };
}

export async function homeSafeParityAnswer(c: ParityCase, source: ClubData, today: string): Promise<string | null> {
  let club = structuredClone(source);
  const now = `${today}T01:00:00.000Z`;
  const seeded = c.action === 'homeSafeRetry' || c.action === 'homeSafeCheck';
  let actor = seeded ? 'spanner' : c.as;
  const context = () => ({ club, me: club.members.find(member => member.id === actor) ?? null, now });
  const initial: ChatData = { conversations: [], messages: [], reads: [], blocks: [], reports: [] };
  const store = createHomeSafeDemoReceipts(async text => createHash('sha256').update(text).digest('hex'), initial);
  const intent: HomeSafeIntent = {
    requestId: REQUEST,
    recipientIds: Array.isArray(c.recipients) ? [...c.recipients] as string[] : ['torque', 'gravel'],
    declaredAt: new Date(Date.parse(now) + Number(c.offsetSeconds ?? 0) * 1000).toISOString(),
  };
  // Keep the expected intent independent of the request handed to the store.
  const send = (value = intent) => store.send({ ...value, recipientIds: [...value.recipientIds] }, context);
  let first: HomeSafeReceipt | undefined;
  if (seeded) {
    const receipt = await send();
    assertSaved(receipt, store.getChat(), intent, actor, now);
    first = structuredClone(receipt);
  }

  actor = c.as;
  club = {
    ...club,
    members: club.members.map(member => {
      let updated = member;
      if (member.id === actor) updated = {
        ...updated,
        ...(c.actorApproval ? { approval: c.actorApproval as Member['approval'] } : {}),
        ...(c.rulesNotAgreed ? { postingRulesAcceptedOn: null } : {}),
      };
      if (member.id === 'torque') updated = {
        ...updated,
        ...(c.recipientApproval ? { approval: c.recipientApproval as Member['approval'] } : {}),
        ...(c.recipientStatus ? { status: c.recipientStatus as Member['status'] } : {}),
      };
      return updated;
    }),
  };
  if (c.block) {
    const sender = seeded ? 'spanner' : actor!;
    store.setChat(chat => ({ ...chat, blocks: [{
      blockerId: c.block === 'sender' ? sender : 'torque',
      blockedId: c.block === 'sender' ? 'torque' : sender,
    }] }));
  }
  if (c.eraseRecipient) store.removeOwner('torque');

  let repairedChat: ChatData | undefined;
  if (c.badChat) {
    const opened = openDirect({ ...context(), chat: store.getChat() }, 'torque');
    repairedChat = opened.chat;
    store.setChat({ ...opened.chat, conversations: opened.chat.conversations.map(conversation =>
      conversation.id !== opened.id ? conversation : {
        ...conversation,
        memberIds: c.badChat === 'missing' ? [actor!]
          : c.badChat === 'substituted' ? [actor!, 'ash'] : [actor!, 'torque', 'ash'],
      }) });
  }

  const targetIndex = first?.items.findIndex(item => item.recipientId === 'torque') ?? -1;
  if (c.removeSource) {
    assert.ok(first && targetIndex >= 0, 'Removal scenario needs an actual saved source');
    const reference = first.items[targetIndex];
    if (c.removeSource === 'message') {
      store.setChat(chat => removeMessage({ ...context(), chat }, reference.messageId!));
    } else {
      store.setChat(chat => ({
        ...chat,
        conversations: chat.conversations.filter(item => item.id !== reference.conversationId),
        messages: chat.messages.filter(item => item.conversationId !== reference.conversationId),
        reads: chat.reads.filter(item => item.conversationId !== reference.conversationId),
      }));
      if (c.removeSource === 'reopen') {
        store.setChat(chat => openDirect({ ...context(), chat }, 'torque').chat);
      }
    }
  }

  const prior = structuredClone(store.getChat());
  let result: HomeSafeReceipt | null;
  try {
    switch (c.action) {
      case 'homeSafeSend':
        result = await send();
        break;
      case 'homeSafeCheck':
        result = store.check(REQUEST, context());
        break;
      case 'homeSafeRetry':
        result = await send(c.changedIntent
          ? { ...intent, declaredAt: new Date(Date.parse(intent.declaredAt) + 1000).toISOString() }
          : { ...intent, recipientIds: [...intent.recipientIds].reverse() });
        break;
      default:
        throw new Error('Unknown home-safe parity action: ' + String(c.action));
    }
  } catch (error) {
    assert.deepEqual(store.getChat(), prior, 'A refused operation changed ordinary chat state');
    if (c.changedIntent) {
      assert.ok(first, 'A collision requires a saved request');
      assert.deepEqual(store.check(REQUEST, context()), first, 'Collision changed the original receipt');
    } else if (c.action === 'homeSafeSend') {
      const current = context();
      if (current.me) {
        // The same fixture owner can inspect its key even when the scenario denied chat access.
        const eligible = { ...current.me, approval: 'approved' as const, status: 'full' as const };
        assert.equal(store.check(REQUEST, { ...current, me: eligible }), null, 'Refused send consumed a request key');
      }
      if (repairedChat) {
        store.setChat(repairedChat);
        assertSaved(await send(), store.getChat(), intent, actor, now);
      }
    }
    return error instanceof Error ? error.message : String(error);
  }

  if (c.action === 'homeSafeSend') {
    assert.ok(result, 'A saved batch must return a receipt');
    assertSaved(result, store.getChat(), intent, actor, now);
  } else {
    assert.deepEqual(store.getChat(), prior, 'Receipt lookup/replay changed ordinary chat state');
    if (c.expectMissing) assert.equal(result, null);
    else {
      assert.ok(first, 'Receipt scenario requires a saved request');
      assert.deepEqual(result, expectedHistory(first, c, targetIndex), 'Historical receipt changed beyond the expected source projection');
    }
  }
  return null;
}
