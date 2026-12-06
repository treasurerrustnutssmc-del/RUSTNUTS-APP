import assert from 'node:assert/strict';
import test from 'node:test';
import { createHomeSafeApi, homeSafeReceiptForConfirmation, homeSafeReceiptFromJson } from './homeSafeApi';
import type { HomeSafeIntent } from '../../domain/homeSafe';

const requestId = 'aaaaaaaa-1111-4111-8111-111111111111';
const recipient = 'aaaaaaaa-2222-4222-8222-222222222222';
const hidden = 'aaaaaaaa-3333-4333-8333-333333333333';
const conversation = 'aaaaaaaa-4444-4444-8444-444444444444';
const message = 'aaaaaaaa-5555-4555-8555-555555555555';
const declaredAt = '2026-12-03T01:02:03.456Z';
const recordedAt = '2026-12-03T01:02:04.000Z';
const intent = { requestId, recipientIds: [hidden, recipient.toUpperCase()], declaredAt };
const saved = { recipient_id: recipient, conversation_id: conversation, message_id: message, outcome: 'saved' };
const unavailable = { recipient_id: null, conversation_id: null, message_id: null, outcome: 'unavailable' };
const removed = { recipient_id: hidden, conversation_id: null, message_id: null, outcome: 'removed' };
const raw = { request_id: requestId, declared_at: declaredAt, recorded_at: recordedAt, total: 2, items: [saved, unavailable] };
const uncertain = { kind: 'uncertain', message: 'Not confirmed yet.' };
const room = { ...saved, recipient_id: null, room_kind: 'family' };

test('mixed sends use v2 with canonical room kinds and match visible or redacted destinations by position', async () => {
  const mixed: HomeSafeIntent = { ...intent, recipientIds: [hidden], roomKinds: ['family', 'club'] };
  const data = { ...raw, version: 2, total: 3, items: [removed, unavailable, room] };
  const api = createHomeSafeApi(async (name, args) => {
    assert.equal(name, 'send_home_safe_v2');
    assert.deepEqual(args, { p_request: requestId, p_declared_at: declaredAt, p_recipients: [hidden], p_rooms: ['club', 'family'] });
    return { data, error: null };
  });
  const result = await api.sendHomeSafe(mixed);
  assert.equal(result.version, 2);
  assert.deepEqual(result.items[2], { roomKind: 'family', recipientId: null, conversationId: conversation, messageId: message, outcome: 'saved' });
  for (const wrong of [
    { ...data, items: [removed, unavailable, { ...room, room_kind: 'club' }] },
    { ...data, items: [removed, saved, unavailable] },
    { ...data, items: [room, unavailable, unavailable] },
    { ...data, version: undefined, items: [removed, unavailable, unavailable] },
  ]) await assert.rejects(createHomeSafeApi(async () => ({ data: wrong, error: null })).sendHomeSafe(mixed), uncertain);
});

test('only v2 permits seven anonymous outcomes and visible room references', () => {
  const oneRoom = { ...raw, version: 2, total: 1, items: [room] };
  assert.equal(homeSafeReceiptFromJson({ ...oneRoom, total: 7, items: Array(7).fill(unavailable) }, requestId).total, 7);
  const initial = homeSafeReceiptFromJson(oneRoom, requestId);
  const wrong = { ...initial, items: [{ ...initial.items[0], roomKind: 'club' }] };
  assert.throws(() => homeSafeReceiptForConfirmation(wrong, initial), uncertain);
  assert.throws(() => homeSafeReceiptForConfirmation({ ...initial, version: undefined, items: [{ ...initial.items[0], recipientId: hidden, roomKind: undefined }] }, initial), uncertain);
  const item = { ...room, conversation_id: requestId, message_id: hidden };
  for (const data of [
    { ...oneRoom, version: undefined }, { ...oneRoom, version: '2' },
    { ...oneRoom, items: [saved] },
    { ...oneRoom, items: [{ ...room, room_kind: 'board' }] },
    { ...oneRoom, items: [{ ...room, recipient_id: recipient }] },
    { ...oneRoom, items: [{ ...unavailable, room_kind: 'family' }] },
    { ...oneRoom, total: 2, items: [room, item] },
    { ...oneRoom, total: 2, items: [room, { ...item, room_kind: 'club' }] },
    { ...oneRoom, total: 8, items: Array(8).fill(unavailable) },
  ]) assert.throws(() => homeSafeReceiptFromJson(data, requestId), uncertain);
});

test('the SQL receipt projects only known fields and understands redacted items', () => {
  assert.deepEqual(homeSafeReceiptFromJson({
    ...raw, owner_id: 'private', items: [{ ...saved, body: 'private' }, unavailable],
  }, requestId), {
    requestId, declaredAt, recordedAt, total: 2,
    items: [
      { recipientId: recipient, conversationId: conversation, messageId: message, outcome: 'saved' },
      { recipientId: null, conversationId: null, messageId: null, outcome: 'unavailable' },
    ],
  });
  for (const conversationId of [null, conversation]) {
    const row = homeSafeReceiptFromJson({
      ...raw, total: 1, items: [{ ...removed, conversation_id: conversationId }],
    }, requestId);
    assert.deepEqual(row.items, [{ recipientId: hidden, conversationId, messageId: null, outcome: 'removed' }]);
  }
});

test('a server without the room RPC refuses explicitly and never sends the individual portion', async () => {
  const names: string[] = [];
  const api = createHomeSafeApi(async name => {
    names.push(name);
    return { data: null, error: { code: 'PGRST202', message: 'Function not found in the schema cache' } };
  });
  await assert.rejects(api.sendHomeSafe({ ...intent, roomKinds: ['club'] }), {
    kind: 'invalid', message: 'Shared chat check-ins aren’t available yet. Deselect the shared chats to send privately.',
  });
  assert.deepEqual(names, ['send_home_safe_v2']);
});

test('malformed success never becomes a receipt', () => {
  for (const input of [
    null, [], { ...raw, request_id: hidden }, { ...raw, request_id: 'bad' },
    { ...raw, declared_at: '2026-02-30T01:02:03.456Z' },
    { ...raw, recorded_at: '2026-12-03' }, { ...raw, recorded_at: '2026-12-03T24:00:00.000Z' },
    { ...raw, total: 1 }, { ...raw, total: '2' }, { ...raw, total: 0, items: [] },
    { ...raw, total: 6, items: Array(6).fill(unavailable) },
    { ...raw, items: [saved, saved] }, { ...raw, items: [saved, { ...saved, recipient_id: hidden }] },
    { ...raw, items: [{ ...saved, recipient_id: 'bad' }, unavailable] },
    { ...raw, items: [{ ...saved, message_id: null }, unavailable] },
    { ...raw, items: [{ ...saved, conversation_id: undefined }, unavailable] },
    { ...raw, items: [{ ...unavailable, recipient_id: recipient }, unavailable] },
    { ...raw, items: [{ ...removed, message_id: message }, unavailable] },
    { ...raw, items: [{ ...removed, recipient_id: null }, unavailable] },
    { ...raw, items: [{ ...saved, outcome: 'delivered' }, unavailable] },
  ]) assert.throws(() => homeSafeReceiptFromJson(input, requestId), uncertain);
});

test('send and check use only their namespaced RPCs with canonical request arguments', async () => {
  const calls: unknown[] = [];
  const api = createHomeSafeApi(async (name, args) => {
    calls.push([name, args]);
    return { data: name === 'send_home_safe' ? raw : null, error: null };
  });
  assert.equal((await api.sendHomeSafe(intent)).requestId, requestId);
  assert.equal(await api.checkHomeSafe(requestId.toUpperCase()), null);
  assert.deepEqual(calls, [
    ['send_home_safe', { p_request: requestId, p_recipients: [recipient, hidden], p_declared_at: declaredAt }],
    ['home_safe_receipt', { p_request: requestId }],
  ]);
  await assert.rejects(api.sendHomeSafe({ ...intent, recipientIds: ['demo-id'] }), { kind: 'invalid' });
  await assert.rejects(api.checkHomeSafe('bad'), { kind: 'invalid' });
  assert.equal(calls.length, 2);
});

test('send rejects a valid-looking receipt for a different tuple', async () => {
  for (const data of [
    null, { ...raw, declared_at: recordedAt }, { ...raw, total: 1, items: [saved] },
    { ...raw, items: [{ ...saved, recipient_id: requestId }, unavailable] },
    { ...raw, items: [unavailable, saved] },
  ]) {
    const api = createHomeSafeApi(async () => ({ data, error: null }));
    await assert.rejects(api.sendHomeSafe(intent), uncertain);
  }
});

test('only exact recognised SQL refusals are definitive', async () => {
  const cases = [
    { code: 'P0001', message: 'Choose Whole club or Family chat once each.', kind: 'invalid' },
    { code: 'P0001', message: 'That chat is unavailable. Review where you’re sending.', kind: 'changed' },
    { code: 'P0001', message: 'Choose 1 to 5 members.', kind: 'invalid' },
    { code: 'P0001', message: 'This check-in is too old to send. Check your chats before starting again.', kind: 'invalid' },
    { code: 'P0001', message: 'Agree to the club rules for chats and posts first.', kind: 'invalid' },
    { code: 'P0001', message: 'Your recipients changed. Review who you’re messaging.', kind: 'changed' },
    { code: 'P0001', message: 'This check-in request was already used for different details.', kind: 'conflict' },
    { code: 'P0001', message: 'Your account or access changed.', kind: 'account_changed' },
    { code: 'P0001', message: 'Sign in first.', kind: 'account_changed' },
    { code: 'P0001', message: 'Unexpected private details', kind: 'uncertain' },
    { code: 'P0001', message: 'Choose 1 to 5 members. extra', kind: 'uncertain' },
    { code: '23505', message: 'duplicate internal key', kind: 'uncertain' },
    { code: 'PGRST202', message: 'method absent', kind: 'uncertain' },
    { code: 'XX000', message: 'Choose 1 to 5 members.', kind: 'uncertain' },
  ];
  for (const { code, message, kind } of cases) {
    const api = createHomeSafeApi(async () => ({ data: raw, error: { code, message } }));
    await assert.rejects(api.sendHomeSafe(intent), kind === 'uncertain' ? uncertain : { kind });
  }
  const api = createHomeSafeApi(async () => { throw new Error('offline'); });
  await assert.rejects(api.checkHomeSafe(requestId), uncertain);
});
