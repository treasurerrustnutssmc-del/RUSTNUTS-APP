import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureChat, fixtureData } from '../parityFixture.testkit';
import {
  addToGroup,
  createGroup,
  leaveGroup,
  removeFromGroup,
  renameGroup,
  setGroupArea,
  markRead,
  seenReads,
  openDirect,
  pinMessage,
  removeMessage,
  reportMessage,
  resolveReport,
  rideChat,
  sendMessage,
  setBlock,
  toggleReaction,
  closeTopic,
  editMessage,
  renameTopic,
  reopenTopic,
  startTopic,
  type ChatCtx,
} from './demoChatActions';

const NOW = '2026-10-24T01:00:00.000Z';

function ctxAs(key: string | null): ChatCtx {
  const club = fixtureData();
  return { chat: fixtureChat(), club, me: club.members.find((m) => m.id === key) ?? null, now: NOW };
}

test('sending trims the words, keeps the GIFs in order and marks the chat read for the sender', () => {
  const ctx = ctxAs('spanner');
  const gif = (n: number) => ({ kind: 'gif' as const, path: `https://media1.giphy.com/media/${n}.gif`, posterPath: null, width: 200, height: 150, durationMs: null });
  const { chat, id } = sendMessage(ctx, 'club', '  G’day  ', [gif(1), gif(2)]);
  const sent = chat.messages.find((m) => m.id === id)!;
  assert.equal(sent.body, 'G’day');
  assert.equal(sent.authorId, 'spanner');
  assert.deepEqual(sent.media.map((m) => [m.path, m.position]), [['https://media1.giphy.com/media/1.gif', 0], ['https://media1.giphy.com/media/2.gif', 1]]);
  assert.equal(chat.reads.find((r) => r.conversationId === 'club' && r.memberId === 'spanner')?.readAt, NOW);
  assert.throws(() => sendMessage(ctx, 'chapter:north', 'hi', []), /That chat is for North chapter members\./);
});

test('a voice note goes on its own and keeps its length', () => {
  const ctx = ctxAs('spanner');
  const voice = { kind: 'voice' as const, path: 'blob:demo/1', posterPath: null, width: 0, height: 0, durationMs: 8_400 };
  const { chat, id } = sendMessage(ctx, 'club', '', [voice]);
  assert.deepEqual(chat.messages.find((m) => m.id === id)?.media.map((m) => [m.kind, m.durationMs]), [['voice', 8_400]]);
  assert.throws(() => sendMessage(ctx, 'club', 'listen to this', [voice]), /A voice note goes on its own\./);
  assert.throws(() => sendMessage(ctx, 'club', '', [{ ...voice, durationMs: 120_001 }]), /Voice notes can be up to 2 minutes\./);
});

test('a reply has to be to a message in the same chat', () => {
  const ctx = ctxAs('spanner');
  assert.equal(sendMessage(ctx, 'club', 'yep', [], 'club-hello').chat.messages.at(-1)?.replyToId, 'club-hello');
  assert.throws(() => sendMessage(ctx, 'club', 'yep', [], 'west-hello'), /No such message\./);
});

test('removing blanks the words and photos, and takes away reactions, the pin and open reports', () => {
  let ctx = ctxAs('torque');
  ctx = { ...ctx, chat: toggleReaction(ctx, 'west-hello', '🔥') };
  ctx = { ...ctx, chat: pinMessage(ctx, 'chapter:west', 'west-hello') };
  ctx = { ...ctx, chat: reportMessage(ctx, 'west-hello', 'too loud').chat };
  const chat = removeMessage(ctx, 'west-hello');
  const gone = chat.messages.find((m) => m.id === 'west-hello')!;
  assert.equal(gone.body, null);
  assert.deepEqual(gone.media, []);
  assert.deepEqual(gone.reactions, []);
  assert.equal(gone.removedAt, NOW);
  assert.equal(chat.conversations.find((c) => c.id === 'chapter:west')?.pinnedMessageId, null);
  assert.equal(chat.reports.find((r) => r.messageId === 'west-hello')?.outcome, 'removed');
});

test('a reaction goes on and comes off again', () => {
  const ctx = ctxAs('spanner');
  const on = toggleReaction(ctx, 'club-hello', '🍺');
  assert.deepEqual(on.messages.find((m) => m.id === 'club-hello')?.reactions, [{ messageId: 'club-hello', memberId: 'spanner', emoji: '🍺' }]);
  const off = toggleReaction({ ...ctx, chat: on }, 'club-hello', '🍺');
  assert.deepEqual(off.messages.find((m) => m.id === 'club-hello')?.reactions, []);
});

test('a private chat is made once for each pair, from either side', () => {
  const first = openDirect(ctxAs('spanner'), 'crank');
  const again = openDirect({ ...ctxAs('crank'), chat: first.chat }, 'spanner');
  assert.equal(again.id, first.id);
  assert.equal(again.chat.conversations.filter((c) => c.kind === 'direct').length, first.chat.conversations.filter((c) => c.kind === 'direct').length);
  assert.deepEqual([...first.chat.conversations.find((c) => c.id === first.id)!.memberIds].sort(), ['crank', 'spanner']);
  assert.equal(openDirect(ctxAs('rusty'), 'torque').id, 'direct:rusty:torque', 'an existing one');
});

test('a ride’s chat is there from the ride', () => {
  assert.equal(rideChat(ctxAs('crank'), 'future-west').id, 'ride:future-west');
  assert.throws(() => rideChat(ctxAs('crank'), 'nope'), /No such ride\./);
});

test('blocking is yours to set and unset', () => {
  const ctx = ctxAs('rusty');
  const on = setBlock(ctx, 'crank', true);
  assert.deepEqual(on.blocks.filter((b) => b.blockerId === 'rusty'), [{ blockerId: 'rusty', blockedId: 'crank' }]);
  assert.deepEqual(setBlock({ ...ctx, chat: on }, 'crank', true).blocks.filter((b) => b.blockerId === 'rusty').length, 1, 'once');
  assert.equal(setBlock({ ...ctx, chat: on }, 'crank', false).blocks.filter((b) => b.blockerId === 'rusty').length, 0);
});

test('a report goes to the chat’s moderators, who remove the message or let it stand', () => {
  const reported = reportMessage(ctxAs('spanner'), 'club-crank', 'not on');
  const report = reported.chat.reports.find((r) => r.id === reported.id)!;
  assert.equal(report.body, 'Fair dinkum');
  assert.throws(() => resolveReport({ ...ctxAs('gravel'), chat: reported.chat }, report.id, false), /Only moderators can do that\./);
  const dismissed = resolveReport({ ...ctxAs('rusty'), chat: reported.chat }, report.id, false);
  assert.equal(dismissed.reports.find((r) => r.id === report.id)?.outcome, 'dismissed');
  assert.equal(dismissed.messages.find((m) => m.id === 'club-crank')?.removedAt, null, 'the message stays');
  assert.throws(() => resolveReport({ ...ctxAs('rusty'), chat: dismissed }, report.id, true), /That report was already dealt with\./);
  assert.throws(() => resolveReport(ctxAs('rusty'), 'nope', true), /No such report\./);
  const again = reportMessage({ ...ctxAs('spanner'), chat: dismissed }, 'club-crank', 'still not on');
  assert.equal(again.id, report.id);
  assert.equal(again.chat.reports.find((r) => r.id === report.id)?.outcome, 'dismissed', 'reporting again doesn’t reopen it');
});

test('marking a chat read needs a chat you can read', () => {
  const chat = markRead(ctxAs('spanner'), 'chapter:west');
  assert.equal(chat.reads.find((r) => r.conversationId === 'chapter:west' && r.memberId === 'spanner')?.readAt, NOW);
  assert.throws(() => markRead(ctxAs('crank'), 'chapter:west'), /That chat is for West chapter members\./);
});

test('a board member starts a group; its people read it, nobody else does', () => {
  const { chat, id } = createGroup(ctxAs('torque'), '  Big 4 crew  ', ['spanner', 'crank']);
  const g = chat.conversations.find((c) => c.id === id)!;
  assert.equal(g.kind, 'group');
  assert.equal(g.name, 'Big 4 crew');
  assert.equal(g.createdBy, 'torque');
  assert.deepEqual([...g.memberIds].sort(), ['crank', 'spanner', 'torque']);
  assert.ok(sendMessage({ ...ctxAs('spanner'), chat }, id, 'In', []).id);
  assert.throws(() => sendMessage({ ...ctxAs('chair'), chat }, id, 'Hi', []), /That’s a private group\./);
  assert.throws(() => createGroup(ctxAs('spanner'), 'Mine', ['crank']), /Only board members and the NEC can start groups\./);
});

test('board members in a group add, rename and take out; anyone leaves', () => {
  let { chat, id } = createGroup(ctxAs('torque'), 'Big 4 crew', ['spanner', 'crank']);
  assert.throws(() => addToGroup({ ...ctxAs('spanner'), chat }, id, ['gravel']), /Only board members and the NEC can add people\./);
  chat = addToGroup({ ...ctxAs('crank'), chat }, id, ['gravel', 'spanner']);
  assert.deepEqual([...chat.conversations.find((c) => c.id === id)!.memberIds].sort(), ['crank', 'gravel', 'spanner', 'torque']);
  chat = renameGroup({ ...ctxAs('crank'), chat }, id, ' Big 4 or bust ');
  assert.equal(chat.conversations.find((c) => c.id === id)!.name, 'Big 4 or bust');
  assert.throws(() => setGroupArea({ ...ctxAs('spanner'), chat }, id, 'north'), /Only board members and the NEC can change a group’s colour\./);
  chat = setGroupArea({ ...ctxAs('crank'), chat }, id, 'north');
  assert.equal(chat.conversations.find((c) => c.id === id)!.area, 'north');
  chat = setGroupArea({ ...ctxAs('crank'), chat }, id, null);
  assert.equal(chat.conversations.find((c) => c.id === id)!.area, null);
  chat = removeFromGroup({ ...ctxAs('torque'), chat }, id, 'gravel');
  assert.throws(() => sendMessage({ ...ctxAs('gravel'), chat }, id, 'Hi', []), /That’s a private group\./);
  chat = leaveGroup({ ...ctxAs('spanner'), chat }, id);
  assert.deepEqual([...chat.conversations.find((c) => c.id === id)!.memberIds].sort(), ['crank', 'torque']);
});

test('anyone in All boards starts a topic; it reads like All boards', () => {
  const { chat, id } = startTopic(ctxAs('torque'), 'boards', '  Christmas party  ');
  const t = chat.conversations.find((c) => c.id === id)!;
  assert.equal(t.kind, 'topic');
  assert.equal(t.parentId, 'boards');
  assert.equal(t.name, 'Christmas party');
  assert.equal(t.createdBy, 'torque');
  assert.ok(sendMessage({ ...ctxAs('crank'), chat }, id, 'Venue booked?', []).id);
  assert.throws(() => sendMessage({ ...ctxAs('spanner'), chat }, id, 'Hi', []), /That chat is for board members and the NEC\./);
  assert.throws(() => startTopic(ctxAs('torque'), 'club', 'x'), /Topics are for board, committee and group chats\./);
  assert.throws(() => startTopic(ctxAs('spanner'), 'boards', 'x'), /That chat is for board members and the NEC\./);
});

test('a topic closes, nobody posts in it, and it reopens', () => {
  let { chat, id } = startTopic(ctxAs('torque'), 'boards', 'Insurance');
  chat = closeTopic({ ...ctxAs('crank'), chat }, id);
  const closed = chat.conversations.find((c) => c.id === id)!;
  assert.equal(closed.closedAt, NOW);
  assert.equal(closed.closedBy, 'crank');
  assert.throws(() => sendMessage({ ...ctxAs('torque'), chat }, id, 'One more', []), /This topic is closed\. Reopen it to post\./);
  assert.throws(() => closeTopic({ ...ctxAs('crank'), chat }, id), /That topic is already closed\./);
  chat = reopenTopic({ ...ctxAs('torque'), chat }, id);
  assert.equal(chat.conversations.find((c) => c.id === id)!.closedAt, null);
  chat = renameTopic({ ...ctxAs('torque'), chat }, id, ' Insurance 2027 ');
  assert.equal(chat.conversations.find((c) => c.id === id)!.name, 'Insurance 2027');
});

test('a chat holds up to 50 open topics', () => {
  let chat = ctxAs('torque').chat;
  for (let i = 0; i < 50; i++) chat = startTopic({ ...ctxAs('torque'), chat }, 'boards', `Topic ${i}`).chat;
  assert.throws(() => startTopic({ ...ctxAs('torque'), chat }, 'boards', 'One more'), /This chat has 50 open topics\. Close one first\./);
  const first = chat.conversations.find((c) => c.name === 'Topic 0')!.id;
  chat = closeTopic({ ...ctxAs('torque'), chat }, first);
  assert.ok(startTopic({ ...ctxAs('torque'), chat }, 'boards', 'One more').id);
});

test('Seen by: everyone else who reads the chat, with their last look or own post, never the blocked', () => {
  const ctx = ctxAs('spanner');
  const at = (m: number) => new Date(Date.UTC(2026, 9, 24, 0, m)).toISOString();
  const chat = {
    ...ctx.chat,
    reads: [
      { conversationId: 'chapter:west', memberId: 'torque', readAt: at(5) },
      { conversationId: 'club', memberId: 'gravel', readAt: at(9) }, // another chat's look doesn't count
    ],
    messages: [
      ...ctx.chat.messages,
      { id: 'g1', conversationId: 'chapter:west', authorId: 'gravel', body: 'Hi', createdAt: at(7), removedAt: null, replyToId: null, media: [], reactions: [] },
    ],
    blocks: [{ blockerId: 'hal', blockedId: 'spanner' }],
  };
  const reads = seenReads({ ...ctx, chat }, 'chapter:west');
  const byId = Object.fromEntries(reads.map((r) => [r.memberId, r.seenAt]));
  assert.equal(byId.torque, at(5));
  assert.equal(byId.gravel, at(7));
  assert.equal(byId.kim, null);
  assert.ok(!('spanner' in byId), 'not me');
  assert.ok(!('hal' in byId), 'not someone who blocked me');
  assert.ok(!('crank' in byId), 'not another chapter');
  assert.ok(!('nick' in byId), 'not an Introduced member');
  assert.ok(!('dylan' in byId), 'not someone still pending');
  assert.ok(!('benched' in byId), 'not someone suspended');
  assert.throws(() => seenReads(ctxAs('crank'), 'chapter:west'), /That chat is for West chapter members\./);
});

test('editing your own message within 5 minutes changes its words and marks it edited', () => {
  const ctx = ctxAs('spanner');
  const { chat, id } = sendMessage(ctx, 'club', 'Meet at 9', []);
  const later = { ...ctx, chat, now: '2026-10-24T01:04:00.000Z' };
  const edited = editMessage(later, id, '  Meet at 9:30  ').messages.find((m) => m.id === id)!;
  assert.equal(edited.body, 'Meet at 9:30');
  assert.equal(edited.editedAt, '2026-10-24T01:04:00.000Z');
  // The same words again change nothing.
  assert.equal(editMessage(later, id, 'Meet at 9').messages.find((m) => m.id === id)!.editedAt, null);
  assert.throws(() => editMessage({ ...later, now: '2026-10-24T01:05:01.000Z' }, id, 'Too late'), /Messages can only be edited for 5 minutes after sending\./);
  assert.throws(() => editMessage({ ...ctxAs('torque'), chat, now: later.now }, id, 'Tidied'), /You can only edit your own messages\./);
});
