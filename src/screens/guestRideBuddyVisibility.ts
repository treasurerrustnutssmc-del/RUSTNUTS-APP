import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useClub } from '../data/ClubStore';
import { DemoGuestPassSource } from '../data/demoGuestPassSource';
import { DemoHomeSafeLifetime, LiveHomeSafeLifetime } from '../data/homeSafeLifetime';

/** A rendered choice and every asynchronous result belong to one visible read. */
export function useGuestRideBuddyVisibility(clear: (reason: 'refresh' | 'invalidate') => void, poll = true) {
  const club = useClub();
  const demo = useContext(DemoHomeSafeLifetime), live = useContext(LiveHomeSafeLifetime);
  const source = useContext(DemoGuestPassSource);
  const lifetime = club.isDemo ? demo : live;
  const callbacks = useRef({ refresh: async () => {}, clear });
  useLayoutEffect(() => { callbacks.current.clear = clear; });
  const [session] = useState(() => {
    let visible = false, revision = 0, visit = 0;
    return {
      current: () => visible,
      setRefresh(refresh: () => Promise<void>) { callbacks.current.refresh = refresh; },
      capture() { const version = revision; return () => visible && version === revision; },
      captureVisit() { const at = visit; return () => visible && at === visit; },
      clear() { visit++; revision++; callbacks.current.clear('invalidate'); },
      revalidate() { revision++; callbacks.current.clear('refresh'); },
      show() { visible = true; void callbacks.current.refresh(); },
      hide() { visible = false; visit++; revision++; callbacks.current.clear('invalidate'); },
    };
  });
  useFocusEffect(useCallback(() => {
    let focused = true;
    const show = () => { if (focused && AppState.currentState === 'active') session.show(); };
    show();
    const change = AppState.addEventListener('change', value => { if (value === 'active') show(); else session.hide(); });
    const blur = AppState.addEventListener('blur', () => session.hide());
    const focus = AppState.addEventListener('focus', show);
    const timer = poll ? setInterval(() => { if (session.current()) void callbacks.current.refresh(); }, 30000) : undefined;
    return () => { focused = false; session.hide(); change.remove(); blur.remove(); focus.remove(); if (timer !== undefined) clearInterval(timer); };
  }, [poll, session]));
  const changed = useCallback(() => {
    session.clear();
    // A source commits before notifying. Let all provider subscribers consume that commit first.
    queueMicrotask(() => { if (session.current()) void callbacks.current.refresh(); });
  }, [session]);
  useLayoutEffect(() => {
    const stopLifetime = lifetime?.subscribe(changed), stopSource = source?.subscribe(changed);
    return () => { stopLifetime?.(); stopSource?.(); };
  }, [lifetime, source, changed]);
  const previous = useRef(club.data);
  useLayoutEffect(() => {
    if (previous.current !== club.data) { previous.current = club.data; changed(); }
  }, [club.data, changed]);
  return session;
}
