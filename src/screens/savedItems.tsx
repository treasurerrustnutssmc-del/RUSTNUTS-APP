import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useRef, useState } from 'react';
import { FlatList, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useClub } from '../data/ClubStore';
import { useMemberBookmarks } from '../data/MemberBookmarksProvider';
import { bookmarkKey, type BookmarkKind } from '../domain/memberBookmarks';
import { chatMemberName } from '../domain/chatMemberIdentity';
import { formatAuDate } from '../domain/dates';
import { melbourneDate, melbourneTime } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { MAX_CONTENT_WIDTH, space } from '../theme';
import { feedItemsOf, MediaGrid, MessageText } from '../ui/ChatBits';
import { SavedItemRow, SavedStatus, savedRowLabel, savedStyles, useSavedView } from '../ui/SavedItemRow';
import { SaveItemButton } from '../ui/SaveItemButton';
import { VoiceNote } from '../ui/VoiceBits';
import { Body, Button, Card, Choices, H2, ListRow, Notice, Screen, Small, Stack } from '../ui/primitives';

export function SavedItemsScreen({ navigation }: RootScreen<'Saved'>) {
  const saved = useMemberBookmarks();
  const view = useSavedView(navigation, saved.refresh);
  const { me } = useClub(), insets = useSafeAreaInsets();
  type Filter = 'all' | BookmarkKind | 'pictures';
  const [selection, setSelection] = useState<{ value: Filter }>({ value: 'all' });
  const filter = selection.value;
  const activeFilter = useRef(selection);
  const chooseFilter = (value: Filter) => {
    if (!view.current() || activeFilter.current !== selection || value === filter) return;
    const next = { value };
    activeFilter.current = next;
    setSelection(next);
  };
  const reload = () => { if (view.current()) { view.clearError(); void saved.refresh(); } };
  const shown = view.current();
  const rows = shown && !saved.loading && !saved.error ? saved.entries : null;
  const entries = rows?.filter(entry => filter === 'all' || entry.kind === filter ||
    (filter === 'pictures' && (entry.kind === 'gallery_media' || entry.kind === 'chat_media'))) ?? [];
  const failure = shown && (saved.error || view.error);
  return <View style={savedStyles.screen}>
    <FlatList data={entries} keyExtractor={bookmarkKey} refreshing={saved.loading} onRefresh={reload}
      contentContainerStyle={[savedStyles.list, { paddingBottom: insets.bottom + space.xxl }]}
      ListHeaderComponent={shown ? <Stack>
        <Body>Only you see your Saved items.</Body>
        <ListRow title="Collections" onPress={() => { if (view.current()) navigation.push('SavedCollections'); }} />
        <Choices value={filter} onChange={chooseFilter} minChoiceHeight={48} options={me?.status === 'family' ?
          [{ value: 'all', label: 'All' }, { value: 'message', label: 'Messages' }, { value: 'pictures', label: 'Pictures' }] :
          [{ value: 'all', label: 'All' }, { value: 'route', label: 'Routes' }, { value: 'message', label: 'Messages' },
            { value: 'document', label: 'Documents' }, { value: 'pictures', label: 'Pictures' }, { value: 'listing', label: 'Swap' }]} />
        {failure ? <><SavedStatus>{failure}</SavedStatus>
          <Button label="Try again" kind="secondary" onPress={reload} /></> : null}
      </Stack> : undefined}
      ListEmptyComponent={!shown ? undefined : !rows ? saved.error ? undefined : <SavedStatus>Checking your Saved items…</SavedStatus> :
        <View accessibilityLiveRegion="polite" aria-live="polite"><Notice title={rows.length ? 'Nothing in this filter' : 'Keep it for later'}>
          {rows.length ? 'Choose another filter to see your other Saved items.' :
            me?.status === 'family' ? 'Choose Save for later on a Family chat message, photo or video.' : 'Choose Save for later on a route, message, document, picture or Swap listing.'}
        </Notice></View>}
      renderItem={({ item, index }) => {
        const stillShown = (s: typeof saved) => activeFilter.current === selection && !!rows && s.entries === rows && !s.loading && !s.error && !s.pending.includes(bookmarkKey(item));
        const current = () => view.current() && stillShown(view.latest.current);
        const { kind, targetId, instanceId } = item;
        const label = savedRowLabel(item, index);
        return <SavedItemRow row={item} index={index} opening={view.opening} open={() => void view.open(item, stillShown)}>
          {item.target && instanceId ? <Button label="Organise" accessibilityLabel={'Organise ' + label} kind="secondary"
            onPress={() => { if (current()) navigation.push('SavedCollections', { organize: { kind, targetId, instanceId } }); }} /> : null}
          <Stack gap={space.xs}>
            <Small>Removing this item from Saved also removes it from all its collections.</Small>
            <Button label="Remove from Saved" accessibilityLabel={'Remove from Saved, ' + label} icon="bookmark-outline" kind="quiet"
              busy={saved.pending.includes(bookmarkKey(item))} onPress={() => { if (current()) void saved.set({ kind, targetId }, false); }} />
          </Stack>
        </SavedItemRow>;
      }} />
  </View>;
}

/** One current message, read independently of chat paging. No copied message is stored in params. */
export function SavedMessageScreen({ route, navigation }: RootScreen<'SavedMessage'>) {
  const saved = useMemberBookmarks();
  const { message: readMessage, entries: savedEntries } = saved;
  const { me, data } = useClub();
  const { width } = useWindowDimensions();
  const [current, setCurrent] = useState<Awaited<ReturnType<typeof saved.message>>>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const messageId = route.params.messageId;
  const entry = saved.entries?.find(item => item.kind === 'message' && item.targetId === messageId);
  useFocusEffect(useCallback(() => {
    let active = true;
    setCurrent(null); setError(null); setLoading(true);
    if (!savedEntries?.some(item => item.kind === 'message' && item.targetId === messageId && item.target)) {
      setLoading(false);
      return () => { active = false; };
    }
    readMessage(messageId).then(value => { if (active) setCurrent(value); }, cause => {
      if (active) setError((cause as Error).message);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; setCurrent(null); };
  }, [readMessage, savedEntries, messageId, retry])); // eslint-disable-line react-hooks/exhaustive-deps -- retry is an explicit reload request.
  const shown = !saved.loading && entry?.target ? current : null;
  const failure = error ?? saved.error;
  const message = shown?.message;
  const mediaWidth = Math.min(width, MAX_CONTENT_WIDTH) - space.lg * 4;
  return <Screen onRefresh={async () => { await saved.refresh(); setRetry(value => value + 1); }}>
    {loading || saved.loading ? <Small>Checking this message…</Small> : failure ? <>
      <Notice tone="warn" title="Couldn’t read the message">{failure}</Notice>
      <Button label="Try again" onPress={() => { void saved.refresh().then(() => setRetry(value => value + 1)); }} />
    </> : shown && message ? <>
      <H2>{shown.target.title}</H2>
      <Small>{chatMemberName(data.members.find(member => member.id === message.authorId))} · {formatAuDate(melbourneDate(message.createdAt))} · {melbourneTime(message.createdAt)}{message.editedAt ? ' · edited' : ''}</Small>
      <Card>
        {message.media[0]?.kind === 'voice' ? <VoiceNote media={message.media[0]} width={Math.min(mediaWidth, 260)} /> :
          message.media.length ? <MediaGrid media={message.media} width={mediaWidth} onOpen={index => {
            const items = feedItemsOf(message);
            const selected = items.findIndex(item => item.id === message.media[index].id);
            if (selected >= 0) navigation.navigate('MediaViewer', { items, index: selected });
          }} /> : null}
        {message.poll ? <><Body strong>{message.poll.question}</Body><Small>Open the chat to see the poll and vote.</Small></> :
          message.body ? <MessageText body={message.body} mentionMembers={data.members} myMemberId={me?.id} /> : null}
      </Card>
      <Button label="Open chat" icon="chatbubble-outline" kind="secondary" onPress={() => navigation.popTo('Chat', { chatId: message.conversationId })} />
    </> : <Notice title="Item unavailable">It was removed or you can no longer access it.</Notice>}
    <SaveItemButton item={{ kind: 'message', targetId: messageId }} />
  </Screen>;
}
