import { useEffect, useRef, useState } from 'react';
import { Linking, Platform } from 'react-native';
import { handbookLinkFromUrl } from '../domain/handbookLinks';
import { participationRideFromUrl } from '../domain/participationLinks';

type Entry = { key: string } | { rideId: string };

// Shell stays mounted while sign-in loads the new account and rebuilds the navigation stack.
export function useAppEntryLinks() {
  const pendingRef = useRef<Entry | null>(null);
  const afterSignInRef = useRef<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    let receivedEvent = false;
    function receive(url?: string | null) {
      if (!active || !url) return;
      const link = handbookLinkFromUrl(url);
      const rideId = participationRideFromUrl(url);
      if (!link && !rideId) return;
      afterSignInRef.current = null;
      pendingRef.current = link ? { key: link.key } : { rideId: rideId! };
      setRevision(sequence => sequence + 1);
    }
    if (Platform.OS === 'web') { receive(globalThis.location?.href); return; }
    const listener = Linking.addEventListener('url', event => { receivedEvent = true; receive(event.url); });
    Linking.getInitialURL().then(url => { if (!receivedEvent) receive(url); }).catch(() => {});
    return () => { active = false; listener.remove(); };
  }, []);
  return { pendingRef, afterSignInRef, revision };
}
