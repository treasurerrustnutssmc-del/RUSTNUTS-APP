import React, { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { bookmarkKey, type BookmarkRef } from '../domain/memberBookmarks';
import { useMemberBookmarks } from '../data/MemberBookmarksProvider';
import { createSavedReadState, savedContentPresence, type SavedReadState } from '../data/memberBookmarksReadState';
import type { BookmarkContent } from '../data/memberBookmarksContent';
import { Body, Button, Notice, Screen, Small } from './primitives';

export function useSavedContent(ref: BookmarkRef, versionId?: string) {
  const saved = useMemberBookmarks();
  const { content, entries } = saved;
  const [state, setState] = useState<SavedReadState<BookmarkContent>>({ loading: true, value: null, error: null });
  const [reader] = useState(() => createSavedReadState<BookmarkContent>(setState));
  const [retry, setRetry] = useState(0);
  const kind = ref.kind; const targetId = ref.targetId;
  const presence = savedContentPresence(ref, entries);
  useFocusEffect(useCallback(() => {
    if (presence === 'removed') reader.reset();
    else void reader.read(() => content({ kind, targetId }, versionId));
    return () => reader.reset();
  }, [reader, content, kind, targetId, versionId, entries, presence, retry])); // eslint-disable-line react-hooks/exhaustive-deps -- source-list changes and explicit Retry invalidate the focused read.
  const matching = state.value && bookmarkKey(state.value.target) === bookmarkKey(ref) &&
    (state.value.kind !== 'document' || !versionId || state.value.versionId === versionId);
  const available = entries?.find(entry => bookmarkKey(entry) === bookmarkKey(ref))?.target;
  return { ...state, presence, loading: state.loading || saved.loading, error: state.error ?? saved.error,
    value: matching && available && !saved.loading && !saved.error ? state.value : null,
    retry: () => { void saved.refresh().then(() => setRetry(value => value + 1)); } };
}

export function SavedContentStatus({ state, item, onClose }: { state: ReturnType<typeof useSavedContent>; item: BookmarkRef; onClose?: () => void }) {
  const saved = useMemberBookmarks();
  return <Screen>{onClose ? <Button label="Close" kind="quiet" icon="close" onPress={onClose} /> : null}
    {state.loading ? <Small>Checking this item…</Small> : state.error ? <>
    <Notice tone="warn" title="Couldn’t open this item"><Body>{state.error}</Body></Notice>
    <Button label="Try again" onPress={state.retry} />
  </> : state.presence === 'removed' ? <Notice title="Removed from Saved"><Body>This item is no longer in your Saved list.</Body></Notice> :
      <Notice title="Item unavailable"><Body>It was removed or you can no longer access it.</Body></Notice>}
    {!state.loading && state.presence === 'saved' ? <Button label="Remove from Saved" kind="quiet" icon="bookmark-outline"
      busy={saved.pending.includes(bookmarkKey(item))} onPress={() => void saved.set(item, false)} /> : null}</Screen>;
}
