import { test } from 'node:test';
import assert from 'node:assert/strict';
import { participationLink, participationRideFromUrl } from './participationLinks';

test('a guest invitation identifies exactly one ride in the web app or native app', () => {
  assert.equal(participationRideFromUrl(participationLink('ride-2')), 'ride-2');
  assert.equal(participationRideFromUrl('rustnuts://open/?charity=ride-2'), 'ride-2');
  assert.equal(participationRideFromUrl('https://fake.example/?charity=ride-2'), null);
  assert.equal(participationRideFromUrl(participationLink('ride-2') + '&charity=other'), null);
  assert.equal(participationRideFromUrl(participationLink('ride-2').replace('ride-2', 'a%2Fb')), null);
});
