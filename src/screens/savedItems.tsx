import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useRef, useState } from 'react';
import { FlatList, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useClub } from '../data/ClubStore';
import { useMemberBookmarks } from '../data/MemberBookmarksProvider';
import { bookmarkKey, type BookmarkEntry, type BookmarkKind } from '../domain/memberBookmarks';
import { chatMemberName } from '../domain/chatMemberIdentity';
import { formatAuDate } from '../domain/dates';
import { melbourneDate, melbourneTime } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { colors, MAX_CONTENT_WIDTH, space } from '../theme';
import { feedItemsOf, MediaGrid, MessageText } from '../ui/ChatBits';
import { SaveItemButton } from '../ui/SaveItemButton';
import { VoiceNote } from '../ui/VoiceBits';
import { Body, Button, Card, Choices, H2, Notice, Row, Screen, Small, Stack } from '../ui/primitives';

export function SavedItemsScreen({ navigation }: RootScreen<'Saved'>) {
  const saved = useMemberBookmarks();
  const refresh = saved.refresh;
  const { me } = useClub();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<'all' | BookmarkKind | 'pictures'>('all');
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(false);
  useFocusEffect(useCallback(() => {
    active.current = true; setError(null); setOpening(null); void refresh();
    return () => { active.current = false; };
  }, [refresh]));
  const open = async (entry: BookmarkEntry) => {
    if (opening) return;
    setOpening(bookmarkKey(entry)); setError(null);
    try {
      const target = await saved.resolve(entry);
      if (!active.current) return;
      if (!target) { setError('That item is no longer available. You can remove it from Saved.'); await saved.refresh(); return; }
      if (target.kind === 'route') navigation.navigate('Route', { routeId: target.targetId });
      else if (target.kind === 'message') navigation.navigate('SavedMessage', { messageId: target.targetId });
      else if (target.kind === 'document') navigation.navigate('Document', { id: target.targetId, saved: true });
      else if (target.kind === 'listing') navigation.navigate('Listing', { listingId: target.targetId, saved: true });
      else if (target.kind === 'gallery_media' || target.kind === 'chat_media') navigation.navigate('MediaViewer', { saved: { kind: target.kind, targetId: target.targetId } });
    } catch (cause) {
      if (active.current) { setError((cause as Error).message); await saved.refresh(); }
    } finally { if (active.current) setOpening(null); }
  };
  const entries = !saved.loading && saved.entries ? saved.entries.filter(entry => filter === 'all' || entry.kind === filter ||
    (filter === 'pictures' && (entry.kind === 'gallery_media' || entry.kind === 'chat_media'))) : [];
  return <View style={styles.screen}>
    <FlatList data={entries} keyExtractor={bookmarkKey} refreshing={saved.loading} onRefresh={saved.refresh}
      contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.xxl }]}
      ListHeaderComponent={<Stack>
        <Body>Only you see your Saved items.</Body>
        <Choices value={filter} onChange={setFilter} options={me?.status === 'family' ?
          [{ value: 'all', label: 'All' }, { value: 'message', label: 'Messages' }, { value: 'pictures', label: 'Pictures' }] :
          [{ value: 'all', label: 'All' }, { value: 'route', label: 'Routes' }, { value: 'message', label: 'Messages' },
            { value: 'document', label: 'Documents' }, { value: 'pictures', label: 'Pictures' }, { value: 'listing', label: 'Swap' }]} />
        {saved.error || error ? <Notice tone="warn" title="Couldn’t open Saved">{error ?? saved.error}</Notice> : null}
        {saved.error || error ? <Button label="Try again" kind="secondary" onPress={() => { setError(null); void saved.refresh(); }} /> : null}
      </Stack>}
      ListEmptyComponent={saved.loading ? <Small>Checking your Saved items…</Small> : saved.error ? undefined :
        <Notice title={saved.entries?.length ? 'Nothing in this filter' : 'Keep it for later'}>
          {saved.entries?.length ? 'Choose another filter to see your other Saved items.' :
            me?.status === 'family' ? 'Choose Save for later on a Family chat message, photo or video.' : 'Choose Save for later on a route, message, document, picture or Swap listing.'}
        </Notice>}
      renderItem={({ item }) => <View style={styles.item}>
        <Small>{item.kind === 'route' ? 'Route' : item.kind === 'message' ? 'Message' : item.kind === 'document' ? 'Document' :
          item.kind === 'listing' ? 'Swap listing' : item.target?.mediaKind === 'video' ? 'Video' : 'Picture'}
          {item.target?.archived ? ' · Archived' : item.target?.status ? ` · ${item.target.status}` : ''}</Small>
        <H2>{item.target?.title ?? 'Item unavailable'}</H2>
        {item.target?.excerpt ? <Body>{item.target.excerpt}</Body> : !item.target ?
          <Small>It was removed or you can no longer access it.</Small> : null}
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {item.target ? <Button label={item.kind === 'route' ? 'Open route' : item.kind === 'message' ? 'Read message' :
            item.kind === 'document' ? 'Read document' : item.kind === 'listing' ? 'Open listing' : item.target.mediaKind === 'video' ? 'Open video' : 'Open picture'} icon="open-outline" kind="secondary" size="small"
            busy={opening === bookmarkKey(item)} disabled={opening !== null} onPress={() => void open(item)} /> : null}
          <Button label="Remove from Saved" icon="bookmark-outline" kind="quiet" size="small"
            busy={saved.pending.includes(bookmarkKey(item))} onPress={() => void saved.set(item, false)} />
        </Row>
      </View>} />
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

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ink },
  list: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', padding: space.lg, gap: space.lg },
  item: { gap: space.sm, paddingVertical: space.lg, borderBottomWidth: 1, borderBottomColor: colors.line },
});
