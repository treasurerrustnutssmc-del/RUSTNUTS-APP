import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RemoteAudioTrack, Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrackPublication } from 'livekit-client';
import type { AppStateStatus } from 'react-native';
import { parseRideVoiceVolume } from '../domain/rideVoice';
import { followRideVoiceVolume } from './rideVoiceVolume';

function callFixture() {
  const room = new Room();
  const publications = new Map<string, RemoteTrackPublication>();
  const rider = { audioTrackPublications: publications } as RemoteParticipant;
  let onStateChange: ((state: AppStateStatus) => void) | undefined;
  const appState = {
    addEventListener: (_event: 'change', listener: (state: AppStateStatus) => void) => {
      onStateChange = listener;
      return { remove: () => { onStateChange = undefined; } };
    },
  };
  room.remoteParticipants.set('rider', rider);
  return {
    room,
    rider,
    appState,
    resume: () => onStateChange?.('active'),
    addTrack(id: string, source = Track.Source.Microphone, setGain?: (gain: number) => void) {
      const gains: number[] = [];
      const track = new RemoteAudioTrack({ id } as MediaStreamTrack, id, {} as RTCRtpReceiver);
      track.setVolume = setGain ?? ((gain) => gains.push(gain));
      const publication = { source, audioTrack: track } as RemoteTrackPublication;
      publications.set(id, publication);
      return {
        gains,
        subscribe: () => room.emit(RoomEvent.TrackSubscribed, track, publication, rider),
        unmute: () => room.emit(RoomEvent.TrackUnmuted, publication, rider),
      };
    },
  };
}

test('missing or invalid phone preferences use Standard', () => {
  for (const value of [null, '10', 'off', 'media']) assert.equal(parseRideVoiceVolume(value), 'standard');
  assert.equal(parseRideVoiceVolume('boost'), 'boost');
});

test('switching between Standard and Boost sets only remote microphone playback', () => {
  const call = callFixture();
  const voice = call.addTrack('mic');
  const media = call.addTrack('share', Track.Source.ScreenShareAudio);
  const playback = followRideVoiceVolume(call.room, call.appState, 'standard');
  playback.setVolume('boost');
  playback.setVolume('standard');
  media.subscribe();
  assert.deepEqual(voice.gains, [1, 1.5, 1]);
  assert.deepEqual(media.gains, []);
  playback.stop();
});

test('new and reattached remote tracks use the current boost and local mute leaves playback alone', () => {
  const call = callFixture();
  const playback = followRideVoiceVolume(call.room, call.appState, 'boost');
  const first = call.addTrack('mic');
  first.subscribe();
  call.room.emit(RoomEvent.TrackMuted, {} as RemoteTrackPublication, call.room.localParticipant);
  assert.deepEqual(first.gains, [1.5]);
  const reattached = call.addTrack('mic');
  reattached.subscribe();
  reattached.unmute();
  assert.deepEqual(reattached.gains, [1.5, 1.5]);
  playback.stop();
});

test('a reconnect and foreground resume reapply boost, and hangup ends all updates', () => {
  const call = callFixture();
  const playback = followRideVoiceVolume(call.room, call.appState, 'boost');
  const voice = call.addTrack('mic');
  call.room.emit(RoomEvent.Reconnected);
  call.resume();
  assert.deepEqual(voice.gains, [1.5, 1.5]);
  playback.stop();
  voice.subscribe();
  voice.unmute();
  call.room.emit(RoomEvent.Reconnected);
  call.resume();
  playback.setVolume('standard');
  assert.deepEqual(voice.gains, [1.5, 1.5]);
});

test('gain errors are contained and another track keeps its selected gain', () => {
  const call = callFixture();
  call.addTrack('unavailable', Track.Source.Microphone, () => { throw new Error('track disappeared'); });
  const other = call.addTrack('mic');
  const playback = followRideVoiceVolume(call.room, call.appState, 'boost');
  playback.setVolume('standard');
  assert.deepEqual(other.gains, [1.5, 1]);
  playback.stop();
});
