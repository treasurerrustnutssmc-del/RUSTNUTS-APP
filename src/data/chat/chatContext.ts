// What every chat screen can ask of the chats, whichever source is behind them: the demo's
// made-up chats in memory, or the live database with photos in Supabase Storage.

import { createContext, useContext } from 'react';
import { directProblem, type Block, type Conversation, type Message, type MessageMedia, type PickedMedia } from '../../domain/chat';
import type { Album, GalleryItem } from '../../domain/gallery';
import type { HomeSafeItem } from '../../domain/homeSafe';
import type { BookmarkMediaRef } from '../../domain/memberBookmarks';
import type { SeenRead } from '../../domain/chatSeen';
import type { Member, Ride, RideCategory } from '../../domain/types';
import type { PhotoBefore, PhotoCursor } from './photoCursor';
import type { AlbumCursor, AlbumSearch, GallerySearch } from '../../domain/gallerySearch';
import type { GalleryPhotoPage, GallerySearchOptions, RideAlbumPage } from './gallerySearch';
import type { GalleryDraft, GallerySession, GalleryRegistrySnapshot } from '../../domain/gallerySubmission';
import type { GalleryRemovalCapability } from '../galleryRemovalContext';

import type { HomeSafeCapability } from '../homeSafeLifetime';
import type { BeginAlbumExport } from '../albumExportPorts';

/** Match the receipt to the currently known direct chat and its two eligible participants. */
export function receiptChatMember(item: HomeSafeItem, me: Member | null, recipient: Member | undefined,
  blocks: Block[], conversation: Conversation | undefined): Member | null {
  if (!me || !recipient || recipient.id !== item.recipientId || !item.conversationId || item.outcome === 'unavailable' ||
      conversation?.id !== item.conversationId || conversation.kind !== 'direct' || conversation.memberIds.length !== 2 ||
      !conversation.memberIds.includes(me.id) || !conversation.memberIds.includes(item.recipientId)) return null;
  return directProblem(me, recipient, blocks) ? null : recipient;
}

export interface ChatSummary {
  conversation: Conversation;
  title: string;
  ride: Ride | null;
  /** The newest message (removed ones included, so the list can say so). */
  last: {
    id: string; authorId: string; body: string | null; createdAt: string; removed: boolean; mediaCount: number;
    /** It's a voice note (and still there). */
    voice: boolean;
  } | null;
  unread: number;
  /** A chat with topics, once the list folds them in (foldTopics): how many are open and closed. */
  topics?: { open: number; closed: number };
  /** The topic the newest line (last) is from, when it's from one. */
  lastTopic?: string | null;
}

/** A photo or video in a feed, with who posted it and when. */
export interface FeedItem extends MessageMedia {
  /** The chat it was posted in; null for one added straight to the gallery. */
  conversationId: string | null;
  authorId: string;
  createdAt: string;
  /** Exact pagination boundary from the server; independent of the display timestamp. */
  cursor?: PhotoCursor;
  /** Added straight to the gallery (src/domain/gallery.ts): its album and caption. */
  gallery?: { rideId: string | null; caption: string | null; albumTitle?: string | null } | null;
}

/** What Add to the gallery sends. */
export interface GalleryAdd {
  rideId: string | null;
  caption: string;
  websiteOk: boolean;
  consent: boolean;
  files: PickedMedia[];
}

export interface RideWall {
  ride: Ride;
  /** The ride's chat; null when it has only gallery photos and no chat yet. */
  chatId: string | null;
  count: number;
  cover: FeedItem | null;
}

/** A GIF picked from the search. */
export interface GifPick {
  kind: 'gif';
  url: string;
  width: number;
  height: number;
}

/** A voice note just recorded on the phone (or in the browser), before it's uploaded. */
export interface VoiceRecording {
  kind: 'voice';
  uri: string;
  /** From the recorder, not the file: Chrome's recordings carry no length. */
  durationMs: number;
  /** The recording's own type on the web; phones record AAC in an .m4a file. */
  mimeType: string | null;
}

export type Attachment = PickedMedia | GifPick | VoiceRecording;

export interface ReportView {
  id: string;
  reason: string | null;
  createdAt: string;
  reporterId: string;
  message: {
    id: string; conversationId: string; authorId: string; body: string | null; mediaCount: number; createdAt: string;
    /** A reported voice note's recording, so a moderator can listen to it. */
    voice: { path: string; durationMs: number | null } | null;
  };
  conversation: Conversation;
}

/** The card under a link: from the page's Open Graph tags. */
export interface LinkPreview {
  url: string;
  site: string;
  title: string | null;
  description: string | null;
  image: string | null;
}

/** Something an image or video component can show: a web address, or a bundled demo picture. */
export type MediaSource = string | number;

export interface ChatContextValue {
  beginAlbumExport: BeginAlbumExport;
  beginArchivePhotos: (guard:()=>void)=>import('./privatePhotoOriginal').ArchivePhotos;
  /** Accepted album visibility changes. Ordinary gallery cache refreshes have their own revision. */
  albumContentRevision: string;
  homeSafe: HomeSafeCapability;
  /** Current local read evidence for the exact direct chat referenced in a Home Safe receipt. */
  resolveReceiptChat: (item: HomeSafeItem, requestId: string) => Member | null;
  /** False until the first list arrives. */
  ready: boolean;
  list: ChatSummary[];
  unreadTotal: number;
  /** Current live outgoing-block evidence for a private club equipment read. */
  captureAssetBlockEvidence?: () => () => boolean;
  refreshAssetBlockEvidence?: () => Promise<void>;
  /** The members I've blocked. */
  blocks: Block[];
  /** Messages I've reported that the board hasn't dealt with yet: hidden from me (member content rules). */
  reportedMessageIds: string[];
  conversation: (chatId: string) => Conversation | undefined;
  /** What's loaded of a chat, oldest first, without anyone I've blocked or anything I've reported. */
  messages: (chatId: string) => Message[];
  /** Reads one current message without inserting it into a paginated chat history. */
  lookupMessage: (messageId: string) => Promise<Message | null>;
  /** Exact current source, without inserting a lone old item into a paginated feed. */
  lookupMedia: (ref: BookmarkMediaRef) => Promise<FeedItem | null>;
  hasOlder: (chatId: string) => boolean;
  /** True once a chat's newest page has arrived since it was last opened. */
  pageLoaded: (chatId: string) => boolean;
  /** Seen by (src/domain/chatSeen.ts): everyone else who reads the chat and when they last saw it.
   *  Undefined until it's loaded, or while the club's database can't say yet. Kept fresh while the chat is open. */
  seenReads: (chatId: string) => SeenRead[] | undefined;
  /** Fetches Seen by for a chat afresh. */
  loadSeen: (chatId: string) => Promise<void>;
  /** Loads the newest page, marks the chat read and keeps it fresh until the returned close runs. */
  open: (chatId: string) => () => void;
  loadOlder: (chatId: string) => Promise<void>;
  send: (chatId: string, body: string, attachments: Attachment[], replyToId: string | null) => Promise<void>;
  remove: (messageId: string) => Promise<void>;
  /** Whether the club's database can edit messages yet (2026-12-01-chat-edit-design.md). */
  editsOn: boolean;
  /** New words for your own message, within 5 minutes of sending. */
  edit: (messageId: string, body: string) => Promise<void>;
  react: (messageId: string, emoji: string) => Promise<void>;
  /** Polls (2026-11-29-chat-polls-design.md): starts one, its question and answers locked from then on. */
  startPoll: (chatId: string, question: string, answers: string[], multi: boolean) => Promise<void>;
  /** Makes these answers my whole choice on a poll; none takes my vote back. */
  votePoll: (messageId: string, optionIds: string[]) => Promise<void>;
  endPoll: (messageId: string) => Promise<void>;
  pin: (chatId: string, messageId: string | null) => Promise<void>;
  report: (messageId: string, reason: string) => Promise<void>;
  setBlock: (memberId: string, blocked: boolean) => Promise<void>;
  openDirect: (memberId: string) => Promise<string>;
  /** Groups (board members and the NEC run them): starts one and gives its id. */
  createGroup: (name: string, memberIds: string[]) => Promise<string>;
  addToGroup: (chatId: string, memberIds: string[]) => Promise<void>;
  renameGroup: (chatId: string, name: string) => Promise<void>;
  /** A group's colour: one of the ride colours, or null to go by who's in it (2026-12-01-chat-colours-design.md). */
  setGroupArea: (chatId: string, area: RideCategory | null) => Promise<void>;
  removeFromGroup: (chatId: string, memberId: string) => Promise<void>;
  leaveGroup: (chatId: string) => Promise<void>;
  /** Topics inside board, committee and group chats (2026-11-24-chat-topics-design.md): starts one and gives its id. */
  startTopic: (chatId: string, name: string) => Promise<string>;
  renameTopic: (chatId: string, name: string) => Promise<void>;
  closeTopic: (chatId: string) => Promise<void>;
  reopenTopic: (chatId: string) => Promise<void>;
  rideChat: (rideId: string) => Promise<string>;
  reports: () => Promise<ReportView[]>;
  resolveReport: (reportId: string, remove: boolean) => Promise<void>;
  photos: (before?: PhotoBefore) => Promise<FeedItem[]>;
  galleryReportedMessages: () => Promise<readonly string[]>;
  searchPhotos: (search: Partial<GallerySearch>, before?: PhotoCursor) => Promise<GalleryPhotoPage>;
  searchAlbums: (search: Partial<AlbumSearch>, before?: AlbumCursor) => Promise<RideAlbumPage>;
  searchOptions: () => Promise<GallerySearchOptions>;
  rideWalls: () => Promise<RideWall[]>;
  rideWall: (rideId: string) => Promise<{ ride: Ride; chatId: string | null; media: FeedItem[] }>;
  /** The gallery: adds photos and videos straight to Photos; gives how many went in. */
  addToGallery: (add: GalleryAdd) => Promise<number>;
  /** Provider-owned foreground receipt/staging state, retained when its form leaves the stack. */
  gallerySession: (draftId: string, initial: GalleryDraft) => GallerySession;
  galleryUnsettled: () => { draftId: string; session: GallerySession } | null;
  galleryRecovery: { state: GalleryRegistrySnapshot; reload(): Promise<void> };
  galleryRemoval: GalleryRemovalCapability;
  /** Changes invalidate current photos, saved previews and every prefetched gallery page. */
  galleryRevision: string;
  reportedGalleryIds: string[];
  invalidateGallery: () => void;
  removeGalleryItem: (id: string) => Promise<void>;
  /** What members ticked "OK for the website", waiting for the website crew. Empty for anyone else. */
  galleryForSite: () => Promise<GalleryItem[]>;
  /** Rides from the last 30 days the Add form can file under (the app's own ride list starts today). */
  galleryAlbums: (guard: import('../../domain/gallerySubmission').GalleryGuard) => Promise<Album[]>;
  approveGalleryForSite: (id: string, caption: string) => Promise<void>;
  declineGalleryForSite: (id: string) => Promise<void>;
  mediaUrl: (path: string) => Promise<MediaSource>;
  /** The card for a link, or null when the page has nothing to show (or can't be reached). */
  linkPreview: (url: string) => Promise<LinkPreview | null>;
  refresh: () => Promise<void>;
}

export const ChatContext = createContext<ChatContextValue | null>(null);

export function useChat(): ChatContextValue {
  const value = useContext(ChatContext);
  if (!value) throw new Error('useChat needs a ChatProvider above it.');
  return value;
}
