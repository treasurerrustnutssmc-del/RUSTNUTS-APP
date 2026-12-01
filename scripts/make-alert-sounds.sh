#!/usr/bin/env bash
# Makes the extra alert sounds in assets/sounds from the clips in scripts/sound-sources:
#   sport_bike_rev_1.wav      Freesound 428191 "Kawasaki Ninja Burnout" by Hurry_Joe33 (CC0), the rev-up at 4.6-8.0 s
#   sport_bike_redline_1.wav  the same recording, the redline blips at 15.9-19.3 s
#   sport_bike_flyby_1.wav    Freesound 361404 "Sportsbike Flyby" by richwise (CC0), 4.2-7.4 s
#   indian_rider_1.wav    the "Hey everybody, I'm looking at gay porno" meme clip (myinstants)
# Each is cut, the rumble a phone speaker can't play is taken out, faded, and peaked at -1.5 dBFS.
# Needs ffmpeg. Run: bash scripts/make-alert-sounds.sh
set -euo pipefail
cd "$(dirname "$0")/.."
make() { # source start seconds out
  local tmp; tmp=$(mktemp --suffix=.wav)
  ffmpeg -y -hide_banner -loglevel error -ss "$2" -t "$3" -i "$1" -ac 1 -ar 44100 \
    -af "highpass=f=120:poles=2,lowpass=f=12000,afade=t=in:d=0.03,afade=t=out:st=$(awk -v d="$3" 'BEGIN{print d-0.35}'):d=0.35" \
    -c:a pcm_s16le "$tmp"
  local peak gain
  peak=$(ffmpeg -hide_banner -i "$tmp" -af volumedetect -f null - 2>&1 | sed -n 's/.*max_volume: \(-*[0-9.]*\) dB/\1/p')
  gain=$(awk -v p="$peak" 'BEGIN { printf "%.1f", -1.5 - p }')
  ffmpeg -y -hide_banner -loglevel error -i "$tmp" -af "volume=${gain}dB" -c:a pcm_s16le -fflags +bitexact -flags:a +bitexact "$4"
  rm -f "$tmp"
  echo "wrote $4"
}
make scripts/sound-sources/freesound-428191-kawasaki-ninja-burnout-cc0.mp3 4.6 3.4 assets/sounds/sport_bike_rev_1.wav
make scripts/sound-sources/freesound-428191-kawasaki-ninja-burnout-cc0.mp3 15.9 3.4 assets/sounds/sport_bike_redline_1.wav
make scripts/sound-sources/freesound-361404-sportsbike-flyby-cc0.mp3 4.2 3.2 assets/sounds/sport_bike_flyby_1.wav
make scripts/sound-sources/meme-hey-everybody.mp3 0 4.3 assets/sounds/indian_rider_1.wav
