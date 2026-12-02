import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatMemberIdentity, chatMemberName, chatMemberTagNames } from './chatMemberIdentity';
import { tagParts } from './chatTags';
import { authorPageLabel, authorSpoken } from './home';
import type { Member } from './types';

test('road names supply both the visible chat name and initials', () => {
  assert.deepEqual(chatMemberIdentity({ roadName: 'Dysco', fullName: 'Chris Dyson' }), { name: 'Dysco', initials: 'DY' });
  assert.deepEqual(chatMemberIdentity({ roadName: 'el jefe', fullName: 'Jeff Ostler' }), { name: 'el jefe', initials: 'EJ' });
});

test('missing and blank road names use the full real name consistently', () => {
  for (const roadName of [null, '', ' \t\n ']) {
    const member = { roadName, fullName: '  Jeff   Ostler  ' };
    assert.deepEqual(chatMemberIdentity(member), { name: 'Jeff Ostler', initials: 'JO' });
    assert.equal(chatMemberName(member), 'Jeff Ostler');
  }
});

test('trimmed road names and three-part names use first and last initials', () => {
  assert.deepEqual(chatMemberIdentity({ roadName: '  Big \t Bad   Wolf ', fullName: 'Someone Else' }), { name: 'Big Bad Wolf', initials: 'BW' });
  assert.deepEqual(chatMemberIdentity({ roadName: null, fullName: 'mary ann smith' }), { name: 'mary ann smith', initials: 'MS' });
});

test('one-word names keep two uppercase characters, or the one available character', () => {
  assert.deepEqual(chatMemberIdentity({ roadName: '  rusty  ', fullName: 'Other Name' }), { name: 'rusty', initials: 'RU' });
  assert.deepEqual(chatMemberIdentity({ roadName: null, fullName: 'a' }), { name: 'a', initials: 'A' });
  assert.deepEqual(chatMemberIdentity({ roadName: 'él jefe', fullName: 'Other Name' }), { name: 'él jefe', initials: 'ÉJ' });
  assert.deepEqual(chatMemberIdentity({ roadName: '𐐨a', fullName: 'Other Name' }), { name: '𐐨a', initials: '𐐀A' });
});

test('missing identity remains an unknown member', () => {
  assert.deepEqual(chatMemberIdentity(), { name: 'A former member', initials: '?' });
  assert.deepEqual(chatMemberIdentity({ roadName: ' ', fullName: ' ' }), { name: 'A former member', initials: '?' });
});

test('published first-name mentions and new full-name mentions remain recognised', () => {
  const member = { roadName: null, fullName: 'Jeff Ostler' };
  const names = chatMemberTagNames(member);
  assert.deepEqual(names, ['Jeff Ostler', 'Jeff']);
  assert.deepEqual(tagParts('Hi @Jeff, and @Jeff Ostler.', names).filter((part) => part.tag).map((part) => part.tag), ['Jeff', 'Jeff Ostler']);
  assert.deepEqual(chatMemberTagNames({ roadName: 'Dysco', fullName: 'Chris Dyson' }), ['Dysco']);
  assert.deepEqual(chatMemberTagNames(), []);
});

test('author accessibility keeps defaults but accepts the normalized chat name', () => {
  const member = { id: 'member', roadName: null, fullName: 'Jeff Ostler', status: 'full' } as Member;
  const data = { positions: [], chapters: [] };
  assert.equal(authorPageLabel(member, data), 'Jeff’s page');
  assert.equal(authorSpoken(member, data), 'Jeff, Full member');
  assert.equal(authorPageLabel(member, data, chatMemberName(member)), 'Jeff Ostler’s page');
  assert.equal(authorSpoken(member, data, chatMemberName(member)), 'Jeff Ostler, Full member');
});
