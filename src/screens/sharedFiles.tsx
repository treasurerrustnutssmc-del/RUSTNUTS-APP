import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Image } from 'expo-image';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useShareInbox } from '../data/shareInbox';
import { useChat } from '../data/chat/ChatProvider';
import type { GalleryFile, GallerySubmissionState } from '../domain/gallerySubmission';
import type { RootParams } from '../navigation/types';
import { colors, space } from '../theme';
import { Body, Button, Ionicons, Notice, Small, Stack } from '../ui/primitives';

export function SharedFiles({ files, statuses = {}, locked = false, remove }: {
  files: GalleryFile[]; statuses?: GallerySubmissionState['files']; locked?: boolean; remove: (id: string) => void;
}) {
  return <Stack gap={space.md}>{files.map(file => {
    const status = statuses[file.id];
    const error = status?.error ?? file.error;
    return <View key={file.id} style={styles.row}>
      {file.media ? <Image source={{ uri: file.media.uri }} style={styles.thumb} contentFit="cover" accessibilityLabel={file.label} /> : <View style={[styles.thumb, styles.missing]}><Ionicons name="image-outline" size={24} color={colors.boneMute} /></View>}
      <View style={styles.words}><Body strong>{file.label}</Body>{error ? <Small style={{ color: colors.danger }}>{error}</Small> : <Small>{status?.status === 'uploading' ? 'Uploading…' : status?.status === 'staged' ? 'Uploaded · waiting to add' : file.media?.kind === 'video' ? 'Video' : 'Photo'}</Small>}</View>
      {!locked ? <Pressable onPress={() => remove(file.id)} accessibilityRole="button" accessibilityLabel={`Remove ${file.label}`} style={styles.remove}><Ionicons name="close" size={22} color={colors.bone} /></Pressable> : null}
    </View>;
  })}</Stack>;
}

/** A later share waits until the current draft is explicitly replaced or its receipt is settled. */
export function PendingShareChoice({ locked = false, beforeReplace }: { locked?: boolean; beforeReplace?: () => boolean }) {
  const { inbox, owner, state } = useShareInbox();
  const chat = useChat();
  const navigation = useNavigation<NativeStackNavigationProp<RootParams>>();
  locked ||= !!chat.galleryUnsettled();
  if (!state.pending && !state.overflow) return null;
  return <Stack gap={space.sm}>
    {state.pending ? <Notice title="Another share is waiting">{locked ? 'Check this upload first. Your next share is being kept for you.' : 'Keep these files, or start with the new share. Files from different shares won’t be mixed.'}</Notice> : null}
    {state.overflow ? <Notice>The waiting space is full. Share any extra files again after this batch.</Notice> : null}
    {!locked && state.pending ? <>
      <Button kind="secondary" label="Keep current share" onPress={() => inbox.keepCurrent(owner)} />
      <Button kind="secondary" label="Use new share" onPress={() => {
        if (beforeReplace && !beforeReplace()) return;
        if (inbox.usePending(owner, true)) navigation.replace('ShareIn', { batchId: inbox.snapshot(owner).active!.batch.id });
      }} />
    </> : null}
  </Stack>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  thumb: { width: 64, height: 64, borderRadius: 4, backgroundColor: colors.steel },
  missing: { alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, minWidth: 0, gap: space.xs },
  remove: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
