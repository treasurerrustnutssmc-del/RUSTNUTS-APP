import type { SupabaseClient } from '@supabase/supabase-js';
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Message } from '../domain/chat';
import { bookmarkKey, type BookmarkRecord, type BookmarkRef, type BookmarkTarget } from '../domain/memberBookmarks';
import { useClub } from './ClubStore';
import { useChat } from './chat/ChatProvider';
import { createBookmarksApi } from './memberBookmarksApi';
import { createDemoBookmarksApi } from './memberBookmarksDemo';
import { readSavedMessage } from './memberBookmarksMessage';
import { createBookmarksState, type BookmarksState } from './memberBookmarksState';
import { friendlyError, supabase } from './supabase';
import { useSocial } from './social/SocialProvider';
import { DemoBlockContext } from './chat/demoBlockContext';
import type { GalleryItem } from '../domain/gallery';
import { readSavedContent, savedGallerySource, type BookmarkContent } from './memberBookmarksContent';

interface BookmarksContextValue extends BookmarksState {
  refresh(): Promise<void>;
  set(ref: BookmarkRef, saved: boolean): Promise<boolean>;
  resolve(ref: BookmarkRef): Promise<BookmarkTarget | null>;
  message(id: string): Promise<{ target: BookmarkTarget; message: Message } | null>;
  content(ref: BookmarkRef, versionId?: string): Promise<BookmarkContent | null>;
}
const Context = createContext<BookmarksContextValue | null>(null);

export function MemberBookmarksProvider({ children }: { children: React.ReactNode }) {
  const { me, isDemo } = useClub();
  const records = useRef<BookmarkRecord[]>([]);
  // A different account/approval gets no old previews, errors or pending requests.
  return <SavedSession key={`${isDemo}:${me?.id}:${me?.approval}`} records={records}>{children}</SavedSession>;
}

function SavedSession({ children, records }: { children: React.ReactNode; records: React.MutableRefObject<BookmarkRecord[]> }) {
  const club = useClub();
  const chat = useChat();
  const social = useSocial();
  const demoBlocks = useContext(DemoBlockContext);
  const latest = useRef({ club, chat, social, demoBlocks });
  useLayoutEffect(() => { latest.current = { club, chat, social, demoBlocks }; }, [club, chat, social, demoBlocks]);
  const [state, setState] = useState<BookmarksState>({ entries: null, loading: false, error: null, pending: [] });
  const [controller] = useState(() => createBookmarksState(setState));
  const readDemoSources = useCallback(async (refs: BookmarkRef[]) => {
    const { club: current, chat: chats, social: socials, demoBlocks: blocks } = latest.current;
    const media = (await Promise.all(refs.flatMap(ref => ref.kind === 'chat_media' || ref.kind === 'gallery_media' ?
      [chats.lookupMedia({ kind: ref.kind, targetId: ref.targetId })] : []))).filter(item => item !== null);
    const messageIds = [...new Set([...refs.filter(ref => ref.kind === 'message').map(ref => ref.targetId),
      ...media.filter(item => !item.gallery).map(item => item.messageId)])];
    const messages = (await Promise.all(messageIds.map(id => chats.lookupMessage(id))))
      .filter((message): message is Message => message !== null);
    const conversations = messages.flatMap(message => {
      const conversation = chats.conversation(message.conversationId);
      return conversation ? [conversation, ...(conversation.parent ? [conversation.parent] : [])] : [];
    });
    const gallery = media.map(savedGallerySource).filter((item): item is GalleryItem => item !== null);
    return { me: current.me, sources: { club: current.data, conversations, messages, gallery, today: current.today,
      listings: socials.listings, reportedListingIds: socials.myOpenReports.filter(report => report.kind === 'listing').map(report => report.targetId),
      blocks, reportedMessageIds: chats.reportedMessageIds, reportedGalleryIds: chats.reportedGalleryIds } };
  }, []);
  const getApi = useCallback(() => club.isDemo ? createDemoBookmarksApi(records, readDemoSources) : createBookmarksApi(async (name, args) => {
    const result = await (supabase() as unknown as SupabaseClient).rpc(name, args);
    return { data: result.data, error: result.error ? friendlyError(result.error) : null };
  }), [club.isDemo, records, readDemoSources]);
  const refresh = useCallback(() => controller.refresh(() => getApi().list()), [getApi, controller]);
  const set = useCallback((ref: BookmarkRef, saved: boolean) => {
    const api = getApi();
    return controller.set(ref, saved, api.set, api.list);
  }, [getApi, controller]);
  const resolve = useCallback((ref: BookmarkRef) => getApi().resolve(ref), [getApi]);
  const message = useCallback(async (id: string) => {
    const api = getApi();
    return readSavedMessage(id, api.resolve, latest.current.chat.lookupMessage);
  }, [getApi]);
  const content = useCallback(async (ref: BookmarkRef, versionId?: string) => {
    const api = getApi();
    return readSavedContent(ref, api.resolve, api.content, versionId);
  }, [getApi]);
  const sourceKey = `${chat.galleryRevision}#${chat.blocks.map(block => `${block.blockerId}:${block.blockedId}`).join('|')}#${chat.reportedMessageIds.join('|')}#${chat.list.map(row => `${row.conversation.id}:${row.conversation.memberIds.join(',')}:${row.last?.id}:${row.last?.body}:${row.last?.removed}`).join('|')}`;
  useEffect(() => {
    if (club.me?.approval === 'approved') void refresh();
    else controller.reset();
  }, [refresh, controller, club.me?.approval, club.data, sourceKey, social.listings, social.myOpenReports, demoBlocks, chat.lookupMedia]);
  useEffect(() => () => controller.reset(), [controller]);
  return <Context.Provider value={{ ...state, refresh, set, resolve, message, content }}>{children}</Context.Provider>;
}

export function useMemberBookmarks(): BookmarksContextValue {
  const value = useContext(Context);
  if (!value) throw new Error('Saved needs MemberBookmarksProvider.');
  return value;
}

export function isBookmarked(state: Pick<BookmarksState, 'entries'>, ref: BookmarkRef): boolean {
  return !!state.entries?.some(entry => bookmarkKey(entry) === bookmarkKey(ref));
}
