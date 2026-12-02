// Lane E: share in. Things shared into the app from another app's Share button open "Share to the
// club". Mounted inside the signed-in tabs, so a share waits until the member is signed in.
// Receiving needs a build with the expo-sharing plugin. The web can't receive, and a build without
// the module (an older build given this code over the air) mustn't crash, so the library is only
// loaded when its native module is there, and anything it throws leaves the app running.

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { requireOptionalNativeModule } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator } from 'expo-image-manipulator';
import type * as Sharing from 'expo-sharing';
import { createVideoPlayer } from 'expo-video';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import type { PickedMedia } from '../domain/chat';
import { itemFromPayload, letsGoOfShare, type IncomingPayload, type SharedMedia, type ShareWaitStage } from '../domain/shareIn';
import { canAddToGallery } from '../domain/gallery';
import { createGalleryAuthority } from '../domain/gallerySubmission';
import { useClub } from './ClubStore';
import { prepareShareBatch } from './prepareShareBatch';
import { receiveShareBatch } from './receiveShareBatch';
import { useShareInbox } from './shareInbox';
import { supabase } from './supabase';
import { Button } from '../ui/primitives';
import { space } from '../theme';
import type { RootParams } from '../navigation/types';

export const SHARE_UNREADABLE = 'That couldn’t be opened. Try sharing it again.';

const canReceive = Platform.OS !== 'web' && requireOptionalNativeModule('ExpoSharing') != null;

// The library shares one folder for everything shared in, and names files as they were named (two
// edited iPhone photos are both FullSizeRender.jpg), so each one is copied to a name of its own.
const shelf = () => new Directory(Paths.cache, 'shared-in');

function clearShelf() {
  try {
    const dir = shelf();
    if (dir.exists) dir.delete();
  } catch {
    // Only tidying; the system clears the cache too.
  }
}

async function ownCopy(m: SharedMedia, id: string): Promise<SharedMedia> {
  const dir = shelf();
  dir.create({ intermediates: true, idempotent: true });
  const source = new File(m.uri);
  const copy = new File(dir, `${id}${source.extension || (m.kind === 'video' ? '.mp4' : '.jpg')}`);
  await source.copy(copy);
  return { ...m, uri: copy.uri, fileSize: m.fileSize ?? copy.size };
}

function videoLength(uri: string): Promise<{ durationMs: number | null; width: number; height: number }> {
  const player = createVideoPlayer(uri);
  return new Promise<number | null>((resolve) => {
    const done = (seconds: number | null) => {
      clearTimeout(timer);
      sub.remove();
      failed.remove();
      resolve(seconds != null && seconds > 0 ? Math.round(seconds * 1000) : null);
    };
    const timer = setTimeout(() => done(player.duration || null), 8000);
    const sub = player.addListener('sourceLoad', (e) => done(e.duration));
    const failed = player.addListener('statusChange', (e) => e.status === 'error' && done(null));
    if (player.duration > 0) done(player.duration);
  })
    .then(async (durationMs) => {
      const [still] = await player.generateThumbnailsAsync(0);
      if (!still) throw new Error('No still');
      const size = { durationMs, width: still.width, height: still.height };
      still.release();
      return size;
    })
    .finally(() => player.release());
}

/** Photos and videos need their width and height before they can go up, and videos their length. */
async function measure(m: SharedMedia): Promise<PickedMedia> {
  if (m.kind === 'photo') {
    const image = await ImageManipulator.manipulate(m.uri).renderAsync();
    try {
      return { ...m, width: image.width, height: image.height, durationMs: null };
    } finally {
      image.release();
    }
  }
  return { ...m, ...(await videoLength(m.uri)) };
}

/** Before a link is looked up (or when it can't be, with no signal), what the other app handed over. */
const unresolved = (p: Sharing.SharePayload): IncomingPayload => ({
  ...p,
  contentUri: null,
  contentType: null,
  contentMimeType: null,
  contentSize: null,
});

function Listener() {
  // Loaded here, not imported, so a build without the module never loads it.
  const { useIncomingShare } = require('expo-sharing') as typeof Sharing; // eslint-disable-line @typescript-eslint/no-require-imports
  const share = useIncomingShare();
  const navigation = useNavigation<NativeStackNavigationProp<RootParams>>();
  const { me, isDemo } = useClub();
  const { inbox, owner } = useShareInbox();
  const [authority] = useState(createGalleryAuthority);
  const ownerId = me?.id ?? null;
  const permitted = canAddToGallery(me);
  useLayoutEffect(() => {
    authority.update(ownerId, permitted, String(isDemo));
  }, [authority, ownerId, permitted, isDemo]);
  useLayoutEffect(() => () => authority.invalidate(), [authority]);
  useEffect(() => {
    if (isDemo) return;
    const { data } = supabase().auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || session?.user.id !== ownerId) authority.update(null, false, String(isDemo));
      else authority.update(ownerId, permitted, String(isDemo));
    });
    return () => data.subscription.unsubscribe();
  }, [authority, isDemo, ownerId, permitted]);
  const delivered = useRef<Sharing.SharePayload[] | null>(null);
  const { sharedPayloads, clearSharedPayloads, refreshSharePayloads } = share;

  useEffect(() => { if (!shelfStarted) { clearShelf(); shelfStarted = true; } }, []);

  useEffect(() => {
    if (!permitted || !ownerId || !sharedPayloads.length || delivered.current === sharedPayloads) return;
    let guard;
    try { guard = authority.capture(ownerId); } catch { return; }
    delivered.current = sharedPayloads;
    // Raw payloads already carry file URI, kind and MIME. Capture each observed delivery before
    // Expo's unrelated, unsequenced resolution or slow video measurement can replace its state.
    const items = sharedPayloads.map(payload => itemFromPayload(unresolved(payload)));
    // Cleared and read again, so sharing the same thing twice still opens.
    clearSharedPayloads();
    refreshSharePayloads();
    void receiveShareBatch(items, {
      inbox, owner, ownerId, guard,
      opened: batchId => { guard(); navigation.navigate('ShareIn', { batchId }); },
      prepare: async (received, memberId, current) => {
        const batch = await prepareShareBatch(received, memberId, current, { copy: ownCopy, measure }); current();
        if (Platform.OS === 'ios' && batch.files.length > 1) batch.notes.push('iPhone shares can mix up files with the same name. Check the previews; share those files separately if they look duplicated.');
        return batch;
      },
    }).catch(() => undefined); // The original owner's reservation shows a retry note; no stale navigation.
  }, [sharedPayloads, owner, ownerId, permitted, authority, inbox, navigation, clearSharedPayloads, refreshSharePayloads]);

  return null;
}

/** Whatever the library throws, the app carries on without share in. */
class Contained extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * For everyone without "Share to the club" (the listener above is only mounted for members): whether
 * to show the waiting-share strip. The share is only looked at here, so a signed-out one stays with
 * the phone and opens once they sign in. It's let go when they tap the strip's button, and, for
 * anyone who can never open it, when they leave the app (see letsGoOfShare).
 */
export function useWaitingShare(stage: ShareWaitStage | null): { stage: ShareWaitStage; dismiss: () => void } | null {
  // Which stage the strip is showing for, so moving on (signing in, being approved) drops it.
  const [shownFor, setShownFor] = useState<ShareWaitStage | null>(null);
  useEffect(() => {
    if (!canReceive || stage === null) return;
    const check = () => {
      try {
        setShownFor(sharing().getSharedPayloads().length > 0 ? stage : null);
      } catch {
        setShownFor(null);
      }
    };
    check();
    // A share from another app brings this one back to the front, so it's checked again then.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
      else if (state === 'background' && letsGoOfShare(stage, 'background')) letGo();
    });
    return () => {
      sub.remove();
      setShownFor(null); // so a later visit to this stage never starts with an old strip
    };
  }, [stage]);
  if (stage === null || shownFor !== stage) return null;
  return {
    stage,
    dismiss: () => {
      letGo();
      setShownFor(null);
    },
  };
}

/** Loaded when needed, not imported, so a build without the module never loads it. */
const sharing = () => require('expo-sharing') as typeof Sharing; // eslint-disable-line @typescript-eslint/no-require-imports

function letGo() {
  try {
    sharing().clearSharedPayloads();
  } catch {
    // Nothing more to do; the strip goes either way.
  }
}

export function IncomingShare() {
  const { state, inbox, owner } = useShareInbox();
  const navigation = useNavigation<NativeStackNavigationProp<RootParams>>();
  const resume = () => {
    if (!state.active) inbox.usePending(owner, true);
    const active = inbox.snapshot(owner).active;
    if (!active) return;
    if (active.destination === 'gallery') navigation.navigate('AddToGallery', { sharedBatchId: active.batch.id, draftId: active.batch.id });
    else navigation.navigate('ShareIn', { batchId: active.batch.id });
  };
  return <>
    {canReceive ? <Contained><Listener /></Contained> : null}
    {state.active || state.pending ? <View style={{ paddingHorizontal: space.lg }}><Button label={state.pending ? 'Your shared files · another share waiting' : 'Continue your shared files'} kind="secondary" icon="images-outline" onPress={resume} /></View> : null}
  </>;
}

let shelfStarted = false;
