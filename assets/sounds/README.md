# Notification sounds

`v_twin_rev_2.wav` is the Harley rev: Jeff's own bike starting up, the starter catching and the first
revs (2.6 s, 44.1 kHz 16-bit mono). It's made from his recording
(`scripts/sound-sources/jeffs-bike-2026-11-01.m4a`, the club's own) by `bash scripts/make-rev-sound.sh`,
which trims it, cuts the deep rumble a phone speaker can't play, evens it out and levels it.

It replaced `v_twin_rev.wav` (31 Oct 2026), a synthesised rev that was mostly bass a phone speaker can't
play, so phones only gave out its hiss and crackle.

Changing the sound needs new Android channel ids, because Android fixes a channel's sound once it exists:
bump `REV` in `src/domain/notifications.ts` and the matching ids in `supabase/functions/_shared/sendPush.ts`,
add the old ids to `RETIRED_ANDROID_CHANNELS`, use a new file name, and make a new phone build. Phones
on an older build still get pushes, with the plain sound, until they update.

To use a different recording, record a few seconds, trim it to under 30 seconds (iPhone's limit), save it as
a 16-bit WAV under a new name, and follow the steps above. Live ride alerts never use it; they keep the
phone's urgent alarm.

# The other alert sounds

Members pick their alert sound in Me › Notifications (`ALERT_SOUNDS` in `src/domain/notifications.ts`).
Besides the Harley there are four, made by `bash scripts/make-alert-sounds.sh` from `scripts/sound-sources`:

- `sport_bike_rev_1.wav` "Sports bike": Freesound 428191 "Kawasaki Ninja Burnout" by Hurry_Joe33 (CC0), the rev-up.
- `sport_bike_redline_1.wav` "Redline": the same recording, the redline blips.
- `sport_bike_flyby_1.wav` "Flyby": Freesound 361404 "Sportsbike Flyby" by richwise (CC0).
- `indian_rider_1.wav` "Indian rider": the "Hey everybody, I'm looking at gay porno" meme (from
  myinstants; a meme clip with no stated licence, added at Jeff's request, 1 Dec 2026). It's the
  default for anyone with an Indian among their bikes, until they pick something else.

Each has its own Android channels (the `suffix` in `ALERT_SOUNDS`); the same rules as the Harley apply
to changing one.

# Demo ride comms

`demo_ride_comms.wav` is what the ride comms demo plays on a phone: 8 s of engine rumble with radio
squelch (22.05 kHz 16-bit mono, loops cleanly), so a store reviewer can hear the call carry on with the
screen locked. It's synthesised by `node scripts/make-demo-ride-comms-sound.mjs`, no recording or speech,
and rebuilds byte for byte.
