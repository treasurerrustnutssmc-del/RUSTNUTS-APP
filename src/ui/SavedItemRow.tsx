import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useMemberBookmarks } from '../data/MemberBookmarksProvider';
import { bookmarkKey, type BookmarkEntry } from '../domain/memberBookmarks';
import type { RootScreen } from '../navigation/types';
import { colors, MAX_CONTENT_WIDTH, space } from '../theme';
import { Body, Button, H2, Small } from './primitives';

type Saved = ReturnType<typeof useMemberBookmarks>;
type Navigation = Pick<RootScreen<'Saved'>['navigation'], 'navigate' | 'isFocused'>;

// A fresh focus gets a separate lifetime even when the same route stays mounted underneath a picker.
export function useSavedView(navigation: Navigation, refresh: () => Promise<void>, retainRead?: () => () => void) {
  const saved = useMemberBookmarks();
  const latest = useRef(saved);
  useLayoutEffect(() => { latest.current = saved; }, [saved]);
  const serial = useRef(0);
  const [visit, setVisit] = useState(0);
  type OpenTicket = { key: string; current: (state?: Saved) => boolean };
  const busy = useRef<OpenTicket | null>(null);
  const [opening, setOpening] = useState<OpenTicket | null>(null);
  useLayoutEffect(() => () => { serial.current++; busy.current = null; }, []);
  const [error, setError] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    setVisit(++serial.current);
    setError(null); setOpening(null);
    const releaseRead = retainRead?.();
    void refresh();
    return () => { serial.current++; busy.current = null; setVisit(0); releaseRead?.(); };
  }, [refresh, retainRead]));
  const authority = saved.capture();
  const current = () => !!visit && visit === serial.current && navigation.isFocused() && authority();
  const open = async (row: BookmarkEntry, stillShown: (s: Saved) => boolean) => {
    const valid = (state = latest.current) => current() && stillShown(state);
    if (busy.current?.current() || !row.target || !valid()) return;
    const ticket = { key: bookmarkKey(row), current: valid };
    busy.current = ticket;
    setOpening(ticket); setError(null);
    try {
      const target = await saved.resolve({ kind: row.kind, targetId: row.targetId });
      if (!valid()) return;
      if (!target) {
        setError('That item is no longer available.');
        await refresh();
        return;
      }
      if (target.kind !== row.kind || target.targetId !== row.targetId || !valid()) return;
      switch (target.kind) {
        case 'route': navigation.navigate('Route', { routeId: target.targetId }); break;
        case 'message': navigation.navigate('SavedMessage', { messageId: target.targetId }); break;
        case 'document': navigation.navigate('Document', { id: target.targetId, saved: true }); break;
        case 'listing': navigation.navigate('Listing', { listingId: target.targetId, saved: true }); break;
        case 'gallery_media': case 'chat_media':
          navigation.navigate('MediaViewer', { saved: { kind: target.kind, targetId: target.targetId } }); break;
      }
    } catch {
      if (valid()) {
        setError('Couldn’t open this item. Try again.');
        await refresh();
      }
    } finally {
      if (busy.current === ticket) { busy.current = null; setOpening(null); }
    }
  };
  return { saved, latest, current, visit, open, opening: opening?.current(saved) ? opening.key : null, error, clearError: () => setError(null) };
}

function kindLabel(row: BookmarkEntry) {
  switch (row.kind) {
    case 'route': return 'Route';
    case 'message': return 'Message';
    case 'document': return 'Document';
    case 'listing': return 'Swap listing';
    default: return row.target?.mediaKind === 'video' ? 'Video' : 'Picture';
  }
}
export function savedRowLabel(row: BookmarkEntry, index: number) {
  return (row.target?.title ?? 'Item unavailable') + ', ' + kindLabel(row) + ', item ' + (index + 1);
}
export function SavedStatus({ children }: { children: React.ReactNode }) {
  return <View accessibilityLiveRegion="polite" aria-live="polite"><Small>{children}</Small></View>;
}
export function SavedItemRow({ row, index, open, opening, children }: {
  row: BookmarkEntry; index: number; open?: () => void; opening?: string | null; children?: React.ReactNode;
}) {
  const { width, fontScale } = useWindowDimensions();
  const kind = kindLabel(row);
  const openLabel = row.kind === 'message' ? 'Read message' : row.kind === 'document' ? 'Read document' :
    row.kind === 'listing' ? 'Open listing' : 'Open ' + kind.toLowerCase();
  return <View style={savedStyles.item}>
    <Small>{kind}{row.target?.archived ? ' · Archived' : row.target?.status ? ' · ' + row.target.status : ''}</Small>
    <H2>{row.target?.title ?? 'Item unavailable'}</H2>
    {row.target?.excerpt ? <Body>{row.target.excerpt}</Body> : !row.target ?
      <Small>It was removed or you can no longer access it.</Small> : null}
    <View style={[savedStyles.actions, width >= 560 && fontScale <= 1.2 && savedStyles.wideActions]}>
      {row.target && open ? <Button label={openLabel} accessibilityLabel={openLabel + ', ' + savedRowLabel(row, index)}
        icon="open-outline" kind="secondary" busy={opening === bookmarkKey(row)} disabled={opening != null} onPress={open} /> : null}
      {children}
    </View>
  </View>;
}
export const savedStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ink },
  list: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', padding: space.lg, gap: space.lg },
  item: { gap: space.sm, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.line },
  actions: { gap: space.sm, flexDirection: 'column' },
  wideActions: { flexDirection: 'row', flexWrap: 'wrap' },
});
