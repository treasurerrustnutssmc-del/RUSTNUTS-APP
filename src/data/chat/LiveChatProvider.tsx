// Live build: the club's chats in Supabase. Row-level security and the database's chat actions
// decide who reads and does what; the app checks the same rules first only so members get a clear
// message without a round trip. New and changed messages arrive through Realtime.

import type { SupabaseClient } from '@supabase/supabase-js';
import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { addProblem as galleryAddProblem, GALLERY_FOLDER } from '../../domain/gallery';
import { chatTitle, EDIT_TOO_LATE, editProblem, memberProblem, postProblem, withParent, type Block, type Conversation, type Message } from '../../domain/chat';
import { cleanAnswers, endPollProblem, startPollProblem, voteProblem } from '../../domain/chatPolls';
import { NotAllowedError, useClub } from '../clubContext';
import { appMode } from '../reviewMode';
import { createHomeSafeLiveApi } from '../homeSafeLive';
import { assertHomeSafeCurrent, LiveHomeSafeLifetime, type HomeSafeCapability } from '../homeSafeLifetime';
import type { HomeSafeGuard } from './homeSafeApi';
import { accountAuthStorage, friendlyError, supabase } from '../supabase';
import {
  ChatContext,
  receiptChatMember,
  type Attachment,
  type ChatContextValue,
  type ChatSummary,
  type LinkPreview,
  type MediaSource,
} from './chatContext';
import { sortSummaries, withoutBlocked } from './chatList';
import { photoPageRequest } from './photoCursor';
import { createGallerySearchApi, readGalleryReportedMessages } from './gallerySearchApi';
import {
  MESSAGE_FIELDS, POLL_FIELDS,
  goneMedia,
  mergeMessages,
  toConversation,
  toFeedItem,
  toGalleryItem,
  toMessage,
  toReport,
  toRide,
  toSeenRead,
  toSummaryParts,
  uploadName,
  type ChatJson,
  type ChatListJson,
  type FeedJson,
  type MessageRow,
  type ReportJson,
  type RideJson,
  type SeenRow,
} from './liveChat';
import type { SeenRead } from '../../domain/chatSeen';
import { prepareUpload, prepareVoiceUpload, type Upload } from './media';
import { galleryOwnerAction } from './galleryOwnerAction';
import { galleryTransport } from './galleryTransport';
import { beginLiveAlbumExport, beginLiveArchivePhotos, type LiveOptions } from './albumExportLive';
import { useAlbumContentRevision } from './albumExportSource';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../config';
import { submitGalleryBatch, type GallerySubmissionClient } from './gallerySubmissionApi';
import { useGallerySessions } from './useGallerySessions';
import { GALLERY_ACCOUNT_CHANGED, type GalleryGuard } from '../../domain/gallerySubmission';
import { clearChatNotifications } from '../clearChatNotifications';
import { createGalleryRemovalApi } from '../galleryRemovalApi';
import * as Crypto from 'expo-crypto';
import { createGalleryUploadNamespace } from '../../domain/galleryUploadJournal';
import { galleryUploadRuntime } from '../galleryUploadRuntime';
import { createGalleryUploadStage } from './galleryUploadStage';
import { validateGalleryRecoveryOwner } from './galleryRecoveryOwner';
import { useGalleryRemovalCapability, useGalleryRemovalHub } from '../galleryRemovalContext';

const PAGE = 40;
const BUCKET = 'chat-media';
// Before the polls paste there's no poll table, and the app says so instead of trying.
const POLLS_OFF = 'Polls aren’t switched on yet. Try again later.';
// A signed address keeps working until it runs out, even after the photo is removed, so they're
// short: five minutes, used for four. Removing a message also throws away its addresses here.
const URL_LIFE_S = 300;
const URL_KEEP_MS = 4 * 60_000;
// A link that got no answer (a dropped connection, a slow site) is tried again after this long.
const PREVIEW_RETRY_MS = 10 * 60_000;
// Someone else opening a chat sends nothing to this phone, so Seen by is fetched again this often while a chat is open.
const SEEN_EVERY_MS = 30_000;
const CONVERSATION_FIELDS = 'id, kind, chapter_id, ride_id, committee, pinned_message_id, conversation_members(member_id)';
// From the chat topics paste on, a chat opened before the list arrives (from a push) also needs these.
const TOPIC_FIELDS = `${CONVERSATION_FIELDS}, name, created_by, parent_id, closed_at, closed_by`;

// The chat tables and actions aren't in the generated types yet, so they go through an untyped client.
const db = () => supabase() as unknown as SupabaseClient;

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw friendlyError(error);
  return data as T;
}

/** The database has no poll tables yet (before the polls paste), rather than any other failure. */
const noPolls = (error: { code?: string; message?: string }) =>
  error.code === 'PGRST200' || /message_polls|relationship/i.test(error.message ?? '');

/** A poll action, saying so plainly when the club's database doesn't have polls yet. */
async function pollRpc(fn: string, args: Record<string, unknown>): Promise<void> {
  const { error } = await db().rpc(fn, args);
  if (!error) return;
  if (/could not find the function|schema cache|does not exist/i.test(error.message ?? '')) throw new Error(POLLS_OFF);
  throw friendlyError(error);
}

/** Storage says "too large" or "quota" in its own words; members get ours. */
function uploadError(error: { message?: string; statusCode?: string }, contentType: string): Error {
  const msg = error.message ?? '';
  // Before the voice notes paste, the club's storage doesn't take recordings yet.
  if (/mime|type.*not supported/i.test(msg) && contentType.startsWith('audio/')) return new Error('Voice notes aren’t switched on yet. Try again later.');
  if (/maximum allowed size|too large|413/i.test(msg)) return new Error('That file is over 50 MB.');
  if (/quota|storage limit|exceeded/i.test(msg)) return new Error('The club’s photo space is full. Let the board know.');
  if (/mime|type.*not supported/i.test(msg)) return new Error('Only photos and videos can go in.');
  return friendlyError(error);
}

type ReceiptChatRead<T> = {
  started: number;
  published: number;
  evidence?: { current: HomeSafeGuard; value: T };
};

function publishReceiptChatRead<T>(read: ReceiptChatRead<T>, serial: number, current: HomeSafeGuard, value: T) {
  if (serial <= read.published || !current()) return;
  read.published = serial;
  read.evidence = { current, value };
}

export function LiveChatProvider({ children }: { children: React.ReactNode }) {
  const { data: club, me } = useClub();
  const [rawList, setRawList] = useState<Omit<ChatSummary, 'title'>[]>([]);
  const [ready, setReady] = useState(false);
  // Reads commit to this snapshot before React schedules its corresponding view.
  const [visibility, setVisibility] = useState(() => ({ pages: {} as Record<string, Message[]>, blocks: [] as Block[],
    reportedMessageIds: [] as string[], reportedGalleryIds: [] as string[] }));
  const accepted = useRef(visibility);
  const { pages, blocks, reportedMessageIds, reportedGalleryIds } = visibility;
  // Edits are on once the club's database sends edited_at with its messages (the chat edit paste).
  const editsOn = useMemo(() => Object.values(pages).some((msgs) => msgs.some((m) => m.editedAt !== undefined)), [pages]);
  const [older, setOlder] = useState<Record<string, boolean>>({});
  // Chats whose newest page has arrived since they were last opened: a page kept from an earlier
  // visit misses what came in since, and Open where I left off counts back from the newest.
  const [fresh, setFresh] = useState<Record<string, boolean>>({});
  const [seen, setSeen] = useState<Record<string, SeenRead[]>>({});
  const [galleryEpoch, setGalleryEpoch] = useState(0);
  const removalHub = useGalleryRemovalHub();
  // Chats opened from somewhere other than the list (a ride outside its week, a photo, a report).
  const [extra, setExtra] = useState<Record<string, Conversation>>({});
  // Receipts require current list and block evidence. The auxiliary ordinary-chat cache may outlive a row.
  const receiptListRead = useRef<ReceiptChatRead<Conversation[]>>({ started: 0, published: 0 });
  const receiptBlockRead = useRef<ReceiptChatRead<Block[]>>({ started: 0, published: 0 });
  const assetBlocks = useRef({ serial: 0, revision: 0, signature: null as string | null, current: (): boolean => false });
  const [, showAssetBlocks] = useState(0);
  const acceptAssetBlocks = useCallback((serial: number, guard: () => boolean, rows: Block[] | null) => {
    const field = assetBlocks.current;
    if (serial < field.serial || !guard()) return;
    const signature = rows === null ? null : JSON.stringify(rows);
    const changed = signature !== field.signature || !field.current();
    field.serial = serial; field.signature = signature; field.current = guard;
    if (changed) { field.revision++; showAssetBlocks(field.revision); }
  }, []);
  const openChats = useRef(new Map<string, number>());
  const listed = useRef(new Map<string, string | null>());
  const urls = useRef(new Map<string, { url: Promise<string>; until: number }>());
  const previews = useRef(new Map<string, { preview: LinkPreview | null; until: number }>());
  const meId = me?.id ?? null;

  const lifetime = useContext(LiveHomeSafeLifetime);
  if (!lifetime) throw new Error('Live chat needs the live club lifetime.');
  const sessionKey = useSyncExternalStore(lifetime.subscribe, lifetime.revision, lifetime.revision);
  const gallerySessionKey = useSyncExternalStore(lifetime.subscribeIdentity, lifetime.identityRevision, lifetime.identityRevision);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    const offMode = appMode.onSwitch(lifetime.end);
    return () => { mounted.current = false; offMode(); };
  }, [lifetime]);
  const [homeSafeLive] = useState(() => createHomeSafeLiveApi({
    url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY, auth: db().auth,
    storage: accountAuthStorage(), scope: lifetime.scope,
  }));
  const captureHomeSafe = useCallback(() => {
    const storageAndSession = homeSafeLive.capture();
    return () => mounted.current && lifetime.matches(meId, sessionKey) && storageAndSession();
  }, [homeSafeLive, lifetime, meId, sessionKey]);
  const beginRemoval = useCallback(() => {
    const identity = lifetime.captureIdentity(); const storage = accountAuthStorage().capture();
    const guard = () => {
      if (!mounted.current || !lifetime.owns(meId) || lifetime.identityRevision() !== gallerySessionKey || !identity()) throw new Error(GALLERY_ACCOUNT_CHANGED);
      storage();
      const problem = memberProblem(lifetime.currentRecipient(me ?? undefined) ?? null); if (problem) throw new Error(problem);
    };
    guard(); return guard;
  }, [lifetime, me, meId, gallerySessionKey]);
  const galleryProjection = JSON.stringify([reportedGalleryIds, blocks, club.positions, reportedMessageIds,
    Object.values(pages).flatMap(messages => messages.filter(m => m.removedAt).map(m => m.id))]);
  const albumContent = useAlbumContentRevision(galleryProjection);
  const retireAlbum = albumContent.retire;
  const publishVisibility = useCallback((next: typeof visibility, changed: boolean) => {
    accepted.current = next;
    if (changed) retireAlbum();
    setVisibility(next);
  }, [retireAlbum]);
  const refreshGalleryCache = useCallback(() => { urls.current.clear(); setGalleryEpoch(n => n + 1); }, []);
  const invalidateGallery = useCallback(() => { retireAlbum(); refreshGalleryCache(); }, [retireAlbum, refreshGalleryCache]);
  useEffect(() => lifetime.onErase(id => removalHub.registry.forget(id)), [lifetime, removalHub]);

  const loadList = useCallback(async (current?: HomeSafeGuard) => {
    const read = receiptListRead.current;
    const serial = ++read.started;
    const receiptCurrent = captureHomeSafe();
    const rows = (await rpc<ChatListJson[]>('chat_list')) ?? [];
    if (current && !current()) return;
    const summaries = rows.map(toSummaryParts);
    publishReceiptChatRead(read, serial, receiptCurrent, summaries.map(summary => summary.conversation));
    const lastRemoved = new Map(rows.map(row => [row.id, row.kind === 'ride' && row.last?.removed ? row.last.id : null]));
    if ([...lastRemoved].some(([chatId, id]) => id && listed.current.get(chatId) !== id)) retireAlbum();
    listed.current = lastRemoved;
    setRawList(summaries);
    setReady(true);
  }, [captureHomeSafe, retireAlbum]);

  const loadMyReports = useCallback(async () => {
    const current = captureHomeSafe();
    const mine = (await rpc<{ kind: string; target_id: string }[]>('my_open_reports')) ?? [];
    if (!current()) return;
    const before = accepted.current;
    const messages = mine.filter(r => r.kind === 'message').map(r => r.target_id).sort();
    const gallery = mine.filter(r => r.kind === 'gallery_media').map(r => r.target_id).sort();
    if (JSON.stringify(messages) !== JSON.stringify(before.reportedMessageIds) || JSON.stringify(gallery) !== JSON.stringify(before.reportedGalleryIds))
      publishVisibility({ ...before, reportedMessageIds: messages, reportedGalleryIds: gallery }, true);
  }, [captureHomeSafe, publishVisibility]);
  const removalApi = useMemo(() => {
    // The factory retains begin/checkOwner; it never reads current authority during render.
    // eslint-disable-next-line react-hooks/refs
    const api = createGalleryRemovalApi({ ownerId: meId ?? '', url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY,
      begin: beginRemoval, checkOwner: async guard => {
        guard(); const { data, error } = await db().auth.getSession(); guard();
        if (error || !data.session || data.session.user.id !== meId) throw new Error(GALLERY_ACCOUNT_CHANGED);
        return { id: data.session.user.id, accessToken: data.session.access_token };
      } });
    return { ...api, request: async (...args: Parameters<typeof api.request>) => {
      const status = await api.request(...args);
      const before = accepted.current;
      if (!status.outcome && !before.reportedGalleryIds.includes(status.targetId)) {
        publishVisibility({ ...before, reportedGalleryIds: [...before.reportedGalleryIds, status.targetId].sort() }, false);
      }
      invalidateGallery(); return status;
    } };
  }, [meId, beginRemoval, invalidateGallery, publishVisibility]);
  const galleryRemoval = useGalleryRemovalCapability(meId, removalApi, beginRemoval, gallerySessionKey);
  const loadBlocks = useCallback(async () => {
    const read = receiptBlockRead.current;
    const serial = ++read.started;
    const receiptCurrent = captureHomeSafe();
    const identity = lifetime.captureIdentity();
    const assetCurrent = () => mounted.current && lifetime.owns(meId) && identity();
    if (!assetCurrent()) return;
    const { data, error } = await Promise.resolve(db().from('member_blocks').select('blocker_id, blocked_id'))
      .catch(error => ({ data: null, error }));
    if (!assetCurrent() || serial < assetBlocks.current.serial) return;
    if (error) { acceptAssetBlocks(serial, assetCurrent, null); throw friendlyError(error); }
    const rows = (data ?? []).map((b: { blocker_id: string; blocked_id: string }) => ({ blockerId: b.blocker_id, blockedId: b.blocked_id }))
      .sort((a: Block, b: Block) => a.blockerId.localeCompare(b.blockerId) || a.blockedId.localeCompare(b.blockedId));
    acceptAssetBlocks(serial, assetCurrent, data ? rows : null);
    if (data) publishReceiptChatRead(read, serial, receiptCurrent, rows);
    const before = accepted.current;
    if (JSON.stringify(rows) !== JSON.stringify(before.blocks)) publishVisibility({ ...before, blocks: rows }, true);
  }, [captureHomeSafe, publishVisibility, lifetime, meId, acceptAssetBlocks]);

  const publishMessages = useCallback((chatId: string, incoming: Message[]) => {
    const before = accepted.current, previous = before.pages[chatId] ?? [];
    const byId = new Map(previous.map(m => [m.id, m]));
    const changed = incoming.some(message => {
      const old = byId.get(message.id);
      if (!!message.removedAt !== !!old?.removedAt) return true;
      return !!old?.media.length && (old.authorId !== message.authorId || old.createdAt !== message.createdAt ||
        JSON.stringify(old.media) !== JSON.stringify(message.media));
    });
    for (const path of goneMedia(previous, incoming)) urls.current.delete(path);
    publishVisibility({ ...before, pages: { ...before.pages, [chatId]: mergeMessages(previous, incoming) } }, changed);
  }, [publishVisibility]);

  // Whether the club's database has polls yet: unknown until a page has asked.
  const pollsLive = useRef<boolean | null>(null);
  const loadPage = useCallback(async (chatId: string, before?: string, current?: HomeSafeGuard) => {
    const ask = (fields: string) => {
      let query = db().from('messages').select(fields).eq('conversation_id', chatId);
      if (before) query = query.lt('created_at', before);
      return query.order('created_at', { ascending: false }).limit(PAGE);
    };
    let { data, error } = await ask(pollsLive.current === false ? MESSAGE_FIELDS : POLL_FIELDS);
    if (current && !current()) return;
    if (error && pollsLive.current !== false && noPolls(error)) {
      // Before the polls paste the embed is refused: ask again without it.
      ({ data, error } = await ask(MESSAGE_FIELDS));
      if (current && !current()) return;
      if (!error) pollsLive.current = false;
    } else if (!error && pollsLive.current === null) pollsLive.current = true;
    if (error) throw friendlyError(error);
    const incoming = ((data ?? []) as unknown as MessageRow[]).map(toMessage);
    publishMessages(chatId, incoming);
    // The first page says whether there's more behind it; later pages say when the start is reached.
    setOlder((o) => (before || o[chatId] === undefined ? { ...o, [chatId]: incoming.length === PAGE } : o));
    if (!before) setFresh((f) => (f[chatId] ? f : { ...f, [chatId]: true }));
  }, [publishMessages]);

  // One message afresh (a poll after a vote), wherever it is in the chat: the newest page may not reach it.
  const loadOne = useCallback(async (chatId: string, messageId: string) => {
    const { data, error } = await db().from('messages').select(POLL_FIELDS).eq('id', messageId).maybeSingle();
    if (!error && !data) retireAlbum();
    if (error || !data) return loadPage(chatId);
    publishMessages(chatId, [toMessage(data as unknown as MessageRow)]);
  }, [loadPage, publishMessages, retireAlbum]);

  const loadConversation = useCallback(async (chatId: string) => {
    let { data, error } = await db().from('conversations').select(TOPIC_FIELDS).eq('id', chatId).maybeSingle();
    // Before the topics paste those columns aren't there yet.
    if (error) ({ data, error } = await db().from('conversations').select(CONVERSATION_FIELDS).eq('id', chatId).maybeSingle());
    if (error || !data) return;
    const row = data as ChatJson & { conversation_members: { member_id: string }[] };
    setExtra((x) => ({ ...x, [chatId]: toConversation({ ...row, member_ids: row.conversation_members.map((m) => m.member_id) }) }));
  }, []);

  // Before the Seen by paste the database has no chat_seen: the line just doesn't show.
  // Only the newest ask for a chat counts, so a slow older answer can't undo a seen. Nothing changes
  // (no re-render) when the answer is the same; a refusal (no longer in the chat) clears it.
  const seenAsk = useRef(new Map<string, number>());
  const loadSeen = useCallback(async (chatId: string) => {
    const ask = (seenAsk.current.get(chatId) ?? 0) + 1;
    seenAsk.current.set(chatId, ask);
    const rows = await rpc<SeenRow[]>('chat_seen', { p_chat: chatId }).catch(() => null);
    if (seenAsk.current.get(chatId) !== ask) return;
    setSeen((x) => {
      if (!rows) {
        if (!(chatId in x)) return x;
        const { [chatId]: _gone, ...rest } = x;
        return rest;
      }
      const next = rows.map(toSeenRead);
      return JSON.stringify(x[chatId]) === JSON.stringify(next) ? x : { ...x, [chatId]: next };
    });
  }, []);

  const markRead = useCallback(
    (chatId: string) =>
      rpc('mark_chat_read', { p_chat: chatId }).then(
        () => {
          setRawList((list) => list.map((s) => (s.conversation.id === chatId ? { ...s, unread: 0 } : s)));
          void clearChatNotifications(chatId);
        },
        () => undefined,
      ),
    [],
  );

  // ChatProvider gives each signed-in person a fresh provider, so this only loads.
  useEffect(() => {
    if (!meId) return;
    Promise.resolve()
      .then(() => Promise.all([loadList(), loadBlocks(), loadMyReports()]))
      .catch(() => setReady(true));
  }, [meId, loadList, loadBlocks, loadMyReports]);

  // One Realtime feed for every chat this person can read; a burst of changes means one refetch.
  useEffect(() => {
    if (!meId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const catchUp = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const open = [...openChats.current.keys()];
        for (const chatId of open) loadPage(chatId).catch(() => undefined);
        // Open chats are marked read before the list is fetched, so their counts don't come back. Not
        // while the app is in the background: nobody's looking, and the club would hold back pushes.
        const looking = AppState.currentState === 'active' ? open : [];
        Promise.all(looking.map(markRead)).then(() => loadList()).catch(() => undefined);
      }, 300);
    };
    // Also catch up whenever the feed (re)connects and when the app comes back to the front, since
    // nothing arrives while the phone sleeps.
    const channel = db()
      .channel(`chat:${meId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, catchUp)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') catchUp();
      });
    const awake = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      // The polls paste may have gone in while the app was away.
      if (pollsLive.current === false) pollsLive.current = null;
      catchUp();
    });
    const seenTimer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      for (const chatId of openChats.current.keys()) void loadSeen(chatId);
    }, SEEN_EVERY_MS);
    return () => {
      clearInterval(seenTimer);
      if (timer) clearTimeout(timer);
      awake.remove();
      db().removeChannel(channel);
    };
  }, [meId, loadList, loadPage, markRead, loadSeen]);

  const list = useMemo(() => {
    // A topic comes with its chat, so the rules can look through it.
    const all = rawList.map((s) => s.conversation);
    return sortSummaries(rawList.map((s) => {
      const conversation = withParent(s.conversation, all)!;
      return { ...s, conversation, title: chatTitle(conversation, me, club, s.ride) };
    }));
  }, [rawList, me, club]);
  const conversation = (chatId: string) =>
    list.find((s) => s.conversation.id === chatId)?.conversation ?? withParent(extra[chatId], [...list.map((s) => s.conversation), ...Object.values(extra)]);

  const open = useCallback(
    (chatId: string) => {
      openChats.current.set(chatId, (openChats.current.get(chatId) ?? 0) + 1);
      setFresh((f) => (f[chatId] ? { ...f, [chatId]: false } : f));
      if (!listed.current.has(chatId)) loadConversation(chatId).catch(() => undefined);
      loadPage(chatId).catch(() => undefined);
      markRead(chatId);
      void loadSeen(chatId);
      return () => {
        const n = (openChats.current.get(chatId) ?? 1) - 1;
        if (n > 0) openChats.current.set(chatId, n);
        else openChats.current.delete(chatId);
      };
    },
    [loadPage, markRead, loadConversation, loadSeen],
  );

  const after = async (chatId?: string) => {
    await Promise.all([
      loadList(),
      chatId ? loadPage(chatId) : Promise.resolve(),
      chatId && !listed.current.has(chatId) ? loadConversation(chatId) : Promise.resolve(),
    ]);
  };

  const chatOf = (messageId: string) =>
    Object.entries(pages).find(([, msgs]) => msgs.some((m) => m.id === messageId))?.[0];

  const upload = async (chatId: string, file: Upload, uploaded: string[], client = db()): Promise<string> => {
    const path = uploadName(chatId, file.contentType);
    const { error } = await client.storage.from(BUCKET).upload(path, file.bytes, { contentType: file.contentType, upsert: false });
    if (error) throw uploadError(error, file.contentType);
    uploaded.push(path);
    return path;
  };

  const send = async (chatId: string, body: string, attachments: Attachment[], replyToId: string | null) => {
    const conv = conversation(chatId);
    const replyTo = replyToId ? pages[chatId]?.find((m) => m.id === replyToId) ?? null : null;
    const kinds = attachments.map((a) => ({ kind: a.kind, durationMs: a.kind === 'gif' ? null : a.durationMs }));
    const cant = postProblem(me, conv, body, kinds, club, blocks, replyTo);
    if (cant) throw new NotAllowedError(cant);
    const uploaded: string[] = [];
    try {
      const media = [];
      for (const a of attachments) {
        if (a.kind === 'gif') {
          media.push({ kind: 'gif', path: a.url, width: a.width, height: a.height });
          continue;
        }
        if (a.kind === 'voice') {
          const path = await upload(chatId, await prepareVoiceUpload(a), uploaded);
          media.push({ kind: 'voice', path, posterPath: null, width: 0, height: 0, durationMs: Math.round(a.durationMs) });
          continue;
        }
        const prepared = await prepareUpload(a);
        const path = await upload(chatId, prepared.file, uploaded);
        const posterPath = prepared.poster ? await upload(chatId, prepared.poster, uploaded) : null;
        media.push({
          kind: a.kind, path, posterPath, width: Math.round(prepared.file.width), height: Math.round(prepared.file.height),
          durationMs: a.durationMs === null ? null : Math.round(a.durationMs),
        });
      }
      await rpc('send_message', { p_chat: chatId, p_body: body, p_media: media, p_reply_to: replyToId });
    } catch (e) {
      // Nothing half-sent: files that went up for a message that didn't are taken down again.
      if (uploaded.length) db().storage.from(BUCKET).remove(uploaded).then(() => undefined, () => undefined);
      throw e instanceof Error ? e : friendlyError(e as { message?: string });
    }
    await after(chatId);
  };

  const checkGalleryOwner = useCallback(async (guard: GalleryGuard) => {
    guard();
    const { data, error } = await db().auth.getSession();
    guard();
    if (error || data.session?.user.id !== me?.id) throw new Error(GALLERY_ACCOUNT_CHANGED);
    return galleryTransport(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, data.session!.access_token, guard);
  }, [me?.id]);

  // One request per chat file; gallery always checks current storage access.
  const mediaUrl = useCallback(async (path: string): Promise<MediaSource> => {
    if (path.startsWith(`${GALLERY_FOLDER}/`)) {
      const guard = beginRemoval();
      const client = await checkGalleryOwner(guard); guard();
      const { data, error } = await client.storage.from(BUCKET).createSignedUrl(path, URL_LIFE_S); guard();
      if (error || !data) throw friendlyError(error);
      return data.signedUrl;
    }
    if (path.startsWith('https://')) return path;
    const kept = urls.current.get(path);
    if (kept && kept.until > Date.now()) return kept.url;
    const url = db()
      .storage.from(BUCKET)
      .createSignedUrl(path, URL_LIFE_S)
      .then(({ data, error }) => {
        if (error || !data) throw friendlyError(error);
        return data.signedUrl;
      });
    urls.current.set(path, { url, until: Date.now() + URL_KEEP_MS });
    url.catch(() => urls.current.delete(path));
    return url;
  }, [beginRemoval, checkGalleryOwner]);

  const linkPreview = useCallback(async (url: string): Promise<LinkPreview | null> => {
    const kept = previews.current.get(url);
    if (kept && kept.until > Date.now()) return kept.preview;
    const { data, error } = await db().functions.invoke('link-preview', { body: { url } });
    // A link without a card is fine. A real answer is kept; no answer is tried again later.
    const preview = error ? null : (data as { preview?: LinkPreview | null } | null)?.preview ?? null;
    previews.current.set(url, { preview, until: error ? Date.now() + PREVIEW_RETRY_MS : Infinity });
    return preview;
  }, []);

  const reports = useCallback(async () => ((await rpc<ReportJson[]>('chat_reports')) ?? []).map(toReport), []);

  const [uploadRuntime] = useState(galleryUploadRuntime);
  const uploadRevision = useSyncExternalStore(uploadRuntime.subscribe, uploadRuntime.revision, uploadRuntime.revision);
  const uploadNamespace = useMemo(() => meId ? createGalleryUploadNamespace(SUPABASE_URL, meId) : null, [meId]);
  const durable = useMemo(() => {
    if (!uploadRuntime.adapters || !uploadNamespace) return undefined;
    return { namespace: uploadNamespace, ...uploadRuntime.adapters,
      stage: createGalleryUploadStage({ namespace: uploadNamespace, files: uploadRuntime.adapters.files, client: checkGalleryOwner,
        digest: async bytes => Array.from(new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes)), n => n.toString(16).padStart(2, '0')).join('') }),
      validateRecovery: async (guard: GalleryGuard) => {
        await validateGalleryRecoveryOwner({ url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY, session: async () => {
          guard(); const { data, error } = await db().auth.getSession(); guard();
          return !error && data.session ? { ownerId: data.session.user.id, token: data.session.access_token } : null;
        } }, meId!, guard);
      },
    };
  }, [uploadRuntime, uploadNamespace, checkGalleryOwner, meId]);
  const { gallerySession, galleryUnsettled, galleryRecovery } = useGallerySessions(me, true, {
    begin: id => {
      if (id !== meId) throw new Error(GALLERY_ACCOUNT_CHANGED);
      const identity = beginRemoval();
      return uploadNamespace ? uploadRuntime.capture(uploadNamespace, identity) : identity;
    },
    durable,
    validate: async (draft, guard) => {
      const client = await checkGalleryOwner(guard); guard();
      const cant = galleryAddProblem(me, { ...draft, count: draft.files.length }, null);
      if (cant) throw new NotAllowedError(cant);
      if (draft.requireRecentAlbum && draft.rideId) {
        const { data: albums, error } = await client.rpc('gallery_albums'); guard();
        if (error) throw friendlyError(error);
        if (!Array.isArray(albums)) throw new Error('Albums could not be checked. Try again.');
        if (!albums.some(album => album.id === draft.rideId)) throw new Error('That album is no longer available. Choose an album again.');
      }
    },
    stage: async (file, guard) => {
      const uploaded: string[] = [];
      try {
        const prepared = await galleryOwnerAction(guard, checkGalleryOwner, () => prepareUpload(file.media)); guard();
        const folder = `${GALLERY_FOLDER}/${me!.id}`;
        const path = await galleryOwnerAction(guard, checkGalleryOwner, client => upload(folder, prepared.file, uploaded, client)); guard();
        const poster_path = prepared.poster ? await galleryOwnerAction(guard, checkGalleryOwner, client => upload(folder, prepared.poster!, uploaded, client)) : null; guard();
        return { kind: file.media.kind, path, poster_path, width: Math.round(prepared.file.width), height: Math.round(prepared.file.height),
          duration_ms: file.media.durationMs === null ? null : Math.round(file.media.durationMs) };
      } catch (error) {
        // Publication has not started: only this failed file's known unlisted pieces may be tidied.
        try { await galleryOwnerAction(guard, checkGalleryOwner, async client => { if (uploaded.length) await client.storage.from(BUCKET).remove(uploaded); }); } catch { /* The new account must never clean the old one's files. */ }
        throw error;
      }
    },
    publish: async (attempt, guard) => {
      return galleryOwnerAction(guard, checkGalleryOwner, client => submitGalleryBatch(client as unknown as GallerySubmissionClient, attempt));
    },
    discard: async (items, guard) => {
      const paths = items.flatMap(item => [item.path, ...(item.poster_path ? [item.poster_path] : [])]);
      const { error } = await galleryOwnerAction(guard, checkGalleryOwner, async client => client.storage.from(BUCKET).remove(paths));
      guard(); if (error) throw friendlyError(error);
    },
  }, `${gallerySessionKey}:${uploadRevision}`);

  const homeSafe = useMemo<HomeSafeCapability>(() => {
    const operationGuard = (tap?: HomeSafeGuard) => {
      const provider = captureHomeSafe();
      return () => provider() && (!tap || tap());
    };
    return {
      sessionKey, capture: captureHomeSafe,
      async sendHomeSafe(intent, tap) {
        const current = operationGuard(tap);
        const receipt = await homeSafeLive.sendHomeSafe(intent, current);
        assertHomeSafeCurrent(current);
        // The transaction already returned its receipt. Updating ordinary views is best effort.
        void loadList(current).catch(() => {});
        for (const item of receipt.items) {
          if (item.conversationId && openChats.current.has(item.conversationId)) {
            void loadPage(item.conversationId, undefined, current).catch(() => {});
          }
        }
        return receipt;
      },
      async checkHomeSafe(requestId, tap) {
        const current = operationGuard(tap);
        const receipt = await homeSafeLive.checkHomeSafe(requestId, current);
        assertHomeSafeCurrent(current);
        return receipt;
      },
    };
  }, [sessionKey, homeSafeLive, captureHomeSafe, loadList, loadPage]);

  const photoOptions = (rideId: string | null): LiveOptions => {
    const participation = beginRemoval(), session = lifetime.captureSessionIdentity(), content = albumContent.capture(rideId);
    const storage = accountAuthStorage(), sdk=db();
    return { ownerId: meId ?? '', identity: storage.sessionIdentity, assertBearer: storage.assertBearer,
      url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY, getSession: () => sdk.auth.getSession(),
      localCredits: content, guard: () => { participation(); content.guard(); assertHomeSafeCurrent(session); } };
  };

  const value: ChatContextValue = {
    homeSafe,
    beginAlbumExport: (rideId, screenGuard) => beginLiveAlbumExport(photoOptions(rideId), rideId, screenGuard),
    beginArchivePhotos: screenGuard => beginLiveArchivePhotos(photoOptions(null), screenGuard),
    captureAssetBlockEvidence: () => {
      const field = assetBlocks.current, revision = field.revision;
      return () => field.revision === revision && field.signature !== null && field.current();
    },
    refreshAssetBlockEvidence: loadBlocks,
    resolveReceiptChat: item => {
      const list = receiptListRead.current.evidence;
      const blocks = receiptBlockRead.current.evidence;
      if (!captureHomeSafe()() || !list?.current() || !blocks?.current()) return null;
      const recipient = lifetime.currentRecipient(club.members.find(member => member.id === item.recipientId));
      return receiptChatMember(item, me, recipient, blocks.value, list.value.find(chat => chat.id === item.conversationId));
    },
    gallerySession,
    galleryUnsettled,
    galleryRecovery,
    galleryRemoval,
    galleryRevision: `${galleryEpoch}:${galleryProjection}`,
    albumContentRevision: albumContent.revision,
    reportedGalleryIds,
    invalidateGallery,
    ready,
    list,
    unreadTotal: list.reduce((sum, s) => sum + s.unread, 0),
    blocks: blocks.filter((b) => b.blockerId === meId),
    reportedMessageIds,
    conversation,
    messages: (chatId) => withoutBlocked(pages[chatId] ?? [], blocks, meId).filter((m) => !reportedMessageIds.includes(m.id)),
    lookupMessage: async (messageId) => {
      // Read independently: merging a lone old message would make loadOlder skip the gap before it.
      const { data, error } = await db().from('messages').select(POLL_FIELDS).eq('id', messageId).maybeSingle();
      if (error) throw friendlyError(error);
      if (!data) { retireAlbum(); return null; }
      const message = toMessage(data as unknown as MessageRow);
      if (accepted.current.pages[message.conversationId]?.some(m => m.id === message.id)) {
        publishMessages(message.conversationId, [message]);
      } else if (message.removedAt) retireAlbum();
      return message.removedAt || reportedMessageIds.includes(messageId) ||
        blocks.some(block => block.blockerId === meId && block.blockedId === message.authorId) ? null : message;
    },
    lookupMedia: async ref => {
      if (ref.kind === 'gallery_media') {
        const guard = beginRemoval();
        const client = await checkGalleryOwner(guard); guard();
        const { data: raw, error } = await client.rpc('bookmark_source_media', { p_kind: ref.kind, p_target: ref.targetId }); guard();
        if (error) throw friendlyError(error);
        if (raw === null) retireAlbum();
        return raw ? toFeedItem({ ...raw as FeedJson, author_id: (raw as FeedJson).author_id ?? '' }) : null;
      }
      const raw = await rpc<FeedJson | null>('bookmark_source_media', { p_kind: ref.kind, p_target: ref.targetId });
      if (raw === null) retireAlbum();
      return raw ? toFeedItem({ ...raw, author_id: raw.author_id ?? '' }) : null;
    },
    hasOlder: (chatId) => older[chatId] ?? false,
    pageLoaded: (chatId) => fresh[chatId] === true,
    seenReads: (chatId) => seen[chatId],
    loadSeen,
    open,
    loadOlder: async (chatId) => {
      const oldest = pages[chatId]?.[0];
      if (oldest) await loadPage(chatId, oldest.createdAt);
    },
    send,
    remove: async (messageId) => {
      await rpc('remove_message', { p_message: messageId });
      albumContent.retire();
      await after(chatOf(messageId));
    },
    editsOn,
    edit: async (messageId, body) => {
      const chatId = chatOf(messageId);
      const message = chatId ? pages[chatId]?.find((m) => m.id === messageId) : undefined;
      const cant = editProblem(me, chatId ? conversation(chatId) : undefined, message, new Date().toISOString(), club, blocks, body);
      // The phone's clock can be a little out: only refuse here for what the clock doesn't decide.
      if (cant && cant !== EDIT_TOO_LATE) throw new NotAllowedError(cant);
      await rpc('edit_message', { p_message: messageId, p_body: body });
      // The edited message itself, wherever it is in the chat (the newest page may not reach it).
      if (chatId) await Promise.all([loadOne(chatId, messageId), loadList()]);
    },
    react: async (messageId, emoji) => {
      await rpc('toggle_reaction', { p_message: messageId, p_emoji: emoji });
      const chatId = chatOf(messageId);
      if (chatId) await loadPage(chatId);
    },
    startPoll: async (chatId, question, answers, multi) => {
      const cleaned = cleanAnswers(answers);
      const cant = startPollProblem(me, conversation(chatId), question, cleaned, club, blocks);
      if (cant) throw new NotAllowedError(cant);
      await pollRpc('start_poll', { p_chat: chatId, p_question: question, p_options: cleaned, p_multi: multi });
      pollsLive.current = true;
      await after(chatId);
    },
    votePoll: async (messageId, optionIds) => {
      const chatId = chatOf(messageId);
      const message = chatId ? pages[chatId]?.find((m) => m.id === messageId) : undefined;
      const cant = voteProblem(me, chatId ? conversation(chatId) : undefined, message, optionIds, club);
      if (cant) throw new NotAllowedError(cant);
      await pollRpc('vote_poll', { p_message: messageId, p_options: optionIds });
      if (chatId) await loadOne(chatId, messageId);
    },
    endPoll: async (messageId) => {
      const chatId = chatOf(messageId);
      const message = chatId ? pages[chatId]?.find((m) => m.id === messageId) : undefined;
      const cant = endPollProblem(me, chatId ? conversation(chatId) : undefined, message, club);
      if (cant) throw new NotAllowedError(cant);
      await pollRpc('end_poll', { p_message: messageId });
      if (chatId) await loadOne(chatId, messageId);
    },
    pin: async (chatId, messageId) => {
      await rpc('pin_message', { p_chat: chatId, p_message: messageId });
      await after(chatId);
    },
    report: async (messageId, reason) => {
      await rpc('report_message', { p_message: messageId, p_reason: reason });
      albumContent.retire();
      await loadMyReports();
    },
    setBlock: async (memberId, blocked) => {
      const current = captureHomeSafe(), identity = lifetime.captureIdentity();
      await rpc('set_block', { p_member: memberId, p_blocked: blocked });
      acceptAssetBlocks(++receiptBlockRead.current.started, () => mounted.current && identity(), null);
      albumContent.retire();
      if (current()) {
        // Reads that began before the accepted mutation cannot re-authorize a receipt link.
        const read = receiptBlockRead.current;
        read.published = ++read.started;
        read.evidence = undefined;
      }
      await Promise.all([loadBlocks(), loadList()]);
    },
    openDirect: async (memberId) => {
      const id = await rpc<string>('open_direct_chat', { p_member: memberId });
      await loadList();
      return id;
    },
    createGroup: async (name, memberIds) => {
      const id = await rpc<string>('create_group_chat', { p_name: name, p_members: memberIds });
      await loadList();
      return id;
    },
    addToGroup: async (chatId, memberIds) => {
      await rpc('add_to_group', { p_chat: chatId, p_members: memberIds });
      await loadList();
    },
    renameGroup: async (chatId, name) => {
      await rpc('rename_group', { p_chat: chatId, p_name: name });
      await loadList();
    },
    setGroupArea: async (chatId, area) => {
      await rpc('set_group_area', { p_chat: chatId, p_area: area });
      await loadList();
    },
    removeFromGroup: async (chatId, memberId) => {
      await rpc('remove_from_group', { p_chat: chatId, p_member: memberId });
      await loadList();
    },
    leaveGroup: async (chatId) => {
      await rpc('leave_group', { p_chat: chatId });
      await loadList();
    },
    startTopic: async (chatId, name) => {
      const id = await rpc<string>('start_topic', { p_chat: chatId, p_name: name });
      await loadList();
      return id;
    },
    renameTopic: async (chatId, name) => {
      await rpc('rename_topic', { p_chat: chatId, p_name: name });
      await loadList();
    },
    closeTopic: async (chatId) => {
      await rpc('close_topic', { p_chat: chatId });
      await loadList();
    },
    reopenTopic: async (chatId) => {
      await rpc('reopen_topic', { p_chat: chatId });
      await loadList();
    },
    rideChat: async (rideId) => {
      const id = await rpc<string>('ride_chat', { p_ride: rideId });
      await loadList();
      return id;
    },
    reports,
    resolveReport: async (reportId, remove) => {
      await rpc('resolve_report', { p_report: reportId, p_remove: remove });
      albumContent.retire();
      await loadList();
    },
    photos: async (before) => {
      const request = photoPageRequest(before);
      return ((await rpc<FeedJson[]>(request.name, request.args)) ?? []).map(toFeedItem);
    },
    ...createGallerySearchApi(rpc),
    galleryReportedMessages: () => {
      const guard = beginRemoval();
      return readGalleryReportedMessages(async () => {
        const client = await checkGalleryOwner(guard);
        guard();
        const { data, error } = await client.rpc('my_open_reports');
        if (error) throw friendlyError(error);
        return data;
      }, guard);
    },
    rideWalls: async () => {
      const walls = await rpc<{ ride: RideJson; chat_id: string | null; count: number; cover: FeedJson | null }[]>('ride_walls');
      return (walls ?? []).map((w) => ({ ride: toRide(w.ride), chatId: w.chat_id, count: w.count, cover: w.cover && toFeedItem(w.cover) }));
    },
    rideWall: async (rideId) => {
      const w = await rpc<{ ride: RideJson; chat_id: string | null; media: FeedJson[] }>('ride_wall', { p_ride: rideId });
      return { ride: toRide(w.ride), chatId: w.chat_id, media: w.media.map(toFeedItem) };
    },
    addToGallery: async (add) => {
      // Its ride list starts today, so the database checks the album (an older ride's wall can add too).
      const cant = galleryAddProblem(me, { ...add, count: add.files.length }, null);
      if (cant || !me) throw new NotAllowedError(cant ?? 'Sign in first.');
      const folder = `${GALLERY_FOLDER}/${me.id}`;
      const uploaded: string[] = [];
      try {
        const items = [];
        for (const f of add.files) {
          const prepared = await prepareUpload(f);
          const path = await upload(folder, prepared.file, uploaded);
          const posterPath = prepared.poster ? await upload(folder, prepared.poster, uploaded) : null;
          items.push({
            kind: f.kind, path, poster_path: posterPath, width: Math.round(prepared.file.width), height: Math.round(prepared.file.height),
            duration_ms: f.durationMs === null ? null : Math.round(f.durationMs),
          });
        }
        return await rpc<number>('add_gallery_items', {
          p_ride: add.rideId, p_caption: add.caption, p_website_ok: add.websiteOk, p_consent: add.consent, p_items: items,
        });
      } catch (e) {
        // Nothing half-added: files that went up are taken down again.
        if (uploaded.length) db().storage.from(BUCKET).remove(uploaded).then(() => undefined, () => undefined);
        throw e instanceof Error ? e : friendlyError(e as { message?: string });
      }
    },
    removeGalleryItem: async (id) => {
      const guard = beginRemoval(); const client = await checkGalleryOwner(guard); guard();
      const { error } = await client.rpc('remove_gallery_item', { p_id: id }); guard();
      if (error) throw friendlyError(error);
      invalidateGallery();
    },
    galleryForSite: async () => {
      const guard = beginRemoval(); const client = await checkGalleryOwner(guard); guard();
      const { data, error } = await client.rpc('gallery_for_site'); guard();
      if (error) throw friendlyError(error);
      return ((data ?? []) as FeedJson[]).map(toGalleryItem);
    },
    galleryAlbums: async guard => galleryOwnerAction(guard, checkGalleryOwner, async client => {
      const { data: albums, error } = await client.rpc('gallery_albums'); guard();
      if (error) throw friendlyError(error);
      if (!Array.isArray(albums)) throw new Error('Albums could not be loaded. Try again.');
      return albums.map((r: { id: string; title: string; starts_at: string }) => ({ id: r.id, title: r.title, startsAt: r.starts_at, cancelledAt: null }));
    }),
    approveGalleryForSite: async (id, caption) => {
      await rpc('approve_gallery_for_site', { p_id: id, p_caption: caption });
      albumContent.retire();
    },
    declineGalleryForSite: async (id) => {
      await rpc('decline_gallery_for_site', { p_id: id });
    },
    mediaUrl,
    linkPreview,
    refresh: async () => {
      refreshGalleryCache();
      await Promise.all([loadList(), loadBlocks(), loadMyReports(), ...[...openChats.current.keys()].map((id) => loadPage(id))]);
    },
  };

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}
