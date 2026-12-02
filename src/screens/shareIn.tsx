// Incoming files stay in an account-owned inbox until an explicit album or chat handoff.
import React, { useLayoutEffect, useState } from 'react';
import { Text } from 'react-native';
import { useClub } from '../data/ClubStore';
import { useChat } from '../data/chat/ChatProvider';
import type { ChatSummary } from '../data/chat/chatContext';
import { useShareInbox } from '../data/shareInbox';
import type { PickedMedia } from '../domain/chat';
import { canAddToGallery } from '../domain/gallery';
import { NOTHING_TO_SHARE } from '../domain/shareIn';
import { incomingGalleryDraft, type IncomingBatch } from '../domain/shareInbox';
import { newClientRef } from '../domain/shopCart';
import type { RootScreen } from '../navigation/types';
import { type } from '../theme';
import { Body, Button, Card, IconBadge, ListRow, Notice, Screen, SectionTitle, Small, type IconName } from '../ui/primitives';
import { PendingShareChoice, SharedFiles } from './sharedFiles';

const KIND_ICON: Record<string, IconName> = { club: 'people', chapter: 'flag', board: 'shield', nec: 'star', committee: 'construct', ride: 'speedometer', direct: 'person' };
export function shareTargets(list: ChatSummary[]): ChatSummary[] {
  return [...list.filter(s => s.conversation.kind === 'club'), ...list.filter(s => s.conversation.kind !== 'club')];
}

export function ShareInScreen(props: RootScreen<'ShareIn'>) {
  const { me } = useClub();
  const { inbox, owner, state } = useShareInbox();
  // Legacy web fixtures remain supported; native delivery sends only an inbox id.
  const [legacy] = useState<IncomingBatch>(() => ({ id: newClientRef(), ownerId: me?.id ?? '', text: props.route.params.text ?? '',
    files: (props.route.params.media ?? []).map((media, i) => ({ id: newClientRef(), label: `${media.kind === 'video' ? 'Video' : 'Photo'} ${i + 1}`, media })), notes: props.route.params.notes ?? [] }));
  useLayoutEffect(() => {
    if (!props.route.params.batchId && canAddToGallery(me) && me!.id === legacy.ownerId) inbox.offer(owner, legacy);
  }, [inbox, owner, legacy, me, props.route.params.batchId]);
  if (!canAddToGallery(me)) return <Screen><Notice>Your shared files are available to the original approved account.</Notice></Screen>;
  const batch = state.active?.batch;
  const requested = props.route.params.batchId ?? legacy.id;
  if (!batch || batch.id !== requested) return <Screen><Notice>This share is no longer open. Use Continue your shared files from the app, or share it again.</Notice><PendingShareChoice /></Screen>;
  return <ShareChooser key={`${owner}:${batch.id}`} {...props} batch={batch} />;
}

function ShareChooser({ navigation, batch }: RootScreen<'ShareIn'> & { batch: IncomingBatch }) {
  const chat = useChat();
  const { inbox, owner } = useShareInbox();
  const files = batch.files;
  const media = files.flatMap(file => file.media ? [file.media] : []) as PickedMedia[];
  const targets = shareTargets(chat.list);
  const nothing = !batch.text && !files.length;
  if (batch.preparing) return <Screen><Notice title="Opening your shared files">Photos and videos are being prepared. Nothing is uploaded yet.</Notice><PendingShareChoice /></Screen>;
  return <Screen>
    <PendingShareChoice />
    {batch.notes.map(note => <Notice key={note}>{note}</Notice>)}
    {nothing ? <>
      <Notice title="Nothing to share">{NOTHING_TO_SHARE}</Notice>
      <Button label="Back to the app" kind="secondary" onPress={() => { inbox.finish(owner, batch.id); navigation.goBack(); }} />
    </> : <>
      <Card>
        {batch.text ? <Body numberOfLines={6}>{batch.text}</Body> : null}
        <SharedFiles files={files} remove={id => inbox.selectFiles(owner, batch.id, files.filter(file => file.id !== id))} />
        <Small>Choose where these go. Nothing is sent yet.</Small>
      </Card>
      {media.length ? <Button label="Ride album" icon="images-outline" onPress={() => {
        chat.gallerySession(batch.id, incomingGalleryDraft({ ...batch, files }));
        // The session now owns the local files; the inbox keeps only a resume pointer and text.
        inbox.openGallery(owner, batch.id, []);
        navigation.replace('AddToGallery', { sharedBatchId: batch.id, draftId: batch.id });
      }} /> : null}
      <SectionTitle title="Send to a chat" />
      {!chat.ready ? <Small>Loading your chats…</Small> : !targets.length ? <Notice title="No chats yet">Chats open up once the board approves you.</Notice> : <Card style={{ padding: 0 }}>
        {targets.map((s, i) => <ListRow key={s.conversation.id} last={i === targets.length - 1} left={<IconBadge icon={KIND_ICON[s.conversation.kind] ?? 'chatbubbles'} />} title={<Text numberOfLines={1} style={type.name}>{s.title}</Text>} subtitle={s.conversation.kind === 'club' ? 'Photos here show in Photos too.' : undefined} onPress={!batch.text && !media.length ? undefined : () => {
          inbox.finish(owner, batch.id);
          navigation.replace('Chat', { chatId: s.conversation.id, shared: { text: batch.text, media } });
        }} />)}
      </Card>}
    </>}
  </Screen>;
}
