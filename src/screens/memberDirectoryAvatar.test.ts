import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('the members directory and chapter roster use the same member avatar and colour as chat', () => {
  const source = readFileSync(new URL('./members.tsx', import.meta.url), 'utf8');
  const roster = source.split('function GroupedMembers(')[1].split(/\r?\n}/)[0];
  assert.match(roster, /avatar=\{<MemberAvatar member=\{m\} color=\{personColour\(m, data\)\} \/>\}/);
});
