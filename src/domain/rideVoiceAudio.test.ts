import assert from 'node:assert/strict';
import test from 'node:test';
import * as rideVoice from './rideVoice';

test('comms mode keeps the helmet button assigned to mute', () => {
  const policy = rideVoice.rideCommsAudioPolicy('comms');
  assert.deepEqual(policy.iosCategoryOptions, ['allowBluetooth', 'defaultToSpeaker']);
  assert.equal(policy.androidFocusMode, 'gain');
  assert.equal(policy.headsetButtonMutes, true);
});

test('music mode mixes with other apps without claiming their playback button', () => {
  const policy = rideVoice.rideCommsAudioPolicy('music');
  assert.deepEqual(policy.iosCategoryOptions, ['allowBluetooth', 'defaultToSpeaker', 'mixWithOthers']);
  assert.equal(policy.androidFocusMode, 'gainTransientMayDuck');
  assert.equal(policy.headsetButtonMutes, false);
});
