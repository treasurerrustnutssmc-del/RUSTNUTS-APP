import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { findHandbookTopics, handbookTopics } from './tapHandbook';

test('the ride guide contains only the public ride workflow, including all three signers', () => {
  const pages = handbookTopics('charity');
  assert.deepEqual(pages.map(p => p.page), Array.from({ length: 14 }, (_, i) => i + 7));
  assert.ok(pages.find(p => p.page === 8)?.figures.some(f => f.steps.some(s => s.startsWith('5.'))));
  for (const page of [11, 14, 18]) assert.ok(pages.find(p => p.page === page)?.figures[0].steps.length);
});

test('member topics cover the whole handbook and preserve all numbered targets', () => {
  const pages = handbookTopics('member');
  assert.ok(pages.some(p => p.title === 'Chapter Treasurer'));
  assert.ok(pages.some(p => p.title === 'Read the handover'));
  assert.equal(pages.flatMap(p => p.figures.flatMap(f => f.steps)).length, 210);
  assert.equal(new Set(pages.map(p => p.page)).size, pages.length);
});

test('the full guide is registered only on family and approved member stacks', () => {
  const nav = readFileSync('src/navigation/RootNavigator.tsx', 'utf8');
  const family = nav.indexOf("level === 'family' ? (");
  const guest = nav.indexOf('<Stack.Screen name="GuestCharity"');
  const routes = [...nav.matchAll(/<Stack.Screen name="MemberHandbook(?:Topic)?"/g)];
  assert.equal(routes.length, 4);
  assert.ok(routes.every(match => match.index! > family && match.index! < guest));
  assert.match(nav.slice(guest), /name="CharityGuide"/);
});


test('search includes the wording beside each numbered arrow and respects the guide audience', () => {
  const results = findHandbookTopics('member', 'Electronic signature').map(topic => topic.page);
  assert.ok(results.includes(11) && results.includes(14));
  assert.deepEqual(findHandbookTopics('charity', 'Chapter Treasurer'), []);
});