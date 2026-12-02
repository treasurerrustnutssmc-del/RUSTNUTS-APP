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

interface BookmarksContextValue extends BookmarksState {
  refresh(): Promise<void>;
  set(ref: BookmarkRef, saved: boolean): Promise<boolean>;
  resolve(ref: BookmarkRef): Promise<BookmarkTarget | null>;
  message(id: string): Promise<{ target: BookmarkTarget; message: Message } | null>;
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
  const latest = useRef({ club, chat });
  useLayoutEffect(() => { latest.current = { club, chat }; }, [club, chat]);
  const [state, setState] = useState<BookmarksState>({ entries: null, loading: false, error: null, pending: [] });
  const [controller] = useState(() => createBookmarksState(setState));
  const readDemoSources = useCallback(async (refs: BookmarkRef[]) => {
    const { club: current, chat: chats } = latest.current;
    const messages = (await Promise.all(refs.filter(ref => ref.kind === 'message').map(ref => chats.lookupMessage(ref.targetId))))
      .filter((message): message is Message => message !== null);
    const conversations = messages.flatMap(message => {
      const conversation = chats.conversation(message.conversationId);
      return conversation ? [conversation, ...(conversation.parent ? [conversation.parent] : [])] : [];
    });
    return { me: current.me, sources: { club: current.data, conversations, messages,
      blocks: chats.blocks, reportedMessageIds: chats.reportedMessageIds } };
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
  const sourceKey = `${chat.blocks.map(block => `${block.blockerId}:${block.blockedId}`).join('|')}#${chat.reportedMessageIds.join('|')}#${chat.list.map(row => `${row.conversation.id}:${row.conversation.memberIds.join(',')}:${row.last?.id}:${row.last?.body}:${row.last?.removed}`).join('|')}`;
  useEffect(() => {
    if (club.me?.approval === 'approved') void refresh();
    else controller.reset();
  }, [refresh, controller, club.me?.approval, club.data, sourceKey]);
  useEffect(() => () => controller.reset(), [controller]);
  return <Context.Provider value={{ ...state, refresh, set, resolve, message }}>{children}</Context.Provider>;
}

export function useMemberBookmarks(): BookmarksContextValue {
  const value = useContext(Context);
  if (!value) throw new Error('Saved needs MemberBookmarksProvider.');
  return value;
}

export function isBookmarked(state: Pick<BookmarksState, 'entries'>, ref: BookmarkRef): boolean {
  return !!state.entries?.some(entry => bookmarkKey(entry) === bookmarkKey(ref));
}
