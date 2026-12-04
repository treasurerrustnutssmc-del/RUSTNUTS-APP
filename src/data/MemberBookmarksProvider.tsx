import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { observeGalleryWindowFocus } from './galleryList';
import * as Crypto from 'expo-crypto';
import { approvalProblem, type Message } from '../domain/chat';
import { bookmarkKey, type BookmarkRecord, type BookmarkRef, type BookmarkTarget } from '../domain/memberBookmarks';
import type { SavedCollectionCommand } from '../domain/savedCollections';
import { useClub } from './clubContext';
import { useChat } from './chat/chatContext';
import { createBookmarksApi } from './memberBookmarksApi';
import { createDemoBookmarksApi } from './memberBookmarksDemo';
import { readPinnedSavedMessageRow, readSavedMessage } from './memberBookmarksMessage';
import { createBookmarksState, type BookmarksState } from './memberBookmarksState';
import { accountAuthStorage, friendlyError, supabase } from './supabase';
import { useSocial } from './social/socialContext';
import { DemoBlockContext } from './chat/demoBlockContext';
import type { GalleryItem } from '../domain/gallery';
import { readSavedContent, savedGallerySource, type BookmarkContent } from './memberBookmarksContent';
import { DemoHomeSafeLifetime, LiveHomeSafeLifetime } from './homeSafeLifetime';
import { appMode } from './reviewMode';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config';
import { bindSavedClient, createSavedCollectionsApi, SavedCollectionError, type SavedRpc } from './savedCollectionsApi';
import { createSavedCollectionsDemo } from './savedCollectionsDemo';
import { createSavedCollectionsSession, type SavedCollectionsState, type SavedConfirmation } from './savedCollectionsSession';

interface BookmarksContextValue extends BookmarksState {
  capture(): () => boolean;
  refresh(): Promise<void>;
  set(ref: BookmarkRef, saved: boolean): Promise<boolean>;
  resolve(ref: BookmarkRef): Promise<BookmarkTarget | null>;
  message(id: string): Promise<{ target: BookmarkTarget; message: Message } | null>;
  content(ref: BookmarkRef, versionId?: string): Promise<BookmarkContent | null>;
  collections: SavedCollectionsState & {
    /** Captures the exact ready data shown in this render for a collection action or source open. */
    captureView(scope: 'index' | 'joined'): () => boolean;
    /** Keep paired source + index reads current while this detail or picker is focused. */
    retainJoined(): () => void;
    refresh(): Promise<void>; refreshJoined(): Promise<void>; apply(c: SavedCollectionCommand): Promise<void>;
    check(): Promise<void>; retry(): Promise<void>; consumeConfirmed(requestId: string, collectionId: string): (SavedConfirmation & { destination: 'collection' | 'index' }) | null;
  };
}
const Context = createContext<BookmarksContextValue | null>(null);
const noopSubscribe = () => () => { };
const zero = () => 0;

export function MemberBookmarksProvider({ children }: { children: React.ReactNode }) {
  const { me, isDemo } = useClub();
  const demo = useContext(DemoHomeSafeLifetime), live = useContext(LiveHomeSafeLifetime);
  const lifetime = isDemo ? demo : live;
  const revision = useSyncExternalStore(lifetime?.subscribeIdentity ?? noopSubscribe, lifetime?.identityRevision ?? zero);
  const records = useRef<BookmarkRecord[]>([]);
  const [store] = useState(() => createSavedCollectionsDemo({
    newId: Crypto.randomUUID, digest: async bytes => {
      const result = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, Uint8Array.from(bytes));
      return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('');
    }
  }));
  useLayoutEffect(() => demo?.onErase(id => {
    records.current = records.current.filter(row => row.memberId !== id);
    store.eraseOwner(id);
  }), [demo, store]);
  return <SavedSession key={JSON.stringify([isDemo, me?.id, me?.approval, me?.status, revision])}
    records={records} store={store}>{children}</SavedSession>;
}

function SavedSession({ children, records, store }: {
  children: React.ReactNode; records: React.RefObject<BookmarkRecord[]>;
  store: ReturnType<typeof createSavedCollectionsDemo>
}) {
  const club = useClub(), chat = useChat(), social = useSocial(), demoBlocks = useContext(DemoBlockContext);
  const demo = useContext(DemoHomeSafeLifetime), live = useContext(LiveHomeSafeLifetime);
  const { isDemo, me } = club, ownerId = me?.id ?? '';
  const latest = useRef({ club, chat, social, demoBlocks });
  useLayoutEffect(() => { latest.current = { club, chat, social, demoBlocks }; }, [club, chat, social, demoBlocks]);
  const authority = useMemo(() => {
    const lifetime = isDemo ? demo : live;
    const session = lifetime?.captureSessionIdentity(), identity = lifetime?.captureIdentity(), persona = isDemo ? demo?.capturePersona(ownerId) : undefined;
    return (cleanup: boolean) => {
      if (!session?.()) return false;
      // The authenticated source lifetime covers global cleanup even while the directory and React disagree.
      if (cleanup && !isDemo) return true;
      if (!lifetime?.owns(ownerId) || (isDemo && !persona?.())) return false;
      if (cleanup) return true;
      const member = isDemo ? demo?.currentMember(me) : live?.currentRecipient(me ?? undefined);
      return !!identity?.() && !!member && member.id === ownerId && !approvalProblem(member);
    };
  }, [isDemo, demo, live, ownerId, me]);
  const source = useRef(0), ordinaryRevision = useRef(0), mounted = useRef(false), active = useRef(true), modeCurrent = useRef(true);
  const [foreground, setForeground] = useState(0);
  useLayoutEffect(() => {
    mounted.current = true;
    const windowFocus = Platform.OS === 'android' ? observeGalleryWindowFocus(AppState) : null;
    let appActive = AppState.currentState === 'active';
    const isVisible = () => appActive && (windowFocus?.focused() ?? true);
    active.current = isVisible();
    const updateVisibility = () => {
      const value = isVisible();
      if (active.current !== value) {
        active.current = value;
        source.current++;
        setForeground(n => n + 1);
      }
    };
    const sub = AppState.addEventListener('change', state => {
      appActive = state === 'active';
      updateVisibility();
    });
    const stopFocus = windowFocus?.subscribe(updateVisibility);
    const off = appMode.onSwitch(() => {
      modeCurrent.current = false;
      source.current++;
      setForeground(n => n + 1);
    });
    return () => {
      mounted.current = false;
      sub?.remove();
      stopFocus?.();
      off();
    };
  }, []);
  const retire = useCallback(() => {
    if (modeCurrent.current) {
      modeCurrent.current = false;
      source.current++;
      setForeground(n => n + 1);
    }
  }, []);
  const current = useCallback((cleanup = false) => mounted.current && active.current && modeCurrent.current && authority(cleanup), [authority]);
  const [state, setState] = useState<BookmarksState>({ entries: null, loading: false, error: null, pending: [] });
  const [controller] = useState(() => createBookmarksState(setState));
  const readDemoSources = useCallback(async (refs: BookmarkRef[], guard: () => void) => {
    guard();
    const { club: current, chat: chats, social: socials, demoBlocks: blocks } = latest.current;
    const media = (await Promise.all(refs.flatMap(ref => ref.kind === 'chat_media' || ref.kind === 'gallery_media' ?
      [chats.lookupMedia({ kind: ref.kind, targetId: ref.targetId })] : []))).filter(item => item !== null);
    guard();
    const messageIds = [...new Set([...refs.filter(ref => ref.kind === 'message').map(ref => ref.targetId),
    ...media.filter(item => !item.gallery).map(item => item.messageId)])];
    const messages = (await Promise.all(messageIds.map(id => chats.lookupMessage(id))))
      .filter((message): message is Message => message !== null);
    guard();
    const conversations = messages.flatMap(message => {
      const conversation = chats.conversation(message.conversationId);
      return conversation ? [conversation, ...(conversation.parent ? [conversation.parent] : [])] : [];
    });
    const gallery = media.map(savedGallerySource).filter((item): item is GalleryItem => item !== null);
    return {
      me: current.me, sources: {
        club: current.data, conversations, messages, gallery, today: current.today,
        listings: socials.listings, reportedListingIds: socials.myOpenReports.filter(report => report.kind === 'listing').map(report => report.targetId),
        blocks, reportedMessageIds: chats.reportedMessageIds, reportedGalleryIds: chats.reportedGalleryIds
      }
    };
  }, []);
  const bind = useCallback((cleanup = false, viewCurrent?: () => boolean) => {
    const at = source.current;
    const valid = () => current(cleanup) && (cleanup || at === source.current) && (!viewCurrent || viewCurrent());
    const guard = () => { if (!valid()) throw new SavedCollectionError('retired'); };
    guard();
    const sources = (refs: BookmarkRef[]) => readDemoSources(refs, guard);
    if (isDemo) {
      const ordinary = createDemoBookmarksApi(records, sources, undefined, { ownerId, guard, instanceFor: store.instanceFor, unbookmark: store.unbookmark });
      return {
        ordinary, list: ordinary.list, api: store.bind({ ownerId, guard, records: () => records.current, readSources: sources }), current: valid, guard,
        lookup: async (id: string) => {
          guard();
          const row = await latest.current.chat.lookupMessage(id);
          guard();
          return row;
        }
      };
    }
    const sdk = supabase();
    const pinned = bindSavedClient({ ownerId: ownerId || null, guard, storage: accountAuthStorage(), getSession: () => sdk.auth.getSession(), onRetire: retire, url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY });
    const rpc: SavedRpc = async (name, args) => {
      const client = await pinned.client();
      pinned.guard();
      const result = await client.rpc(name, args);
      pinned.guard();
      return result;
    };
    const ordinary = createBookmarksApi(async (name, args) => {
      const result = await rpc(name, args);
      pinned.guard();
      return { data: result.data, error: result.error ? friendlyError(result.error) : null };
    });
    return {
      ordinary, list: ordinary.list, api: createSavedCollectionsApi(rpc, pinned.guard), current: valid, guard: pinned.guard,
      lookup: async (id: string) => {
        const client = await pinned.client();
        pinned.guard();
        const row = await readPinnedSavedMessageRow(client, id, pinned.guard);
        pinned.guard();
        const observed = latest.current.chat;
        return !row || observed.reportedMessageIds.includes(id) || observed.blocks.some(b => b.blockerId === ownerId && b.blockedId === row.authorId) ? null : row;
      }
    };
  }, [current, isDemo, ownerId, readDemoSources, records, store, retire]);
  const [, changed] = useState(0);
  const [collections] = useState(() => createSavedCollectionsSession({
    mode: isDemo ? 'demo' : 'live', bind: () => { throw new SavedCollectionError('retired'); },
    changed: () => changed(n => n + 1)
  }));
  useLayoutEffect(() => { collections.setBinding(bind); }, [collections, bind]);

  const capture = useCallback(() => {
    const at = source.current, rows = ordinaryRevision.current, instances = collections.instanceRevision();
    return () => current() && at === source.current && rows === ordinaryRevision.current && instances === collections.instanceRevision();
  }, [current, collections]);
  const refresh = useCallback(async () => {
    if (!current()) return;
    ordinaryRevision.current++;
    collections.ordinaryChanged();
    if (collections.wantsJoined()) void collections.refreshJoined();
    await controller.refresh(() => bind().list());
  }, [current, collections, controller, bind]);
  const set = useCallback(async (ref: BookmarkRef, saved: boolean) => {
    if (!current(!saved)) return false;
    const duplicate = controller.get().pending.includes(bookmarkKey(ref));
    if (!duplicate) {
      ordinaryRevision.current++;
      collections.ordinaryChanged();
    }
    const bound = bind(!saved);
    const result = await controller.set(ref, saved, bound.ordinary.set, () => current() ? bind().list() : Promise.resolve([]));
    if (!duplicate && current()) {
      ordinaryRevision.current++;
      void collections.refresh();
    }
    if (!saved && !current() && current(true)) controller.reset();
    return result;
  }, [bind, current, controller, collections]);
  const resolve = useCallback(async (ref: BookmarkRef) => {
    const b = bind(false, capture());
    const row = await b.ordinary.resolve(ref);
    b.guard();
    return row;
  }, [bind, capture]);
  const message = useCallback(async (id: string) => {
    const b = bind(false, capture());
    const result = await readSavedMessage(id, b.ordinary.resolve, b.lookup);
    b.guard();
    return result;
  }, [bind, capture]);
  const content = useCallback(async (ref: BookmarkRef, versionId?: string) => {
    const b = bind(false, capture());
    const result = await readSavedContent(ref, b.ordinary.resolve, b.ordinary.content, versionId);
    b.guard();
    return result;
  }, [bind, capture]);

  const sourceKey = JSON.stringify([chat.albumContentRevision, chat.galleryRevision, chat.blocks, chat.reportedMessageIds,
  chat.list.map(row => [row.conversation.id, row.conversation.memberIds, row.last?.id, row.last?.body, row.last?.removed])]);
  useLayoutEffect(() => {
    source.current++;
    if (!current()) {
      controller.reset();
      if (!active.current && modeCurrent.current && authority(false)) collections.suspend();
      else collections.reset();
      return;
    }
    collections.resume();
    collections.ordinaryChanged();
    void controller.refresh(() => bind().list());
    void collections.refresh();
  }, [current, authority, controller, collections, bind, club.data, sourceKey, social.listings, social.myOpenReports, demoBlocks, foreground]);
  useLayoutEffect(() => () => {
    controller.reset();
    collections.reset();
  }, [controller, collections]);
  const snapshot = collections.get();
  const controls = useMemo(() => ({
    retainJoined: collections.retainJoined,
    refresh: async () => { if (current()) await collections.refresh(); },
    refreshJoined: async () => { if (current()) await collections.refreshJoined(); },
    check: async () => { if (current()) await collections.check(); },
    retry: async () => { if (current()) await collections.retry(); },
    consumeConfirmed: (requestId: string, collectionId: string) => current() ? collections.consumeConfirmed(requestId, collectionId) : null,
  }), [current, collections]);
  const renderAuthority = capture();
  const collectionValue = {
    ...snapshot, ...controls,
    captureView: (scope: 'index' | 'joined') => () => {
      const now = collections.get();
      if (!renderAuthority() || snapshot.pending || now.pending) return false;
      if (scope === 'joined') return snapshot.joined.phase === 'ready' && now.joined === snapshot.joined;
      return snapshot.phase === 'ready' && now.phase === 'ready' && now.index === snapshot.index;
    },
    apply: async (command: SavedCollectionCommand) => {
      if (!current() || (command.op === 'setItem' && snapshot.joined !== collections.get().joined)) return;
      await collections.apply(command);
    }
  };
  return <Context.Provider value={{
    ...state, entries: state.loading ? null : state.entries, capture, refresh, set, resolve, message, content,
    collections: collectionValue
  }}>{children}</Context.Provider>;
}

export function useMemberBookmarks(): BookmarksContextValue {
  const value = useContext(Context);
  if (!value) throw new Error('Saved needs MemberBookmarksProvider.');
  return value;
}

export function isBookmarked(state: Pick<BookmarksState, 'entries'>, ref: BookmarkRef): boolean {
  return !!state.entries?.some(entry => bookmarkKey(entry) === bookmarkKey(ref));
}
