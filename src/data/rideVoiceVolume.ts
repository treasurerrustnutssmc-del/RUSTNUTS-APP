import { RemoteAudioTrack, RoomEvent, Track, type Room, type TrackPublication } from 'livekit-client';
import type { AppState } from 'react-native';
import type { RideVoiceVolume } from '../domain/rideVoice';

/** Applies listener-side gain to a room's remote microphone tracks for the life of the call. */
export function followRideVoiceVolume(room: Room, appState: Pick<typeof AppState, 'addEventListener'>, initial: RideVoiceVolume) {
  let volume = initial;
  let stopped = false;

  const apply = (track: Track | undefined, publication: TrackPublication) => {
    if (stopped || publication.source !== Track.Source.Microphone || !(track instanceof RemoteAudioTrack)) return;
    try {
      track.setVolume(volume === 'boost' ? 1.5 : 1);
    } catch {
      // The track can go away before the native bridge handles the change. Leave playback running.
    }
  };

  const applyPublication = (publication: TrackPublication) => apply(publication.audioTrack, publication);
  const refresh = () => {
    for (const rider of room.remoteParticipants.values()) {
      for (const publication of rider.audioTrackPublications.values()) applyPublication(publication);
    }
  };

  room
    .on(RoomEvent.TrackSubscribed, apply)
    .on(RoomEvent.TrackUnmuted, applyPublication)
    .on(RoomEvent.Reconnected, refresh);
  const appStateSubscription = appState.addEventListener('change', (state) => {
    if (state === 'active') refresh();
  });
  refresh();

  return {
    setVolume(next: RideVoiceVolume) {
      if (stopped || next === volume) return;
      volume = next;
      refresh();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      appStateSubscription.remove();
      room
        .off(RoomEvent.TrackSubscribed, apply)
        .off(RoomEvent.TrackUnmuted, applyPublication)
        .off(RoomEvent.Reconnected, refresh);
    },
  };
}
