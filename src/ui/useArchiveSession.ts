import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { AppState, Platform } from 'react-native';
import { useClub } from '../data/ClubStore';
import { useSocial } from '../data/social/SocialProvider';
import { observeGalleryWindowFocus } from '../data/galleryList';
import { ArchiveRefused, type ArchiveSession } from '../data/archiveRepository';
import { canAddToGallery } from '../domain/gallery';
import { clubYearReportAllowed } from '../domain/clubYearReport';

const androidWindow = Platform.OS === 'android' ? observeGalleryWindowFocus(AppState) : null;
export type ArchiveCapture = { session: ArchiveSession; signal: AbortSignal; serial: number; current(): boolean };

/** An opaque publication or a focus change retires the entire private subtree and its command refs. */
export function useArchiveSession(routeKey: string, keeper = false) {
  const navigation = useNavigation();
  const { archive } = useSocial();
  const { me, mode, data, today } = useClub();
  const allowed =
    canAddToGallery(me) &&
    (!keeper ||
      clubYearReportAllowed(
        me,
        data.positions.filter((p) => !p.actingUntil || p.actingUntil >= today),
      ));
  const [retry, setRetry] = useState(0);
  const identity = JSON.stringify([routeKey, allowed, me?.id, mode, archive.revision, retry]);
  const latest = useRef(archive);
  const generation = useRef(0);
  const [opened, setOpened] = useState<{ key: string; capture: ArchiveCapture | null } | null>(null);
  useLayoutEffect(() => {
    latest.current = archive;
  }, [archive]);
  useLayoutEffect(
    () => () => {
      generation.current++;
    },
    [identity],
  );
  useFocusEffect(
    useCallback(() => {
      const doc = Platform.OS === 'web' && typeof document !== 'undefined' ? document : null;
      const visible = () =>
        navigation.isFocused() &&
        AppState.currentState === 'active' &&
        (androidWindow?.focused() ?? true) &&
        (!doc || doc.visibilityState === 'visible');
      let abort: AbortController | undefined;
      const release = () => {
        generation.current++;
        abort?.abort();
      };
      function acquire() {
        release();
        const serial = generation.current;
        if (!allowed || !visible()) {
          setOpened({ key: identity, capture: null });
          return;
        }
        const operation = new AbortController();
        abort = operation;
        const guard = () => {
          if (operation.signal.aborted || serial !== generation.current || !visible()) throw new ArchiveRefused();
        };
        try {
          const session = latest.current.begin(guard);
          const current = () => {
            try {
              guard();
              session.guard();
              return true;
            } catch {
              return false;
            }
          };
          setOpened({ key: identity, capture: { session, current, signal: operation.signal, serial } });
        } catch {
          setOpened({ key: identity, capture: null });
        }
      }
      acquire();
      const app = AppState.addEventListener('change', acquire);
      const off = androidWindow?.subscribe(acquire);
      doc?.addEventListener('visibilitychange', acquire);
      return () => {
        release();
        app.remove();
        off?.();
        doc?.removeEventListener('visibilitychange', acquire);
        setOpened(null);
      };
    }, [allowed, identity, navigation]),
  );
  const capture = opened?.key === identity && opened.capture?.current() ? opened.capture : null;
  const refresh = useCallback(() => setRetry((n) => n + 1), [setRetry]);
  return { capture, retry: refresh };
}
