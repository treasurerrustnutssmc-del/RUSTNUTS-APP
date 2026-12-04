import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import vectors from '../../supabase/tests/savedCollectionCommandVectors.json';
import {
  classifySavedCollectionFailure,
  cleanCollectionName,
  compareSavedCollections,
  decodeSavedCollectionReply,
  encodeSavedCollectionCommand,
  type SavedCollectionRefusalCode,
} from './savedCollections';

const create = vectors.valid[0].input;
const add = vectors.valid[2].input;
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

test('names trim ECMAScript whitespace and count Unicode code points', () => {
  assert.equal(cleanCollectionName('  Sunday ride  '), 'Sunday ride');
  assert.equal(cleanCollectionName('\ufeff\u1680\tSunday ride\u00a0\u2029'), 'Sunday ride');
  assert.equal(cleanCollectionName(' ' + '🏍'.repeat(60) + ' '), '🏍'.repeat(60));
  assert.equal(cleanCollectionName(' e\u0301 '), 'e\u0301');
  for (const name of ['', ' \t\n', 'A\nB', 'A\u2028B', 'A\u2029B', 'A\u0085B', 'A\u007fB', '\0A', '🏍'.repeat(61)]) {
    assert.throws(() => cleanCollectionName(name), { message: 'D08_NAME' });
  }
  assert.throws(() => cleanCollectionName('A\ud800'), { message: 'D08_BAD_COMMAND' });
});

test('collection sorting compares scalar values and then IDs', () => {
  const sorted = ['🏍', '\uffff', 'ä', 'road', 'Road', 'Ro', 'Road'].map((name, position) => ({
    name, revision: 1, id: position === 6 ? '0' : String(position),
  })).sort(compareSavedCollections);
  assert.deepEqual(sorted.map(({ id, name }) => [id, name]), [
    ['5', 'Ro'], ['0', 'Road'], ['4', 'Road'], ['3', 'road'], ['2', 'ä'], ['1', '\uffff'], ['0', '🏍'],
  ]);
});

for (const { label, input, preimage, sha256 } of vectors.valid) {
  test(label + ' uses the frozen framed UTF-8 bytes across both modes and JSON key orders', () => {
    const reordered = Object.fromEntries(Object.entries(input).reverse());
    if (input.ref) reordered.ref = { targetId: input.ref.targetId, kind: input.ref.kind };
    for (const mode of ['live', 'demo'] as const) {
      for (const raw of [input, reordered]) {
        const encoded = encodeSavedCollectionCommand(raw, mode);
        assert.deepEqual(encoded.command, input);
        assert.deepEqual(Buffer.from(encoded.bytes), Buffer.from(preimage, 'utf8'));
        assert.equal(digest(encoded.bytes), sha256);
      }
    }
  });
}

test('Create trims without escaping or normalizing astral text, quotes and backslashes', () => {
  const { command, bytes } = encodeSavedCollectionCommand({ ...create, name: ' \t' + create.name + '\u3000' }, 'live');
  assert.deepEqual(command, create);
  assert.equal(digest(bytes), vectors.valid[0].sha256);
});

test('demo preserves exact opaque fixture IDs and live uses UUIDs for targets', () => {
  for (const targetId of ['m-spanner', 'route-1', '  🏍,\n', ' ']) {
    const raw = { ...add, ref: { kind: 'message', targetId } };
    assert.deepEqual(encodeSavedCollectionCommand(raw, 'demo').command, raw);
    assert.throws(() => encodeSavedCollectionCommand(raw, 'live'), { message: 'D08_BAD_COMMAND' });
  }
});

test('wire revisions accept the int32 maximum as ASCII decimal', () => {
  const { bytes } = encodeSavedCollectionCommand({ ...add, expectedRevision: 2_147_483_647 }, 'live');
  assert.match(Buffer.from(bytes).toString('utf8'), /,10:2147483647,5:route,/);
  for (const expectedRevision of [NaN, Infinity, -1]) {
    assert.throws(() => encodeSavedCollectionCommand({ ...add, expectedRevision }, 'demo'), { message: 'D08_BAD_COMMAND' });
  }
});

test('strict variants reject inherited required keys and extra symbol or hidden keys', () => {
  const { name, ...rest } = create;
  for (const raw of [Object.assign(Object.create({ name }), rest),
    { ...create, [Symbol('extra')]: true }, Object.defineProperty({ ...create }, 'extra', { value: true })]) {
    assert.throws(() => encodeSavedCollectionCommand(raw, 'demo'), { message: 'D08_BAD_COMMAND' });
  }
});

for (const { label, input, code, modes } of vectors.invalid) {
  test('wire rejection for ' + label, () => {
    for (const mode of ['live', 'demo'] as const) {
      if (modes.includes(mode)) {
        assert.throws(() => encodeSavedCollectionCommand(input, mode), { code: 'P0001', message: code });
      }
    }
  });
}

for (const { label, input, attempt, reply, outcome } of vectors.correlation) {
  test('reply correlation for ' + label, () => {
    const { command } = encodeSavedCollectionCommand(input, 'live');
    assert.deepEqual(
      decodeSavedCollectionReply(reply, command, attempt as 'apply' | 'check'),
      outcome === null ? null : { requestId: command.requestId, collectionId: command.collectionId, outcome },
    );
  });
}

test('only the nine exact SQLSTATE and message pairs prove a first refusal', () => {
  const codes: SavedCollectionRefusalCode[] = [
    'D08_BAD_COMMAND', 'D08_ACCOUNT', 'D08_NAME', 'D08_NAME_TAKEN', 'D08_NO_COLLECTION',
    'D08_STALE', 'D08_NO_ITEM', 'D08_KEY_REUSED', 'D08_REV_LIMIT',
  ];
  for (const code of codes) {
    const raw = { code: 'P0001', message: code };
    assert.deepEqual(classifySavedCollectionFailure('first', raw), { kind: 'first-refusal', code });
    assert.deepEqual(classifySavedCollectionFailure('check', raw), { kind: 'inconclusive', code });
    assert.deepEqual(classifySavedCollectionFailure('retry', raw), { kind: 'inconclusive', code });
  }
  for (const raw of [
    null, { code: 'P0001', message: 'D08_ACCOUNT\n' }, { code: 'P0001', message: 'd08_account' },
    { code: 'P0001', message: 'D08_UNKNOWN' }, { code: '42501', message: 'D08_ACCOUNT' },
    { code: 500, message: 'Bad gateway' }, { message: 'D08_ACCOUNT' },
  ]) {
    assert.deepEqual(classifySavedCollectionFailure('first', raw), { kind: 'inconclusive' });
  }
});
