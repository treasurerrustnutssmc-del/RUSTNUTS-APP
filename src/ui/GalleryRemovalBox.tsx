import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { charCount, MAX_REASON } from '../domain/chat';
import type { GalleryRemovalSession } from '../data/galleryRemovalState';
import { useChat } from '../data/chat/ChatProvider';
import { useClub } from '../data/ClubStore';
import { useGalleryCurrentMedia } from './useGalleryCurrentMedia';
import { Body, Button, Field, Notice, Small } from './primitives';
import type { GalleryGuard } from '../domain/gallerySubmission';

export function GalleryRemovalBox({ session, onCancel, onHistory }: {
  session: GalleryRemovalSession; onCancel: () => void; onHistory: () => void;
}) {
  const chat = useChat(); const { me } = useClub();
  const [state, setState] = useState(session.snapshot);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const sending = useRef(false);
  useLayoutEffect(() => session.subscribe(() => setState(session.snapshot())), [session]);
  const [focusGuard, setFocusGuard] = useState<GalleryGuard>(() => () => { throw new Error('Open this request again.'); });
  useFocusEffect(useCallback(() => {
    let focused = true;
    try { const owner = session.capture(); setFocusGuard(() => () => { owner(); if (!focused) throw new Error('Open this request again.'); }); }
    catch { /* the form's current account state is unavailable */ }
    return () => { focused = false; };
  }, [session]));
  const source = useGalleryCurrentMedia(state?.targetId ? [state.targetId] : []);
  if (!state) return <Notice>Your account or access changed. Open your requests again.</Notice>;
  const submit = async () => {
    if (sending.current) return;
    try { focusGuard(); } catch { return; }
    sending.current = true; setChecking(true); setError(null);
    try {
      if (state.phase === 'draft') {
        source.guard();
        const item = await chat.lookupMedia({ kind: 'gallery_media', targetId: state.targetId });
        source.guard();
        if (!item || item.authorId === me?.id) throw new Error('That photo or video is unavailable.');
      }
      await session.submit();
    } catch (err) {
      try { session.capture()(); source.guard(); setError(err instanceof Error ? err.message : 'Couldn’t check this item. Try again.'); } catch { /* stale form */ }
    } finally { sending.current = false; setChecking(false); }
  };
  const cancel = () => { try { focusGuard(); onCancel(); } catch { /* stale form */ } };
  const history = () => { try { focusGuard(); onHistory(); } catch { /* stale form */ } };
  if (state.phase === 'confirmed') return <>
    <Notice tone="ok">{state.status?.outcome === 'removed' ? 'The item has been removed.' : state.status?.outcome === 'dismissed' ? 'The board left this item up.' : 'Request sent. It’s hidden from you while the board looks at it.'}</Notice>
    <Button label="View my requests" onPress={history} />
  </>;
  const uncertain = state.phase === 'uncertain'; const busy = checking || state.phase === 'busy';
  if (state.phase === 'draft' && (source.loading || source.error || !source.items.length || source.items[0].authorId === me?.id)) return <>
    {source.loading ? <Small>Checking this item…</Small> : <Notice tone="warn">{source.error ?? 'That photo or video is unavailable.'}</Notice>}
    {!source.loading ? <Button label="Retry" kind="secondary" onPress={source.retry} /> : null}
    <Button label="Cancel" kind="quiet" onPress={cancel} />
  </>;
  return <>
    <Body>Tell the board why this photo or video should come down. Only you and the board can see your request.</Body>
    <Field label="Reason (optional)" multiline value={state.reason} editable={state.phase === 'draft' && !checking}
      onChangeText={text => { try { focusGuard(); session.edit([...text].slice(0, MAX_REASON).join('')); } catch { /* stale input */ } }} hint={`${charCount(state.reason)}/${MAX_REASON}`} />
    {uncertain ? <Notice tone="warn">We couldn’t confirm the reply. Check or retry this request.</Notice> : null}
    {error || state.error ? <Notice tone="warn">{error ?? state.error}</Notice> : null}
    <Button label={uncertain ? 'Check or retry this request' : 'Send request'} onPress={submit} busy={busy} disabled={busy} />
    <Button label="Cancel" kind="quiet" onPress={cancel} />
  </>;
}
