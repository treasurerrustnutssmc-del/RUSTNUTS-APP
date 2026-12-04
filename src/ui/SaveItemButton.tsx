import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback } from 'react';
import { View } from 'react-native';
import { isBookmarked, useMemberBookmarks } from '../data/MemberBookmarksProvider';
import { bookmarkKey, type BookmarkRef } from '../domain/memberBookmarks';
import { space } from '../theme';
import { Button, Small } from './primitives';

/** Private desired-state save. Errors remain next to the action that failed. */
export function SaveItemButton({ item, refreshOnFocus = true, preflight }: {
  item: BookmarkRef; refreshOnFocus?: boolean; preflight?: () => Promise<(() => boolean) | null>;
}) {
  const saved = useMemberBookmarks();
  const refresh = saved.refresh;
  useFocusEffect(useCallback(() => { if (refreshOnFocus) void refresh(); }, [refresh, refreshOnFocus]));
  const on = isBookmarked(saved, item);
  const pending = saved.pending.includes(bookmarkKey(item));
  return <View style={{ gap: space.xs, maxWidth: '100%' }}>
    <Button label={saved.entries === null && saved.error ? 'Retry Saved' : on ? 'Remove from Saved' : 'Save for later'}
      icon={on ? 'bookmark' : 'bookmark-outline'} kind="quiet" size="small"
      busy={pending || saved.loading} disabled={!saved.error && saved.entries === null}
      onPress={async () => {
        if (preflight) {
          const current = await preflight();
          if (!current?.()) return;
        }
        if (saved.entries === null) void saved.refresh(); else void saved.set(item, !on);
      }} />
    {saved.error ? <Small>{saved.error}</Small> : null}
  </View>;
}
