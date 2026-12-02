import assert from 'node:assert/strict';
import test from 'node:test';
import { createHomeSafeApi, homeSafeReceiptFromJson } from './homeSafeApi';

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
