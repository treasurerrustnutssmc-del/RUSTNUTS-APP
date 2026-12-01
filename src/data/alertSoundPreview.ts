// Plays an alert sound in the app, so a member hears it before picking it (Me › Notifications). The
// files are the ones the phone build bundles for notifications (app.json, expo-notifications "sounds").

import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import type { AlertSound } from '../domain/types';

const FILES: Record<Exclude<AlertSound, 'plain'>, number> = {
  harley: require('../../assets/sounds/v_twin_rev_2.wav'),
  sportbike: require('../../assets/sounds/sport_bike_rev_1.wav'),
  redline: require('../../assets/sounds/sport_bike_redline_1.wav'),
  flyby: require('../../assets/sounds/sport_bike_flyby_1.wav'),
  indian: require('../../assets/sounds/indian_rider_1.wav'),
};

let player: AudioPlayer | null = null;

/** Plays the sound once, stopping one already playing. The phone's own sound has nothing to play. */
export function playAlertSound(sound: AlertSound): void {
  if (sound === 'plain') return;
  // Heard with an iPhone's ringer switch off too, or the preview seems broken.
  setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  try {
    player?.remove();
    player = createAudioPlayer(FILES[sound]);
    player.play();
  } catch {
    // No sound (the web preview without a tap yet, or audio busy): nothing to show.
  }
}
