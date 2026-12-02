// This is the live web version of the same app, published by scripts/web-preview.sh.
// An invitation contains a ride identifier only. The server decides whether guests may see it.
const WEB_APP = 'https://treasurerrustnutssmc-del.github.io/RUSTNUTS-APP/ride-68e58a114b/';
const rideIdPattern = /^[A-Za-z0-9_-]{1,64}$/;

export function participationLink(rideId: string): string {
  return WEB_APP + '?charity=' + encodeURIComponent(rideId);
}

export function participationRideFromUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const base = value.split(/[?#]/, 1)[0];
    if (base !== WEB_APP && base !== 'rustnuts://open/' && base !== 'https://www.rustnutssmc.com.au/open/') return null;
    const ids = url.searchParams.getAll('charity');
    return ids.length === 1 && rideIdPattern.test(ids[0]) ? ids[0] : null;
  } catch {
    return null;
  }
}
