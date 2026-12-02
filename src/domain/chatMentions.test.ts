import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatMentionParts, chatMentionTargets, type ChatMentionMember } from './chatMentions';

const smith = { id: 'smith', fullName: 'John Smith', roadName: null };
const brown = { id: 'brown', fullName: 'John Brown', roadName: null };
const roadJohn = { id: 'road', fullName: 'Jack Jones', roadName: 'John' };
const targets = (body: string, members: ChatMentionMember[] = [smith, brown]) => [...chatMentionTargets(body, members)].sort();

test('explicit full names beat shorter legacy aliases while bare aliases retain both members', () => {
  assert.deepEqual(targets('@John Smith'), ['smith']);
  assert.deepEqual(targets('@John'), ['brown', 'smith']);
  assert.deepEqual(targets('@John Smith and @John'), ['brown', 'smith']);
});

test('current identity wins equal-length legacy collisions, after longest-match selection', () => {
  const members = [smith, brown, roadJohn];
  assert.deepEqual(targets('@John', members), ['road']);
  assert.deepEqual(targets('@John Smith', members), ['smith']);
  assert.deepEqual(targets('@John Smith and @John', members), ['road', 'smith']);
  const parts = chatMentionParts('@John and @John Smith', members).filter((part) => part.tag);
  assert.deepEqual(parts.map((part) => part.memberIds), [['road'], ['smith']]);
});

test('current names normalize whitespace and blank road names while retaining published aliases', () => {
  const members = [
    { id: 'big', fullName: 'Bill Wolf', roadName: ' \tBig\u00a0  Wolf\ufeff ' },
    { id: 'blank', fullName: '  Mary\t Ann   Smith ', roadName: '\t ' },
    { id: 'padded', fullName: 'Other Person', roadName: '  Tinman  ' },
  ];
  assert.deepEqual(targets('@Big Wolf, @Mary Ann Smith and @Tinman.', members), ['big', 'blank', 'padded']);
  assert.deepEqual(targets('@  Tinman  !', members), ['padded']);
});

test('punctuation, case, email and word boundaries retain the existing tag grammar', () => {
  assert.deepEqual(targets('(@jOhN sMiTh), @Johns; email@John Smith _@John Smith'), ['smith']);
  assert.deepEqual(targets('email@John Smith _@John Smith @Johns'), []);
  assert.deepEqual(chatMentionParts('Hi @everyone!', [smith]).filter((part) => part.tag).map((part) => part.everyone), [true]);
  assert.deepEqual(targets('@everyone'), []);
});

test('each occurrence advances past its full name and only eligible supplied members participate', () => {
  const embedded = { id: 'embedded', fullName: 'A Name', roadName: 'Big @John' };
  assert.deepEqual(targets('@Big @John', [smith, embedded]), ['embedded']);
  assert.deepEqual(targets('@John Smith', [brown]), ['brown']);
  assert.equal(chatMentionParts('no tag', []).map((part) => part.text).join(''), 'no tag');
});
