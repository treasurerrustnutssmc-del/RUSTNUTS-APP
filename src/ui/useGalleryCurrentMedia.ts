import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { AppState } from 'react-native';
import { useClub } from '../data/ClubStore';
import { useChat } from '../data/chat/ChatProvider';
import type { FeedItem } from '../data/chat/chatContext';
import type { BookmarkMediaRef } from '../domain/memberBookmarks';
import type { GalleryGuard } from '../domain/gallerySubmission';

export function useGallerySourceScope() {
  const { mode, me, data } = useClub(); const chat = useChat();
  return JSON.stringify([mode, me?.id, me?.approval, me?.status, data.positions,
    chat.galleryRemoval.sessionKey, chat.galleryRevision, chat.blocks, chat.reportedGalleryIds]);
}

/** Only IDs enter this read. Every focus, foreground or source change clears prior media first. */
export function useGalleryCurrentMedia(ids: string[], report = false, kind: BookmarkMediaRef['kind'] = 'gallery_media') {
  const chat = useChat(); const scope = useGallerySourceScope();
  const key = JSON.stringify([scope, ids, report, kind]);
  const latest = useRef(chat);
  useLayoutEffect(() => { latest.current = chat; }, [chat]);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<{ key: string; items: FeedItem[]; loading: boolean; error: string | null; guard: GalleryGuard } | null>(null);
  useFocusEffect(useCallback(() => {
    let mounted = true, serial = 0;
    const load = async () => {
      const order = ++serial;
      setState(null);
      try {
        const owner = latest.current.galleryRemoval.begin();
        const guard = () => { owner(); if (!mounted || order !== serial) throw new Error('This item is no longer available.'); };
        const keys = JSON.parse(key) as [string, string[], boolean, BookmarkMediaRef['kind']];
        const found = await Promise.all(keys[1].map(id => keys[2] ? latest.current.galleryRemoval.reviewMedia(id, guard) :
          latest.current.lookupMedia({ kind: keys[3], targetId: id })));
        guard();
        setState({ key, items: found.filter((item): item is FeedItem => item !== null), loading: false, error: null, guard });
      } catch (error) {
        if (!mounted || order !== serial) return;
        setState({ key, items: [], loading: false, error: error instanceof Error ? error.message : 'Couldn’t check this item. Try again.', guard: () => { throw new Error('This item is unavailable.'); } });
      }
    };
    if (AppState.currentState !== 'background' && AppState.currentState !== 'inactive') void load();
    const app = AppState.addEventListener('change', value => {
      serial++; setState(null);
      if (value === 'active') void load();
    });
    return () => { mounted = false; serial++; app.remove(); setState(null); };
  }, [key, retry])); // eslint-disable-line react-hooks/exhaustive-deps -- Explicit Retry begins a fresh guarded read.
  const visible = state?.key === key ? state : null;
  return { items: visible?.items ?? [], loading: !visible || visible.loading, error: visible?.error ?? null,
    guard: visible?.guard ?? (() => { throw new Error('Checking this item.'); }), retry: () => setRetry(n => n + 1) };
}
