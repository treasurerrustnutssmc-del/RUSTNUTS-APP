// Demo build: made-up chats held in memory. Every action goes through demoChatActions, which
// applies the same rules the database enforces (checked by src/data/parity.test.ts).

import React, { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { canSeeReport, readProblem, withParent, type MessageMedia } from '../../domain/chat';
import { cleanAnswers } from '../../domain/chatPolls';
import type { ClubData, Member } from '../../domain/types';
import { NotAllowedError, useClub } from '../clubContext';
import { addProblem as galleryAddProblem, albumChoices, approveProblem, removeProblem as galleryRemoveProblem, waitsForWebsite, type GalleryItem } from '../../domain/gallery';
import { cleanCaption, isSitePhotoEditor } from '../../domain/sitePhotos';
import { demoSitePhotoCrew } from '../sitePhotosData';
import { ChatContext, receiptChatMember, type Attachment, type ChatContextValue, type ReportView } from './chatContext';
import { feedFrom, listFor, rideWallFrom, rideWallsFrom, withoutBlocked } from './chatList';
import { gallerySearchFrom, galleryOptionsFrom, rideAlbumsFrom } from './gallerySearch';
import * as act from './demoChatActions';
import * as Crypto from 'expo-crypto';
import { assertHomeSafeCurrent, DemoHomeSafeLifetime, type HomeSafeCapability } from '../homeSafeLifetime';
import { createHomeSafeDemoReceipts } from './homeSafeDemo';
import { demoSession } from '../reviewMode';
import { DEMO_PREVIEWS, demoChatData, demoPastRides } from './demoChatData';
import { DEMO_MEDIA } from './demoMedia';
import { DemoBlockContext } from './demoBlockContext';
import { bookmarkTarget } from '../../domain/memberBookmarks';
import { sourceMedia } from '../memberBookmarksContent';
import { createDemoGalleryReceipts } from './gallerySubmissionDemo';
import { useGallerySessions } from './useGallerySessions';
import { newClientRef } from '../../domain/shopCart';
import { useLendingHub } from '../lending/LendingHub';

const toNewMedia = (a: Attachment): Omit<MessageMedia, 'id' | 'messageId' | 'position'> =>
  a.kind === 'gif'
    ? { kind: 'gif', path: a.url, posterPath: null, width: a.width, height: a.height, durationMs: null }
    : a.kind === 'voice'
      ? { kind: 'voice', path: a.uri, posterPath: null, width: 0, height: 0, durationMs: a.durationMs }
      : { kind: a.kind, path: a.uri, posterPath: null, width: a.width, height: a.height, durationMs: a.durationMs };

const voiceOf = (m: { media: MessageMedia[] }) => {
  const v = m.media.find((x) => x.kind === 'voice');
  return v ? { path: v.path, durationMs: v.durationMs } : null;
};

export function DemoChatProvider({ children }: { children: React.ReactNode }) {
  const lending = useLendingHub();
  const { data, me, today } = useClub();
  // The chats and the past ride are built for the demo session's instant, like the club itself.
  const [pastRides] = useState(() => demoPastRides(demoSession.now()));
  const club: ClubData = useMemo(() => ({ ...data, rides: [...pastRides, ...data.rides] }), [data, pastRides]);
  const lifetime = useContext(DemoHomeSafeLifetime);
  if (!lifetime) throw new Error('Demo chat needs the demo club lifetime.');
  const sessionKey = useSyncExternalStore(lifetime.subscribe, lifetime.revision, lifetime.revision);
  const [store] = useState(() => {
    const seed = demoChatData(demoSession.now(), data.rides);
    return createHomeSafeDemoReceipts(value => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value),
      { ...seed, blocks: lending.demoBlocks(seed.blocks) });
  });
  const chat = useSyncExternalStore(store.subscribe, store.getChat, store.getChat);
  const mounted = useRef(false);
  const owner = me?.id ?? null;
  const current = useCallback(() => mounted.current && lifetime.matches(owner, sessionKey), [lifetime, owner, sessionKey]);
  useLayoutEffect(() => {
    mounted.current = true;
    const offErase = lifetime.onErase(id => {
      store.removeOwner(id);
      // Match account deletion: a report preserves its evidence for the board.
      const before = store.getChat();
      const evidence = new Set(before.reports.map(report => report.messageId));
      const messages = before.messages.filter(m => m.authorId !== id || evidence.has(m.id));
      const surviving = new Set(messages.map(m => m.id));
      const blocks = before.blocks.filter(block => block.blockerId !== id && block.blockedId !== id);
      const next = {
        ...before, blocks,
        conversations: before.conversations.map(c => ({ ...c, memberIds: c.memberIds.filter(actor => actor !== id),
          pinnedMessageId: c.pinnedMessageId && surviving.has(c.pinnedMessageId) ? c.pinnedMessageId : null })),
        messages: messages.map(m => ({ ...m, reactions: m.reactions.filter(r => r.memberId !== id),
          poll: m.poll ? { ...m.poll, votes: m.poll.votes.filter(vote => vote.memberId !== id) } : m.poll,
          replyToId: m.replyToId && surviving.has(m.replyToId) ? m.replyToId : null })),
        reports: before.reports.filter(r => r.reporterId !== id),
        reads: before.reads.filter(r => r.memberId !== id),
      };
      try { store.setChat(next); } catch (error) {
        // A subscriber may fail after commit. The validated club deletion must still finish.
        if (store.getChat() !== next) throw error;
      }
      lending.saveDemoBlocks(blocks);
    });
    return () => { mounted.current = false; offErase(); };
  }, [lifetime, store, lending]);
  const setChat = useCallback((update: React.SetStateAction<act.ChatData>) => {
    assertHomeSafeCurrent(current);
    store.setChat(previous => {
      const next = typeof update === 'function' ? update(previous) : update;
      const blocks = lending.demoBlocks(next.blocks);
      return blocks === next.blocks ? next : { ...next, blocks };
    });
  }, [store, current, lending]);
  // The website photo crew, as the demo's Website photos screen has it (who may take gallery items down or approve them).
  const [demoCrew] = useState(() => demoSitePhotoCrew(demoSession.now()));
  const latest = useRef({ club, me, today });
  useLayoutEffect(() => { latest.current = { club, me, today }; }, [club, me, today]);
  const readContext = useCallback(() => {
    const { club: visible, me: member } = latest.current;
    const members = visible.members.map(lifetime.currentMember).filter((m): m is NonNullable<typeof m> => m !== null);
    return { club: { ...visible, members }, me: lifetime.currentMember(member), now: new Date().toISOString() };
  }, [lifetime]);
  const ctx = (): act.ChatCtx => {
    assertHomeSafeCurrent(current);
    return { ...readContext(), chat: store.getChat() };
  };
  // Existing read helpers return their signed-out projection for a caller whose lifetime ended.
  const readSource = (): [act.ChatData, ClubData, Member | null] => {
    const { club: visible, me: member } = readContext();
    return [store.getChat(), visible, current() ? member : null];
  };
  const bookmarkSource = () => {
    const [source, visible, member] = readSource();
    const reportedMessageIds = source.reports.filter(report => report.reporterId === owner && !report.resolvedAt)
      .map(report => report.messageId);
    return { member, sources: { ...source, club: visible, today: latest.current.today, reportedMessageIds } };
  };
  const homeSafe = useMemo<HomeSafeCapability>(() => {
    const capture = () => {
      const access = lifetime.scope().current;
      return () => current() && access();
    };
    return {
      sessionKey, capture,
      async sendHomeSafe(intent, tap) {
        const operation = capture();
        const guard = () => assertHomeSafeCurrent(() => operation() && (!tap || tap()));
        const result = await store.send(intent, readContext, guard);
        guard();
        return result;
      },
      async checkHomeSafe(requestId, tap) {
        const operation = capture();
        assertHomeSafeCurrent(() => operation() && (!tap || tap()));
        return store.check(requestId, readContext());
      },
    };
  }, [current, lifetime, readContext, sessionKey, store]);

  const list = useMemo(() => listFor(chat, club, me, today), [chat, club, me, today]);
  const myBlocks = useMemo(() => chat.blocks.filter((b) => b.blockerId === me?.id), [chat.blocks, me]);
  // Member content rules: what I've reported disappears from my view until the board has looked.
  const reportedMessageIds = useMemo(
    () => chat.reports.filter((r) => r.reporterId === me?.id && !r.resolvedAt).map((r) => r.messageId),
    [chat.reports, me],
  );

  const open = useCallback(
    (chatId: string) => {
      setChat((current) => {
        try {
          return act.markRead({ chat: current, club, me, now: new Date().toISOString() }, chatId);
        } catch {
          return current;
        }
      });
      return () => {};
    },
    [club, me, setChat],
  );

  const [galleryReceipts] = useState(createDemoGalleryReceipts);
  const [galleryFiles] = useState(() => new Map<string, string>());
  const currentGallery = useRef(chat.gallery ?? []);
  useLayoutEffect(() => { currentGallery.current = chat.gallery ?? []; }, [chat.gallery]);
  const { gallerySession, galleryUnsettled } = useGallerySessions(me, false, {
    validate: async (draft, guard) => {
      guard();
      const cant = galleryAddProblem(me, { ...draft, count: draft.files.length }, club.rides);
      if (cant) throw new NotAllowedError(cant);
      if (draft.requireRecentAlbum && draft.rideId && !albumChoices(club.rides, today).some(album => album.id === draft.rideId)) {
        throw new Error('That album is no longer available. Choose an album again.');
      }
    },
    stage: async (file, guard) => {
      guard();
      const path = `gallery/${me!.id}/${newClientRef()}.${file.media.kind === 'photo' ? 'jpg' : 'mp4'}`;
      galleryFiles.set(path, file.media.uri);
      return { kind: file.media.kind, path, poster_path: null, width: file.media.width, height: file.media.height, duration_ms: file.media.durationMs };
    },
    publish: async (attempt, guard) => {
      guard();
      const result = galleryReceipts.publish(me, club.rides, currentGallery.current, new Set(galleryFiles.keys()), attempt, demoSession.now().toISOString());
      currentGallery.current = result.gallery;
      setChat(c => ({ ...c, gallery: [...new Map([...(c.gallery ?? []), ...result.gallery].map(item => [item.id, item])).values()] }));
      return result.receipt;
    },
    discard: async (items, guard) => {
      guard(); for (const item of items) { galleryFiles.delete(item.path); if (item.poster_path) galleryFiles.delete(item.poster_path); }
    },
  });

  const value: ChatContextValue = {
    homeSafe,
    resolveReceiptChat: (item, requestId) => {
      const [source, visible, member] = readSource();
      const conversation = source.conversations.find(chat => chat.id === item.conversationId);
      const recipient = visible.members.find(candidate => candidate.id === item.recipientId);
      const readable = receiptChatMember(item, member, recipient, source.blocks, conversation);
      if (!readable) return null;
      // The deterministic chat ID may have been reused since the receipt read settled.
      const latest = store.check(requestId, { club: visible, me: member, now: new Date().toISOString() });
      return latest?.items.some(candidate => candidate.recipientId === item.recipientId &&
        candidate.conversationId === item.conversationId) ? readable : null;
    },
    gallerySession,
    galleryUnsettled,
    ready: true,
    list,
    unreadTotal: list.reduce((sum, s) => sum + s.unread, 0),
    blocks: myBlocks,
    reportedMessageIds,
    conversation: (chatId) => {
      if (!current()) return undefined;
      const { conversations } = store.getChat();
      return withParent(conversations.find(c => c.id === chatId), conversations);
    },
    messages: (chatId) => {
      if (!current()) return [];
      const [source, visible, member] = readSource();
      const conversation = withParent(source.conversations.find(c => c.id === chatId), source.conversations);
      if (readProblem(member, conversation, visible)) return [];
      return withoutBlocked(source.messages.filter(m => m.conversationId === chatId), source.blocks, me?.id ?? null)
        .filter(m => !source.reports.some(report => report.messageId === m.id && report.reporterId === owner && !report.resolvedAt));
    },
    lookupMessage: async (messageId) => {
      if (!current()) return null;
      const [source, visible, member] = readSource();
      const message = source.messages.find(item => item.id === messageId);
      const conversation = withParent(source.conversations.find(item => item.id === message?.conversationId), source.conversations);
      return !message || message.removedAt || readProblem(member, conversation, visible) ||
        source.reports.some(r => r.messageId === messageId && r.reporterId === owner && !r.resolvedAt) ||
        source.blocks.some(b => b.blockerId === owner && b.blockedId === message.authorId) ? null : message;
    },
    lookupMedia: async ref => {
      if (!current()) return null;
      const { member, sources } = bookmarkSource();
      return bookmarkTarget(member, ref, sources) ? sourceMedia(ref, sources) : null;
    },
    hasOlder: () => false,
    pageLoaded: () => true,
    seenReads: (chatId) => {
      try {
        return act.seenReads(ctx(), chatId);
      } catch {
        return undefined;
      }
    },
    loadSeen: async () => {},
    open,
    loadOlder: async () => {},
    send: async (chatId, body, attachments, replyToId) => {
      setChat(act.sendMessage(ctx(), chatId, body, attachments.map(toNewMedia), replyToId).chat);
    },
    remove: async (messageId) => setChat(act.removeMessage(ctx(), messageId)),
    editsOn: true,
    edit: async (messageId, body) => setChat(act.editMessage(ctx(), messageId, body)),
    react: async (messageId, emoji) => setChat(act.toggleReaction(ctx(), messageId, emoji)),
    startPoll: async (chatId, question, answers, multi) => setChat(act.startPoll(ctx(), chatId, question, cleanAnswers(answers), multi).chat),
    votePoll: async (messageId, optionIds) => setChat(act.votePoll(ctx(), messageId, optionIds)),
    endPoll: async (messageId) => setChat(act.endPoll(ctx(), messageId)),
    pin: async (chatId, messageId) => setChat(act.pinMessage(ctx(), chatId, messageId)),
    report: async (messageId, reason) => setChat(act.reportMessage(ctx(), messageId, reason).chat),
    setBlock: async (memberId, blocked) => {
      const context = ctx();
      const next = act.setBlock({ ...context, chat: { ...context.chat, blocks: lending.demoBlocks(context.chat.blocks) } }, memberId, blocked);
      lending.saveDemoBlocks(next.blocks);
      setChat(next);
    },
    openDirect: async (memberId) => {
      const result = act.openDirect(ctx(), memberId);
      setChat(result.chat);
      return result.id;
    },
    createGroup: async (name, memberIds) => {
      const result = act.createGroup(ctx(), name, memberIds);
      setChat(result.chat);
      return result.id;
    },
    addToGroup: async (chatId, memberIds) => setChat(act.addToGroup(ctx(), chatId, memberIds)),
    renameGroup: async (chatId, name) => setChat(act.renameGroup(ctx(), chatId, name)),
    setGroupArea: async (chatId, area) => setChat(act.setGroupArea(ctx(), chatId, area)),
    removeFromGroup: async (chatId, memberId) => setChat(act.removeFromGroup(ctx(), chatId, memberId)),
    leaveGroup: async (chatId) => setChat(act.leaveGroup(ctx(), chatId)),
    startTopic: async (chatId, name) => {
      const result = act.startTopic(ctx(), chatId, name);
      setChat(result.chat);
      return result.id;
    },
    renameTopic: async (chatId, name) => setChat(act.renameTopic(ctx(), chatId, name)),
    closeTopic: async (chatId) => setChat(act.closeTopic(ctx(), chatId)),
    reopenTopic: async (chatId) => setChat(act.reopenTopic(ctx(), chatId)),
    rideChat: async (rideId) => {
      const result = act.rideChat(ctx(), rideId);
      setChat(result.chat);
      return result.id;
    },
    reports: async () => {
      const [source, visible, member] = readSource();
      if (!member) return [];
      return source.reports.flatMap((r): ReportView[] => {
        const message = source.messages.find((m) => m.id === r.messageId);
        const conversation = message && withParent(source.conversations.find((c) => c.id === message.conversationId), source.conversations);
        const reporter = visible.members.find((m) => m.id === r.reporterId);
        if (r.resolvedAt || !message || !conversation || !canSeeReport(member, conversation, reporter, visible)) return [];
        return [{
          id: r.id, reason: r.reason, createdAt: r.createdAt, reporterId: r.reporterId, conversation,
          message: {
            id: message.id, conversationId: message.conversationId, authorId: message.authorId, body: r.body,
            mediaCount: r.mediaCount, createdAt: message.createdAt,
            voice: voiceOf(message),
          },
        }];
      });
    },
    resolveReport: async (reportId, remove) => setChat(act.resolveReport(ctx(), reportId, remove)),
    photos: async (before) => feedFrom(...readSource(), before),
    searchPhotos: async (search, before) => gallerySearchFrom(...readSource(), search, before),
    searchAlbums: async (search, before) => rideAlbumsFrom(...readSource(), search, latest.current.today, before),
    searchOptions: async () => galleryOptionsFrom(...readSource(), latest.current.today),
    rideWalls: async () => rideWallsFrom(...readSource()),
    rideWall: async (rideId) => rideWallFrom(...readSource(), rideId),
    addToGallery: async (add) => {
      const cant = galleryAddProblem(me, { ...add, count: add.files.length }, club.rides);
      if (cant || !me) throw new NotAllowedError(cant ?? 'Sign in first.');
      const now = new Date().toISOString();
      const caption = cleanCaption(add.caption);
      const added: GalleryItem[] = add.files.map((f, i) => ({
        id: `demo-g-${Date.now()}-${i}`, uploadedBy: me.id, rideId: add.rideId, kind: f.kind, path: f.uri, posterPath: null,
        width: f.width, height: f.height, durationMs: f.kind === 'video' ? f.durationMs : null, caption, websiteOk: add.websiteOk,
        websiteDeclinedAt: null, onWebsite: false, createdAt: now, removedAt: null,
      }));
      setChat((c) => ({ ...c, gallery: [...(c.gallery ?? []), ...added] }));
      return added.length;
    },
    removeGalleryItem: async (id) => {
      const item = chat.gallery?.find((g) => g.id === id);
      const cant = galleryRemoveProblem(me, club.positions, demoCrew, item);
      if (cant) throw new NotAllowedError(cant);
      const now = new Date().toISOString();
      setChat((c) => ({ ...c, gallery: (c.gallery ?? []).map((g) => (g.id === id ? { ...g, removedAt: now } : g)) }));
    },
    galleryAlbums: async guard => {
      guard();
      assertHomeSafeCurrent(current);
      return albumChoices(latest.current.club.rides, latest.current.today);
    },
    galleryForSite: async () => {
      const [source, visible, member] = readSource();
      return isSitePhotoEditor(member, visible.positions, demoCrew)
        ? (source.gallery ?? []).filter(waitsForWebsite).map((g) => ({ ...g, albumTitle: visible.rides.find((r) => r.id === g.rideId)?.title ?? null }))
        : [];
    },
    approveGalleryForSite: async (id, caption) => {
      const cant = approveProblem(me, club.positions, demoCrew, chat.gallery?.find((g) => g.id === id), caption);
      if (cant) throw new NotAllowedError(cant);
      setChat((c) => ({ ...c, gallery: (c.gallery ?? []).map((g) => (g.id === id ? { ...g, onWebsite: true } : g)) }));
    },
    declineGalleryForSite: async (id) => {
      const cant = approveProblem(me, club.positions, demoCrew, chat.gallery?.find((g) => g.id === id), '');
      if (cant) throw new NotAllowedError(cant);
      const now = new Date().toISOString();
      setChat((c) => ({ ...c, gallery: (c.gallery ?? []).map((g) => (g.id === id ? { ...g, websiteDeclinedAt: now } : g)) }));
    },
    mediaUrl: async (path) => {
      assertHomeSafeCurrent(current);
      const localFile = galleryFiles.get(path);
      if (localFile === undefined) return DEMO_MEDIA[path] ?? path;
      const { member, sources } = bookmarkSource();
      const item = sources.gallery?.find(entry => entry.path === path || entry.posterPath === path);
      if (!item || !bookmarkTarget(member, { kind: 'gallery_media', targetId: item.id }, sources)) {
        throw new NotAllowedError('That photo or video is no longer available.');
      }
      return localFile;
    },
    linkPreview: async (url) => DEMO_PREVIEWS[url] ?? null,
    refresh: async () => {},
  };

  return <ChatContext.Provider value={value}><DemoBlockContext.Provider value={chat.blocks}>{children}</DemoBlockContext.Provider></ChatContext.Provider>;
}
