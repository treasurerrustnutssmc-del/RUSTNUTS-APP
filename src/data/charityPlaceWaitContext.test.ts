import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, useContext } from 'react';
import { createRequire } from 'node:module';
import { CharityPlaceWaitContext, useCharityPlaceWait } from './charityPlaceWaitContext';

const { renderToString } = createRequire(import.meta.url)('react-dom/server');
test('the authenticated hook requires a mounted waiting-list provider', () => {
  function Consumer() {
    useCharityPlaceWait();
    return null;
  }
  assert.throws(() => renderToString(createElement(Consumer)), /waiting-list provider missing/);
  function Empty() {
    assert.equal(useContext(CharityPlaceWaitContext), null);
    return null;
  }
  assert.equal(renderToString(createElement(Empty)), '');
});
