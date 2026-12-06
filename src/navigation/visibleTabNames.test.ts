import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visibleTabNames } from './visibleTabNames';

const board = ['Home', 'Chats', 'Rides', 'Members', 'Board', 'Shop', 'Me'];
const family = ['Home', 'Chats', 'Rides', 'Me'];

test('keep 13-point labels on wide tabs and offer Sections when Members cannot fit', () => {
  const member = board.filter(name => name !== 'Board');
  for (const width of [348, 390, 406]) {
    assert.deepEqual(visibleTabNames(width, 1, member, 'Home'), ['Home', 'Chats', 'Rides']);
    assert.deepEqual(visibleTabNames(width, 1, board, 'Home'), ['Home', 'Chats', 'Rides']);
  }
  assert.equal(visibleTabNames(390, 1, family, 'Home'), null);
  assert.equal(visibleTabNames(550, 1, board, 'Home'), null);
  assert.equal(visibleTabNames(550, 1.1, board, 'Home')?.includes('Home'), true);
  assert.equal(visibleTabNames(768, 1.1, board, 'Home'), null);
  assert.equal(visibleTabNames(768, 1, member, 'Home'), null);
});

test('the active destination stays visible and enlarged labels get more space', () => {
  assert.deepEqual(visibleTabNames(390, 1, board, 'Board'), ['Home', 'Chats', 'Board']);
  assert.deepEqual(visibleTabNames(390, 2, board, 'Board'), ['Board']);
  assert.deepEqual(visibleTabNames(320, 3, family, 'Me'), ['Me']);
  assert.deepEqual(visibleTabNames(740, 1.3, family, 'Me'), ['Home', 'Chats', 'Me']);
});

test('shortcuts are drawn only from registered routes', () => {
  assert.deepEqual(visibleTabNames(320, 1.2, ['Home', 'Me'], 'Home'), ['Home']);
  assert.deepEqual(visibleTabNames(1024, 1.2, ['Home', 'Me'], 'Me'), ['Home', 'Me']);
});
