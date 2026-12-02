import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('members can open Ride in together beside the ride location and time', () => {
  const detail = source('./rides.tsx').split('export function RideDetailScreen')[1];
  assert.match(detail, /isApprovedMember\(me\)[\s\S]{0,230}label="Ride in together"[\s\S]{0,220}navigation\.navigate\('RideInTogether', \{ rideId: ride\.id \}\)/);
  assert.ok(detail.indexOf('label="Ride in together"') < detail.indexOf('{ride.notes ?'));
});

test('the member stack registers a separate meet-up screen for each ride', () => {
  const nav = source('../navigation/RootNavigator.tsx');
  assert.equal(nav.match(/name="RideInTogether"/g)?.length, 1);
  assert.match(nav, /component=\{RideDetailScreen\}[^\n]*\n\s*<Stack.Screen name="RideInTogether" component=\{RideInTogetherScreen\}[^\n]*params\.rideId/);
  assert.match(source('../navigation/types.ts'), /RideInTogether: \{ rideId: string \}/);
});

test('ride actions and live comms occupy separate space on the ride and meet-up screens', () => {
  const comms = source('../ui/CommsBubbles.tsx');
  assert.match(comms, /reserveControls: route\?\.name === 'RideDetail' \|\| route\?\.name === 'RideInTogether'/);
  assert.match(comms, /reserved > 0[\s\S]{0,85}height: reserved/);
  assert.match(comms, /screen\.reserveControls \? usableHeight - reserved/);
  assert.match(comms, /scrollHeight === null \? pan\.panHandlers/);
});
