# Alert sound choice (1 Dec 2026)

Jeff: "I want to add some different sounds for alerts, we have my harley one .. I would like to add a
sports bike high pitch rev noise and ... the 'hey everybody' meme sound for Indian riders". He previewed
four clips and asked for all of them: three sports bike clips plus the meme.

Kind of work: bounded, but it crosses the app, the database, send-push and the native build.

## What members see

Me › Notifications: the "Harley rev" switch becomes **Alert sound**, a choice of six:

| value       | label            | file                     | Android channel suffix |
|-------------|------------------|--------------------------|------------------------|
| `harley`    | Harley           | `v_twin_rev_2.wav`       | `-rev2` (unchanged)    |
| `sportbike` | Sports bike rev  | `sport_bike_rev_1.wav`   | `-sport1`              |
| `redline`   | Redline          | `sport_bike_redline_1.wav` | `-redline1`          |
| `flyby`     | Flyby            | `sport_bike_flyby_1.wav` | `-flyby1`              |
| `indian`    | Indian rider     | `indian_rider_1.wav`     | `-indian1`             |
| `plain`     | Phone's own      | `default`                | none                   |

A Play button under the choice plays the picked sound on the phone, so members can hear it first.
Live ride alerts and tags keep their own alarm whatever is picked (unchanged).

## Indian riders (Jeff, 2 Dec 2026)

"make the indian alert the default for anyone who puts in the app they ride an indian .. of course let
them change it later". A member who hasn't picked a sound (null) gets `indian` when any of their bikes'
make starts with "Indian" (any case, trimmed), else `harley`. Picking any sound, the Harley included,
overrides it for good. The app (`alertSoundFor`) and the club (`private.alert_sound_for`) decide alike;
the screen says "Picked for you because you ride an Indian".

## Data

- `notification_prefs.alert_sound text null` (check: one of the six). Null means no pick: rev_sound
  false → plain, else indian for Indian riders, else harley.
- `save_notification_prefs` gets an eight-argument version (`p_alert_sound text`). It also writes
  `rev_sound = (p_alert_sound <> 'plain')` so older builds read something sensible.
- Older builds' Harley switch (the four- to seven-argument versions) keeps working through a trigger:
  switching the rev off sets `plain`; switching it on keeps a bike pick, or goes back to no pick.
- `push_take` adds `'sound'` (the resolved choice) beside `'rev'` (kept for the running send-push).
- The app falls back to the seven-argument save (mapping the choice to the rev switch) until the SQL is live.

## Push

`sendPush.ts` takes `sound` when present, else `rev` as before. Its sound table must match
`soundFor` in `src/domain/notifications.ts` (a test checks it).

## Native

The four new wav files go in `app.json` expo-notifications `sounds`, and the phone makes the twelve new
Android channels. That moves the runtime fingerprint: new store builds for Android and iPhone. Until a
phone has the new build, a push naming a channel it lacks falls back to the plain sound.

## Sounds

- `sport_bike_rev_1.wav`: Freesound 428191 "Kawasaki Ninja Burnout" by Hurry_Joe33 (CC0), 4.6–8.0 s.
- `sport_bike_redline_1.wav`: the same recording, 15.9–19.3 s.
- `sport_bike_flyby_1.wav`: Freesound 361404 "Sportsbike Flyby" by richwise (CC0), 4.2–7.4 s.
- `indian_rider_1.wav`: the "Hey everybody, I'm looking at gay porno" meme clip (myinstants), 4.3 s.
Both: mono 44.1 kHz 16-bit, highpass 120 Hz, fades, peak −1.5 dBFS (`scripts/make-alert-sounds.sh`).

## Go-live order

1. Merge. The JS only reaches phones with the new build (app.json moves the runtime fingerprint).
2. SQL migration `20271070000000_alert_sounds.sql` (safe any time: the running send-push reads
   only 'rev', so everyone keeps the Harley or the plain sound).
3. New store builds (Android Play review + Publish press, iPhone TestFlight/App Store).
4. Redeploy send-push once most phones have the new build. Before then, a member on an old build
   whose sound is a new one would hear the plain sound instead of the Harley.

Tapping the highlighted sound when nothing is picked only plays it, so the Indian default keeps
following the member's bikes.
