import { DemoArchiveContext, DemoArchiveReadContext, createDemoArchiveStore } from '../archiveRepositoryDemo';
// Demo build: made-up chats held in memory. Every action goes through demoChatActions, which
// applies the same rules the database enforces (checked by src/data/parity.test.ts).

import React, { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { canSeeReport, memberProblem, readProblem, withParent, type MessageMedia, type PickedMedia } from '../../domain/chat';
import { cleanAnswers } from '../../domain/chatPolls';
import type { ClubData, Member } from '../../domain/types';
import { NotAllowedError, useClub } from '../clubContext';
import { addProblem as galleryAddProblem, albumChoices, approveProblem, waitsForWebsite, type GalleryItem } from '../../domain/gallery';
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
import { DemoGuestPassSource } from '../demoGuestPassSource';
import { DEMO_PREVIEWS, demoChatData, demoPastRides } from './demoChatData';
import { DEMO_MEDIA } from './demoMedia';
import { DemoBlockContext } from './demoBlockContext';
import { bookmarkKey, bookmarkTarget } from '../../domain/memberBookmarks';
import { beginDemoAlbumExport, beginDemoArchivePhotos, type DemoPhotoOptions } from './albumExportDemo';
import { requireAlbum, useAlbumContentRevision } from './albumExportSource';
import { sourceMedia } from '../memberBookmarksContent';
import { createDemoGalleryReceipts } from './gallerySubmissionDemo';
import { useGallerySessions } from './useGallerySessions';
import { newClientRef } from '../../domain/shopCart';
import { useLendingHub } from '../lending/LendingHub';
import { createDemoGalleryModeration } from '../demoGalleryModeration';
import { DemoGalleryModerationContext, useDemoReportRevision, useGalleryRemovalCapability, useGalleryRemovalHub } from '../galleryRemovalContext';
import { GalleryRemovalRequestError } from '../galleryRemovalApi';
import { canReadGalleryItem } from '../../domain/galleryRemoval';
import { GALLERY_ACCOUNT_CHANGED, type GalleryUploadItem } from '../../domain/gallerySubmission';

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
  const acceptedClub = useContext(DemoGuestPassSource);
  const removalHub = useGalleryRemovalHub();
  const reportsRevision = useDemoReportRevision();
  const [galleryRevision, setGalleryRevision] = useState(0);
  // The chats and the past ride are built for the demo session's instant, like the club itself.
  const [pastRides] = useState(() => demoPastRides(demoSession.now()));
  const club: ClubData = useMemo(() => ({ ...data, rides: [...pastRides, ...data.rides] }), [data, pastRides]);
  const lifetime = useContext(DemoHomeSafeLifetime);
  if (!lifetime) throw new Error('Demo chat needs the demo club lifetime.');
  const sessionKey = useSyncExternalStore(lifetime.subscribe, lifetime.revision, lifetime.revision);
  const gallerySessionKey = useSyncExternalStore(lifetime.subscribeIdentity, lifetime.identityRevision, lifetime.identityRevision);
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
    const reportedGalleryIds = removalHub.reports.get().filter(r => r.kind === 'gallery_media' && r.reporterId === owner && !r.resolvedAt).map(r => r.targetId);
    return [{ ...store.getChat(), gallery: currentGallery.current, reportedGalleryIds }, visible, current() ? member : null];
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

  const [archiveStore]=useState(()=>createDemoArchiveStore(newClientRef));
  const [galleryReceipts] = useState(createDemoGalleryReceipts);
  const [galleryFiles] = useState(() => new Map<string, string>());
  // The existing upload draft owns pending Files through publication/retry. Staging borrows that File.
  const [stagedPicks] = useState(() => new WeakMap<GalleryUploadItem, {
    file?: WeakRef<File>; fileSize: number | null; mimeType: string | null;
  }>());
  const [albumPicks] = useState(() => new Map<string, { path: string; media: Readonly<PickedMedia> }>());
  const albumContent = useAlbumContentRevision(JSON.stringify([reportsRevision, myBlocks, reportedMessageIds, club.positions]));
  const retireAlbum = albumContent.retire;
  const currentGallery = useRef(chat.gallery ?? []);
  useLayoutEffect(() => {
    let previous = store.getChat();
    return store.subscribe(() => {
      const next = store.getChat(), before = previous;
      previous = next;
      if (before.gallery !== next.gallery) {
        const gallery = next.gallery ?? [];
        currentGallery.current = gallery;
        const visible = new Map(gallery.filter(item => !item.removedAt).map(item => [item.id, item]));
        for (const old of before.gallery ?? []) {
          const surviving = visible.get(old.id);
          if(!surviving || surviving.uploadedBy!==old.uploadedBy)archiveStore.forget(old.id);
          if (!surviving || surviving.path !== old.path) galleryFiles.delete(old.path);
          if (!surviving || (!surviving.rideId && surviving.kind !== 'photo') || surviving.path !== old.path) albumPicks.delete(bookmarkKey({ kind: 'gallery_media', targetId: old.id }));
        }
        const visibility=(rows:GalleryItem[])=>rows.map(row=>[row.id,row.kind,row.path,row.uploadedBy,row.rideId,row.createdAt,row.caption,row.removedAt]);
        if(JSON.stringify(visibility(before.gallery??[]))!==JSON.stringify(visibility(gallery)))retireAlbum();
      }
      if (albumPicks.size && (before.messages !== next.messages || before.conversations !== next.conversations)) {
        const rides = new Set(next.conversations.filter(c => c.kind === 'ride' && c.rideId).map(c => c.id));
        const surviving = new Map(next.messages.filter(m => !m.removedAt && rides.has(m.conversationId))
          .flatMap(m => m.media.map(item => [bookmarkKey({ kind: 'chat_media', targetId: item.id }), item.path] as const)));
        let removed = false;
        for (const [key, value] of albumPicks) {
          if (key.startsWith('chat_media:') && surviving.get(key) !== value.path) { albumPicks.delete(key); removed = true; }
        }
        if (removed) retireAlbum();
      }
    });
  }, [albumPicks, archiveStore, galleryFiles, retireAlbum, store]);
  // The bridge only stores these callbacks. Reads/commits happen during explicit actions, never render.
  // eslint-disable-next-line react-hooks/refs
  const [moderation] = useState(() => createDemoGalleryModeration({ reports: removalHub.reports,
    getGallery: () => currentGallery.current,
    replaceGallery: next => { currentGallery.current = next; },
    getContext: () => { const { club: visible, me: member } = readContext(); return {
      me: member, authExists: !!member && lifetime.owns(member.id), positions: visible.positions,
      blocks: store.getChat().blocks, crew: demoCrew,
    }; }, now: () => demoSession.now().toISOString(),
  }));
  useLayoutEffect(() => lifetime.onErase(id => {
    moderation.eraseAccount(id); removalHub.registry.forget(id);
    const surviving = new Set(currentGallery.current.filter(row => !row.removedAt).map(row => row.path));
    for (const path of galleryFiles.keys()) if (path.startsWith(`gallery/${id}/`) && !surviving.has(path)) galleryFiles.delete(path);
  }), [lifetime, moderation, removalHub, galleryFiles]);
  useLayoutEffect(() => removalHub.reports.subscribe(() => {
    const next = { ...store.getChat(), gallery: currentGallery.current };
    try { store.setChat(next); } catch (error) {
      // Publication already committed before observers run; a failed observer cannot undo erasure.
      if (store.getChat() !== next) throw error;
    }
  }), [removalHub, store]);
  const beginRemoval = () => {
    const identity = lifetime.captureIdentity();
    const guard = () => {
      if (!mounted.current || !lifetime.owns(owner) || lifetime.identityRevision() !== gallerySessionKey || !identity()) throw new Error(GALLERY_ACCOUNT_CHANGED);
      const problem = memberProblem(readContext().me); if (problem) throw new Error(problem); };
    guard(); return guard;
  };
  const removal = useGalleryRemovalCapability(owner, {
    request: async (input, guard = beginRemoval()) => {
      guard();
      try { const result = moderation.request(input, guard); guard(); return result; }
      catch (error) { guard(); throw new GalleryRemovalRequestError(error instanceof Error ? error.message : 'Request refused.', 'refused'); }
    },
    mine: async (cursor, guard = beginRemoval()) => { guard(); return moderation.mine(cursor, guard); },
    reviewMedia: async (id, guard = beginRemoval()) => { guard(); return moderation.reviewMedia(id, guard); },
  }, beginRemoval, gallerySessionKey);
  const { gallerySession, galleryUnsettled, galleryRecovery } = useGallerySessions(me, false, {
    begin: id => { if (id !== owner) throw new Error(GALLERY_ACCOUNT_CHANGED); return beginRemoval(); },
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
      const media = file.media;
      const item = { kind: media.kind, path, poster_path: null, width: media.width, height: media.height, duration_ms: media.durationMs };
      galleryFiles.set(path, media.uri);
      stagedPicks.set(item, { file: media.file && typeof WeakRef !== 'undefined' ? new WeakRef(media.file) : undefined,
        fileSize: media.fileSize, mimeType: media.mimeType });
      return item;
    },
    publish: async (attempt, guard) => {
      guard();
      const result = galleryReceipts.publish(me, club.rides, currentGallery.current, new Set(galleryFiles.keys()), attempt, demoSession.now().toISOString());
      const added = new Map(result.gallery.filter(row => (row.rideId || row.kind === 'photo') && !row.removedAt).map(row => [row.path, row]));
      for (const item of attempt.items) {
        const row = added.get(item.path), staged = stagedPicks.get(item), uri = galleryFiles.get(item.path);
        if (row && staged && uri) {
          const media = Object.freeze({ kind: item.kind, uri, file: staged.file?.deref(), mimeType: staged.mimeType, fileSize: staged.fileSize,
            width: item.width, height: item.height, durationMs: item.duration_ms });
          albumPicks.set(bookmarkKey({ kind: 'gallery_media', targetId: row.id }), { path: row.path, media });
        }
        stagedPicks.delete(item);
      }
      // This is the publication action, outside render; the bridge only retains accessor callbacks.
      // eslint-disable-next-line react-hooks/immutability
      currentGallery.current = result.gallery;
      setChat(c => ({ ...c, gallery: [...new Map([...(c.gallery ?? []), ...result.gallery].map(item => [item.id, item])).values()] }));
      return result.receipt;
    },
    discard: async (items, guard) => {
      guard(); for (const item of items) { stagedPicks.delete(item); galleryFiles.delete(item.path); if (item.poster_path) galleryFiles.delete(item.poster_path); }
    },
  }, gallerySessionKey);

  const readArchiveSource=():[act.ChatData,ClubData,Member|null]=>{
    requireAlbum(acceptedClub);
    const [source,visible,member]=readSource(),accepted=acceptedClub.read();
    return [source,{...visible,rides:[...pastRides,...accepted.rides],members:accepted.members,positions:accepted.positions,ridePlans:accepted.ridePlans},member];
  };
  const photoOptions = (rideId: string | null): DemoPhotoOptions => {
    const participation = beginRemoval(), session = lifetime.captureSessionIdentity(), content = albumContent.capture(rideId);
    const { blocks, reports } = store.getChat(), reportRevision = removalHub.revision();
    return { ownerId: owner ?? '', bundled: DEMO_MEDIA, localCredits: content,
      read: readArchiveSource,
      guard: () => {
        participation(); content.guard(); assertHomeSafeCurrent(session);
        const now = store.getChat();
        requireAlbum(now.blocks === blocks && now.reports === reports && removalHub.revision() === reportRevision);
      },
      picked: item => {
        const record = albumPicks.get(bookmarkKey(item.ref));
        return record?.path === item.path ? record.media : null;
      },
      webOrigin: globalThis.location?.origin,
      nativeFile: async uri => { const { File } = await import('expo-file-system'); return new File(uri); },
    };
  };

  const value: ChatContextValue = {
    homeSafe,
    albumContentRevision: albumContent.revision,
    beginAlbumExport: (rideId, screenGuard) => beginDemoAlbumExport(photoOptions(rideId), rideId, screenGuard),
    beginArchivePhotos: screenGuard => beginDemoArchivePhotos(photoOptions(null), screenGuard),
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
    galleryRecovery,
    galleryRemoval: removal,
    galleryRevision: `${galleryRevision}:${reportsRevision}:${JSON.stringify(chat.gallery)}`,
    reportedGalleryIds: removalHub.reports.get().filter(r => r.kind === 'gallery_media' && r.reporterId === owner && !r.resolvedAt).map(r => r.targetId),
    invalidateGallery: () => { retireAlbum(); setGalleryRevision(v => v + 1); },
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
      const result = act.sendMessage(ctx(), chatId, body, attachments.map(toNewMedia), replyToId);
      setChat(result.chat);
      if (!result.chat.conversations.some(c => c.id === chatId && c.kind === 'ride' && c.rideId)) return;
      const message = result.chat.messages.find(m => m.id === result.id)!;
      for (const media of message.media) {
        const pick = attachments[media.position];
        if (pick.kind === 'photo' || pick.kind === 'video') {
          albumPicks.set(bookmarkKey({ kind: 'chat_media', targetId: media.id }), { path: media.path, media: Object.freeze({ ...pick }) });
        }
      }
    },
    remove: async messageId => { setChat(act.removeMessage(ctx(), messageId)); albumContent.retire(); },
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
    galleryReportedMessages: async () => {
      assertHomeSafeCurrent(current);
      return bookmarkSource().sources.reportedMessageIds;
    },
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
      const added: GalleryItem[] = add.files.map(f => ({
        id: newClientRef(), uploadedBy: me.id, rideId: add.rideId, kind: f.kind, path: f.uri, posterPath: null,
        width: f.width, height: f.height, durationMs: f.kind === 'video' ? f.durationMs : null, caption, websiteOk: add.websiteOk,
        websiteDeclinedAt: null, onWebsite: false, createdAt: now, removedAt: null,
      }));
      setChat((c) => ({ ...c, gallery: [...(c.gallery ?? []), ...added] }));
      added.forEach((item, i) => (item.rideId || item.kind === 'photo') && albumPicks.set(bookmarkKey({ kind: 'gallery_media', targetId: item.id }),
        { path: item.path, media: Object.freeze({ ...add.files[i] }) }));
      return added.length;
    },
    removeGalleryItem: async (id) => {
      moderation.takeDown(id, beginRemoval());
    },
    galleryAlbums: async guard => {
      guard();
      assertHomeSafeCurrent(current);
      return albumChoices(latest.current.club.rides, latest.current.today);
    },
    galleryForSite: async () => {
      const [source, visible, member] = readSource();
      return isSitePhotoEditor(member, visible.positions, demoCrew)
        ? (source.gallery ?? []).filter(g => waitsForWebsite(g) && canReadGalleryItem(member, g, source.blocks,
          (source.reportedGalleryIds ?? []).map(targetId => ({ kind: 'gallery_media', targetId })), !!member)).map((g) => ({ ...g, albumTitle: visible.rides.find((r) => r.id === g.rideId)?.title ?? null }))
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
      const { member, sources } = bookmarkSource();
      const item = sources.gallery?.find(entry => entry.path === path || entry.posterPath === path);
      const reviewable = item && removalHub.reports.get().some(r => r.kind === 'gallery_media' && r.targetId === item.id && moderation.reviewMedia(r.id));
      if ((item || path.startsWith('gallery/')) && (!item || (!bookmarkTarget(member, { kind: 'gallery_media', targetId: item.id }, sources) && !reviewable))) {
        throw new NotAllowedError('That photo or video is no longer available.');
      }
      return localFile ?? DEMO_MEDIA[path] ?? path;
    },
    linkPreview: async (url) => DEMO_PREVIEWS[url] ?? null,
    refresh: async () => { setGalleryRevision(v => v + 1); },
  };

  return <DemoArchiveContext.Provider value={archiveStore}><DemoArchiveReadContext.Provider value={readArchiveSource}><DemoGalleryModerationContext.Provider value={moderation}><ChatContext.Provider value={value}><DemoBlockContext.Provider value={chat.blocks}>{children}</DemoBlockContext.Provider></ChatContext.Provider></DemoGalleryModerationContext.Provider></DemoArchiveReadContext.Provider></DemoArchiveContext.Provider>;
}
