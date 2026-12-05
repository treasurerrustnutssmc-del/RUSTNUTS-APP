// Lane E: ride comms. Holds a ride's voice call for the whole app, so it carries on while the rider
// moves between screens, the screen is off, or they're on another app. One big Connect, one big
// Disconnect, mute on screen or from the headset button. The demo (and the web, which can't do a
// call) shows a made-up room so the screen can be seen; on a phone the demo also plays sample
// audio, so App Review hears that comms makes sound.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { NativeModules, Platform } from 'react-native';
import { displayName } from '../domain/profile';
import { DEFAULT_RIDE_VOICE_VOLUME, parseRideVoiceVolume, rideCommsAudioPolicy, shouldHangUp, VOICE_MSG, type RideVoiceAudioMode, type RideVoiceVolume, type VoiceParticipant, type VoiceState } from '../domain/rideVoice';
import { demoCallAudioMode } from '../domain/rideVoiceDemo';
import { DEFAULT_NOISE_FILTER, parseNoiseFilter, type NoiseFilter } from '../domain/voiceGate';
import { useClub } from './ClubStore';
import { rideCommsNative } from './rideCommsNative';
import type { Call } from './rideVoiceLive';
import { supabase } from './supabase';
// Ride comms bubbles: the club hears who's on each ride's comms.
import { sayOnComms } from './commsBubblesData';

export interface RideVoiceValue {
  /** 'live' on a phone build with LiveKit, 'demo' in the demo, otherwise why it can't work here. */
  mode: 'live' | 'demo' | 'phoneOnly' | 'updateApp';
  state: VoiceState;
  rideId: string | null;
  people: VoiceParticipant[];
  muted: boolean;
  error: string | null;
  connect: (rideId: string) => Promise<void>;
  disconnect: () => Promise<void>;
  setMuted: (muted: boolean) => Promise<void>;
  /** The road noise filter (the voice gate), remembered on this phone. */
  noiseFilter: NoiseFilter;
  setNoiseFilter: (filter: NoiseFilter) => void;
  canSetVoiceVolume: boolean;
  voiceVolume: RideVoiceVolume;
  setVoiceVolume: (volume: RideVoiceVolume) => void;
  canMixMusic: boolean;
  audioMode: RideVoiceAudioMode;
  setAudioMode: (mode: RideVoiceAudioMode) => void;
}

const NOISE_FILTER_KEY = 'rideComms:noiseFilter';
const VOICE_VOLUME_KEY = 'rideComms:voiceVolume';

const RideVoiceContext = createContext<RideVoiceValue | null>(null);

export function useRideVoice(): RideVoiceValue {
  const value = useContext(RideVoiceContext);
  if (!value) throw new Error('useRideVoice needs a RideVoiceProvider above it.');
  return value;
}

const hasLiveKit = () => !!NativeModules.LivekitReactNativeModule && !!NativeModules.WebRTCModule;

async function fetchToken(rideId: string): Promise<{ url: string; token: string }> {
  const { data, error } = await supabase().functions.invoke('ride-voice-token', { body: { rideId } });
  if (error) {
    // The function's own words (not allowed yet, not switched on) are in the answer's body; the
    // gateway's (an expired sign-in) are under `message`.
    const said = (await (error as { context?: Response }).context?.json?.().catch(() => null)) as { error?: string; message?: string } | null;
    throw new Error(said?.error ?? said?.message ?? 'No connection. Check your signal and try again.');
  }
  return data as { url: string; token: string };
}

const micRefused = (e: unknown) => /NotAllowed|permission/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`);

/** The web's demo call: nothing to hear, nothing to let go of. */
const silentDemoCall: Call = { setMuted: async () => undefined, hangUp: async () => undefined };

/** The phone's demo call: the bundled engine-and-radio clip on a loop, set up to keep going behind
 *  a locked screen. Hanging up stops it, frees the player and gives the background back. */
async function startDemoCall(): Promise<Call> {
  await setAudioModeAsync(demoCallAudioMode('connect'));
  let player: AudioPlayer | null = null;
  const hangUp = async () => {
    try {
      player?.pause();
      player?.remove();
    } catch {
      // Already gone.
    }
    player = null;
    await setAudioModeAsync(demoCallAudioMode('disconnect')).catch(() => undefined);
  };
  try {
    player = createAudioPlayer(require('../../assets/sounds/demo_ride_comms.wav'));
    player.loop = true;
    player.play();
  } catch (e) {
    await hangUp();
    throw e;
  }
  return {
    // Mute only turns your own mic off, so the room stays audible; it's ducked so the tap is felt.
    setMuted: async (muted) => {
      if (player) player.volume = muted ? 0.35 : 1;
    },
    hangUp,
  };
}

export function RideVoiceProvider({ children }: { children: React.ReactNode }) {
  const { isDemo, me, data } = useClub();
  const mode: RideVoiceValue['mode'] = isDemo ? 'demo' : Platform.OS === 'web' ? 'phoneOnly' : hasLiveKit() ? 'live' : 'updateApp';
  const canSetVoiceVolume = mode === 'live' && typeof NativeModules.WebRTCModule?.mediaStreamTrackSetVolume === 'function';
  const canMixMusic = mode === 'demo' || (mode === 'live' &&
    (Platform.OS === 'ios' || typeof rideCommsNative?.startWithMusic === 'function'));
  const [audioMode, setAudioModeState] = useState<RideVoiceAudioMode>('comms');
  const audioModeNow = useRef<RideVoiceAudioMode>('comms');
  const [state, setState] = useState<VoiceState>('idle');
  const [rideId, setRideId] = useState<string | null>(null);
  const [people, setPeople] = useState<VoiceParticipant[]>([]);
  const [muted, setMutedState] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noiseFilter, setNoiseFilterState] = useState<NoiseFilter>(DEFAULT_NOISE_FILTER);
  const noiseFilterNow = useRef<NoiseFilter>(DEFAULT_NOISE_FILTER);
  const noiseFilterChosen = useRef(false); // a tap before the saved choice loads wins
  const [voiceVolume, setVoiceVolumeState] = useState<RideVoiceVolume>(DEFAULT_RIDE_VOICE_VOLUME);
  const voiceVolumeNow = useRef<RideVoiceVolume>(DEFAULT_RIDE_VOICE_VOLUME);
  const voiceVolumeChosen = useRef(false);
  const call = useRef<Call | null>(null);
  const busy = useRef(false); // two quick taps on Connect make one call
  const ending = useRef<Promise<void> | null>(null);
  const mutedNow = useRef(false);
  const muteRequest = useRef(0);
  // Bumped by every disconnect: a connect that finishes after one hangs straight up again.
  const generation = useRef(0);
  // A cancelled connect still finishing; the next one waits for it, so its hang-up can't cut the new call's audio.
  const settling = useRef<Promise<void> | null>(null);
  // The ride the club's been told this phone is on (live calls only), so leaving tells it too.
  const toldOnAir = useRef<string | null>(null);
  const tellLeft = () => {
    if (toldOnAir.current) sayOnComms(toldOnAir.current, false);
    toldOnAir.current = null;
  };

  const endNative = () => {
    try {
      rideCommsNative?.stop();
    } catch {
      // An older build without it.
    }
  };

  const disconnect = useCallback(async () => {
    generation.current += 1;
    busy.current = false;
    const c = call.current;
    call.current = null;
    endNative();
    tellLeft();
    setState('idle');
    setRideId(null);
    setPeople([]);
    setMutedState(false);
    mutedNow.current = false;
    if (c) {
      const closing = c.hangUp();
      ending.current = closing;
      try {
        await closing;
      } finally {
        if (ending.current === closing) ending.current = null;
      }
    }
  }, []);

  const setAudioMode = useCallback((next: RideVoiceAudioMode) => {
    if (!canMixMusic || busy.current || call.current) return;
    audioModeNow.current = next;
    setAudioModeState(next);
  }, [canMixMusic]);

  const setMuted = useCallback(
    async (next: boolean) => {
      const activeCall = call.current;
      if (mode !== 'demo' && !activeCall) return;
      const request = ++muteRequest.current;
      mutedNow.current = next;
      setMutedState(next);
      if (mode === 'demo') {
        setPeople((ps) => ps.map((p) => (p.id === me?.id ? { ...p, muted: next, speaking: false } : p)));
        await call.current?.setMuted(next).catch(() => undefined);
        return;
      }
      try {
        await activeCall?.setMuted(next);
      } catch (e) {
        if (call.current !== activeCall || muteRequest.current !== request) return;
        // Shows what the mic is really doing.
        mutedNow.current = !next;
        setMutedState(!next);
        setError((e as Error).message);
      }
    },
    [mode, me?.id],
  );

  // The filter is the phone's, not the member's: it's about this rider's helmet and mic.
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(NOISE_FILTER_KEY)
      .then((raw) => {
        if (!live || raw === null || noiseFilterChosen.current) return;
        noiseFilterNow.current = parseNoiseFilter(raw);
        setNoiseFilterState(noiseFilterNow.current);
        call.current?.setNoiseFilter?.(noiseFilterNow.current);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const setNoiseFilter = useCallback((next: NoiseFilter) => {
    noiseFilterChosen.current = true;
    noiseFilterNow.current = next;
    setNoiseFilterState(next);
    call.current?.setNoiseFilter?.(next);
    AsyncStorage.setItem(NOISE_FILTER_KEY, next).catch(() => undefined);
  }, []);

  // Like the noise filter, the gain belongs to this phone and helmet.
  useEffect(() => {
    if (!canSetVoiceVolume) return;
    let live = true;
    AsyncStorage.getItem(VOICE_VOLUME_KEY)
      .then((raw) => {
        if (!live || voiceVolumeChosen.current) return;
        const saved = parseRideVoiceVolume(raw);
        voiceVolumeNow.current = saved;
        setVoiceVolumeState(saved);
        call.current?.setVoiceVolume?.(saved);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [canSetVoiceVolume]);

  const setVoiceVolume = useCallback((next: RideVoiceVolume) => {
    voiceVolumeChosen.current = true;
    voiceVolumeNow.current = next;
    setVoiceVolumeState(next);
    call.current?.setVoiceVolume?.(next);
    AsyncStorage.setItem(VOICE_VOLUME_KEY, next).catch(() => undefined);
  }, []);

  const attempt = useCallback(
    async (id: string) => {
      if (busy.current || call.current) return;
      const previousCall = ending.current ?? settling.current;
      if (previousCall) {
        const before = generation.current;
        busy.current = true;
        setRideId(id);
        setState('connecting');
        await previousCall;
        if (generation.current !== before) return; // cancelled while waiting
        busy.current = false;
      }
      setError(null);
      if (mode === 'phoneOnly' || mode === 'updateApp') {
        setError(mode === 'phoneOnly' ? VOICE_MSG.phoneOnly : VOICE_MSG.updateApp);
        return;
      }
      busy.current = true;
      const mine = ++generation.current;
      const selectedAudioMode = canMixMusic ? audioModeNow.current : 'comms';
      const cancelled = () => generation.current !== mine;
      setRideId(id);
      setState('connecting');
      try {
        if (mode === 'demo') {
          await new Promise((r) => setTimeout(r, 600));
          if (cancelled()) return;
          const others = data.members.filter((m) => m.id !== me?.id && m.approval === 'approved').slice(0, 3);
          setPeople([
            ...(me ? [{ id: me.id, name: displayName(me), speaking: false, muted: false }] : []),
            ...others.map((m, i) => ({ id: m.id, name: displayName(m), speaking: i === 0, muted: i === 2 })),
          ]);
          // The web can't play behind a locked screen anyway, so it stays silent; a phone plays the clip.
          const demo = Platform.OS === 'web' ? silentDemoCall : await startDemoCall();
          if (cancelled()) {
            await demo.hangUp();
            return;
          }
          call.current = demo;
        } else {
          const { joinCall, prepareMic } = require('./rideVoiceLive') as typeof import('./rideVoiceLive'); // eslint-disable-line @typescript-eslint/no-require-imports
          // The mic and the screen-off service first, while the rider's still looking at the phone.
          await prepareMic(selectedAudioMode);
          if (cancelled()) return;
          if (rideCommsAudioPolicy(selectedAudioMode).headsetButtonMutes) {
            let started = true;
            try {
              started = rideCommsNative?.start('Ride comms is on') ?? true;
            } catch {
              // An older build can still join without headset-button mute.
            }
            if (!started && Platform.OS === 'android') setError(VOICE_MSG.screenOff);
          } else if (Platform.OS === 'android' && !rideCommsNative?.startWithMusic?.('Ride comms is on')) {
            throw new Error(VOICE_MSG.musicScreenOff);
          }
          const { url, token } = await fetchToken(id);
          if (cancelled()) return;
          const joined = await joinCall(url, token, {
            onState: (s) => {
              if (cancelled()) return;
              setState(s);
              if (s === 'failed') {
                call.current = null;
                endNative();
                tellLeft();
              }
            },
            onPeople: (ps) => !cancelled() && setPeople(ps),
          }, {
            noiseFilter: noiseFilterNow.current,
            voiceVolume: voiceVolumeNow.current,
            audioMode: selectedAudioMode,
            initiallyMuted: mutedNow.current,
          });
          if (cancelled()) {
            await joined.hangUp();
            return;
          }
          call.current = joined;
          toldOnAir.current = id;
          sayOnComms(id, true);
          // A choice made while it was connecting.
          joined.setNoiseFilter?.(noiseFilterNow.current);
          joined.setVoiceVolume?.(voiceVolumeNow.current);
        }
        setState('connected');
      } catch (e) {
        if (cancelled()) return;
        endNative();
        setState('idle');
        setRideId(null);
        setError(micRefused(e) ? VOICE_MSG.micDenied : (e as Error).message);
      } finally {
        if (!cancelled()) busy.current = false;
      }
    },
    [mode, data.members, me, canMixMusic],
  );

  const connect = useCallback(
    async (id: string) => {
      if (busy.current || call.current) return;
      const run = attempt(id);
      // Remembered while running; if it's cancelled, the next connect waits for it to wind down.
      const tracked = run.finally(() => {
        if (settling.current === tracked) settling.current = null;
      });
      settling.current = tracked;
      await run;
    },
    [attempt],
  );

  // The headset's play/pause button mutes and unmutes.
  useEffect(() => {
    if ((state !== 'connected' && state !== 'reconnecting') || !rideCommsNative ||
      !rideCommsAudioPolicy(audioMode).headsetButtonMutes) return;
    const sub = rideCommsNative.addListener('onHeadsetToggle', () => void setMuted(!mutedNow.current));
    return () => sub.remove();
  }, [audioMode, state, setMuted]);

  // Still on: tell the club each minute, so the bubbles' counts hold even if a sweep is missed.
  useEffect(() => {
    if (mode !== 'live' || state !== 'connected' || !rideId) return;
    const timer = setInterval(() => sayOnComms(rideId, true), 60_000);
    return () => clearInterval(timer);
  }, [mode, state, rideId]);

  // Ends itself when the ride's live window closes, the ride's called off, or the rider signs out.
  const ride = rideId ? data.rides.find((r) => r.id === rideId) : undefined;
  useEffect(() => {
    if (!rideId) return;
    const check = () => {
      if (!me || shouldHangUp(ride, new Date().toISOString())) void disconnect();
    };
    check();
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [rideId, ride, me, disconnect]);

  // If the provider goes (the app reloads), the call goes with it.
  useEffect(
    () => () => {
      generation.current += 1;
      void call.current?.hangUp();
      call.current = null;
      endNative();
      tellLeft();
    },
    [],
  );

  const value = useMemo(
    () => ({ mode, state, rideId, people, muted, error, connect, disconnect, setMuted, noiseFilter, setNoiseFilter, canSetVoiceVolume, voiceVolume, setVoiceVolume, canMixMusic, audioMode, setAudioMode }),
    [mode, state, rideId, people, muted, error, connect, disconnect, setMuted, noiseFilter, setNoiseFilter, canSetVoiceVolume, voiceVolume, setVoiceVolume, canMixMusic, audioMode, setAudioMode],
  );
  return <RideVoiceContext.Provider value={value}>{children}</RideVoiceContext.Provider>;
}
