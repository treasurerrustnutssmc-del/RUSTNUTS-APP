import { ArchiveOriginalUnavailable, captureArchivePhotos, parseExactPhoto, type PhysicalMedia, type PhysicalIO } from './privatePhotoOriginal';
import { albumDisplayCredit, parseAlbumExact, sameAlbumEvidence, type AlbumExportContext, type AlbumMediaEvidence } from '../../domain/albumExport';
import type { PickedMedia } from '../../domain/chat';
import { bookmarkTarget, type BookmarkMediaRef } from '../../domain/memberBookmarks';
import type { ClubData, Member } from '../../domain/types';
import { ALBUM_EXPORT_LIMITS, AlbumSizeLimit, type AlbumAcquisitionTicket, type AlbumGuard } from '../albumExportPorts';
import { sourceMedia } from '../memberBookmarksContent';
import { albumContext, albumMemberStatus, captureAlbumSource, requireAlbum, type AlbumLocalCredits, type AlbumSourceRead } from './albumExportSource';
import type { FeedItem } from './chatContext';
import type { ChatData } from './demoChatActions';
import { gallerySearchFrom } from './gallerySearch';
import type { PhotoCursor } from './photoCursor';

// These four files are packaged with the app. The source test checks every length and SHA-256 against the assets.
export const bundledAlbumPhotos: Readonly<Record<string, readonly [number, string]>> = Object.freeze({
  'demo/coast-road.jpg': [23162, '4afd62d16a562c47f6d9ccd2401d121d515a9e4d77e0d4da91c0750205d24972'],
  'demo/dusk-run.jpg': [26937, 'f3b04a92dc0488782603195a9079768054753dae5e03853f626442863f5c97c1'],
  'demo/servo-night.jpg': [22419, '4d905e49912721e464c155007183566804022e018e310bdc1f1d2a62f83dbdab'],
  'demo/twisties.jpg': [24716, 'ac1565a6e267ee72b6a8c1524aec2fab068ed379048582d5169c26d8c2109f55'],
});
type Asset = number | Readonly<{ uri: string }>;
export interface DemoPhotoOptions {
  ownerId: string; guard: AlbumGuard;
  localCredits?: AlbumLocalCredits;
  read(): [ChatData, ClubData, Member | null];
  bundled: Readonly<Record<string, Asset>>;
  picked(item: PhysicalMedia): Readonly<PickedMedia> | null;
  webOrigin?: string;
  nativeFile?(uri: string): Promise<{ info(): { exists: boolean; size?: number; modificationTime?: number; creationTime?: number };
    digest(algorithm: 'SHA-256'): Promise<string> }>;
}
const rawCursor = (cursor: PhotoCursor) => ({ id: cursor.id, gallery: cursor.gallery, created_at: cursor.createdAt });
function rawMedia(item: FeedItem, chat: ChatData) {
  const common = { id: item.id, kind: item.kind, path: item.path, created_at: item.createdAt, position: item.position,
    ...(item.cursor ? { cursor: rawCursor(item.cursor) } : {}) };
  if (item.gallery) {
    const record = chat.gallery?.find(r => r.id === item.id); requireAlbum(record);
    return { ...common, gallery: true, author_id: record.uploadedBy, message_id: null, conversation_id: null,
      ride_id: record.rideId, caption: record.caption };
  }
  return { ...common, author_id: item.authorId, message_id: item.messageId, conversation_id: item.conversationId };
}
function assetFor(value: Asset, origin: string | undefined): Asset {
  if (typeof value === 'number') { requireAlbum(Number.isSafeInteger(value) && value > 0); return value; }
  requireAlbum(value && typeof value.uri === 'string' && origin && !/[\\#]|%(?:2e|2f|5c)/i.test(value.uri) &&
    !value.uri.split(/[/?]/).some(segment => segment === '.' || segment === '..'));
  const url = new URL(value.uri, origin + '/');
  requireAlbum((url.protocol === 'http:' || url.protocol === 'https:') && url.origin === origin && !url.username && !url.password);
  return Object.freeze({ uri: url.href });
}
type DemoTicket = Exclude<AlbumAcquisitionTicket, { kind: 'live' }>;
const handles = new WeakMap<object, number>();
let nextHandle = 0;
function handleId(handle: object) {
  let id = handles.get(handle);
  if (id === undefined) { id = ++nextHandle; handles.set(handle, id); }
  return 'picker-' + id;
}

export function beginDemoAlbumExport(options: DemoPhotoOptions, rideId: string, screenGuard: AlbumGuard) {
  const { ownerId } = options;
  const guard = () => { screenGuard(); options.guard(); };
  const current = () => {
    const [chat, club, me] = options.read(); requireAlbum(me && me.id === ownerId);
    const rides = club.rides.filter(ride => ride.id === rideId); requireAlbum(rides.length === 1);
    const chats = chat.conversations.filter(c => c.kind === 'ride' && c.rideId === rideId)
      .map(c => ({ id: c.id, kind: c.kind, ride_id: c.rideId }));
    const ctx = albumContext('demo', ownerId, rideId, { id: me.id, approval: me.approval, status: me.status },
      { id: rides[0].id, title: rides[0].title, starts_at: rides[0].startsAt }, chats);
    return { chat, club, me, ctx };
  };
  const exact = (ctx: AlbumExportContext, ref: BookmarkMediaRef) => {
    const { chat, club, me, ctx: fresh } = current();
    requireAlbum(fresh.rideChatId === ctx.rideChatId && fresh.memberStatus === ctx.memberStatus);
    const sources = { ...chat, club, reportedMessageIds: chat.reports.filter(r => r.reporterId === ownerId && !r.resolvedAt).map(r => r.messageId) };
    const target = bookmarkTarget(me, ref, sources);
    if (!target) return null;
    const item = sourceMedia(ref, sources);
    requireAlbum(item && target.targetId === item.id && target.mediaKind === item.kind &&
      (ref.kind !== 'chat_media' || (target.messageId === item.messageId && target.conversationId === item.conversationId)));
    return rawMedia(item, chat);
  };
  const checkItem = (item: AlbumMediaEvidence) => {
    const { ctx } = current();
    const checked = parseAlbumExact(exact(ctx, item.ref), ctx, item.ref);
    requireAlbum(checked && sameAlbumEvidence(checked, item));
  };
  return captureAlbumSource({ mode: 'demo', ownerId, rideId, guard, localCredits: options.localCredits,
    async context(ids) {
      const { club, ctx } = current();
      const credits = new Map<string, string | null>();
      for (const person of club.members) {
        if (person.approval === 'approved' && ids.includes(person.id)) credits.set(person.id, albumDisplayCredit(person));
      }
      return { context: ctx, credits };
    },
    async page(ctx, before) {
      const { chat, club, me, ctx: fresh } = current();
      requireAlbum(fresh.rideChatId === ctx.rideChatId && fresh.memberStatus === ctx.memberStatus);
      const page = gallerySearchFrom(chat, club, me, { rideId }, before ?? undefined);
      return { items: page.items.map(item => rawMedia(item, chat)), total: page.total,
        next_cursor: page.nextCursor === null ? null : rawCursor(page.nextCursor) };
    },
    async exact(ctx, ref) { return exact(ctx, ref); },
    ...demoPhysical(options,checkItem),
  });
}
function demoPhysical<T extends PhysicalMedia>(options:DemoPhotoOptions,checkItem:(item:T)=>void,archive=false):PhysicalIO<T> {
  const observed = new WeakMap<object, { ticket: DemoTicket; pick?: Readonly<PickedMedia>; uri?: string }>();
  return {
    async inspect(item, op: AlbumSourceRead) {
      checkItem(item);
      const pick = options.picked(item);
      if (!pick) {
        if(archive && (!Object.hasOwn(bundledAlbumPhotos,item.path)||!Object.hasOwn(options.bundled,item.path)))throw new ArchiveOriginalUnavailable();
        requireAlbum(item.kind === 'photo' && Object.hasOwn(bundledAlbumPhotos, item.path) && Object.hasOwn(options.bundled, item.path));
        const asset = assetFor(options.bundled[item.path], options.webOrigin), [bytes, hash] = bundledAlbumPhotos[item.path];
        const original = Object.freeze({ kind: 'demo-bundled' as const, objectId: item.path, bytes, contentType: 'image/jpeg', revision: 'sha256:' + hash });
        observed.set(original, { ticket: { kind: 'demo-bundled', original, asset } }); return original;
      }
      requireAlbum(pick.kind === item.kind);
      if (pick.file) {
        const file = pick.file;
        requireAlbum(typeof File !== 'undefined' && file instanceof File && pick.uri.startsWith('blob:') &&
          options.webOrigin && new URL(pick.uri).origin === options.webOrigin && Number.isSafeInteger(file.size) && file.size > 0 &&
          (pick.fileSize === null || pick.fileSize === file.size));
        const id = handleId(file);
        const original = Object.freeze({ kind: 'demo-file' as const, objectId: id, bytes: file.size, contentType: file.type || null, revision: id });
        observed.set(original, { ticket: { kind: 'demo-web-file', original, file }, pick, uri: pick.uri }); return original;
      }
      if(archive && !pick.file && pick.uri.startsWith('blob:'))throw new ArchiveOriginalUnavailable();
      requireAlbum(options.nativeFile && /^(?:file:\/\/\/|content:\/\/[^/]+\/)/.test(pick.uri) &&
        !/[\\?#]|%(?:2e|2f|5c)/i.test(pick.uri) && !pick.uri.split('/').some(segment => segment === '.' || segment === '..'));
      const file = await options.nativeFile(pick.uri); op.guard();
      const stat = file.info(); op.guard();if(archive && !stat.exists)throw new ArchiveOriginalUnavailable();
      requireAlbum(stat.exists && typeof stat.size === 'number' && Number.isSafeInteger(stat.size) && stat.size > 0);
      if (stat.size > ALBUM_EXPORT_LIMITS.fileBytes) throw new AlbumSizeLimit('file', stat.size, ALBUM_EXPORT_LIMITS.fileBytes);
      const hash = await file.digest('SHA-256'); op.guard(); checkItem(item);
      const after = file.info();
      requireAlbum(after.exists && after.size === stat.size && after.creationTime === stat.creationTime &&
        after.modificationTime === stat.modificationTime && /^[a-f0-9]{64}$/.test(hash) && options.picked(item) === pick);
      const original = Object.freeze({ kind: 'demo-file' as const, objectId: handleId(pick), bytes: stat.size,
        contentType: pick.mimeType, revision: 'sha256:' + hash });
      observed.set(original, { ticket: { kind: 'demo-file', original, uri: pick.uri }, pick, uri: pick.uri }); return original;
    },
    async acquire(item, original, op) {
      if(op.beforeSign)await op.beforeSign(); op.guard();
      checkItem(item);
      const record = observed.get(original); requireAlbum(record);
      const { ticket } = record;
      if (ticket.kind === 'demo-bundled') {
        const asset = assetFor(options.bundled[item.path], options.webOrigin);
        requireAlbum(!options.picked(item) && (typeof ticket.asset === 'number' ? asset === ticket.asset :
          typeof asset === 'object' && asset.uri === ticket.asset.uri));
      } else {
        const pick = options.picked(item);
        requireAlbum(pick && pick === record.pick && pick.uri === record.uri &&
          (ticket.kind !== 'demo-web-file' || ticket.file === pick.file));
      }
      return ticket;
    },
  };
}

export function beginDemoArchivePhotos(options:DemoPhotoOptions, screenGuard:AlbumGuard) {
  const guard=()=>{screenGuard();options.guard();};
  options.localCredits?.watchArchiveActor?.(options.ownerId);
  return captureArchivePhotos({ mode:'demo',guard,...demoPhysical(options,guard,true),async read(id,op) {
    op.guard();const [chat,club,me]=options.read();
    requireAlbum(me && me.id===options.ownerId);albumMemberStatus(me.id,{id:me.id,status:me.status,approval:me.approval});
    const ref={kind:'gallery_media' as const,targetId:id},sources={...chat,club,reportedMessageIds:chat.reports.filter(r=>r.reporterId===me.id&&!r.resolvedAt).map(r=>r.messageId)};
    if(!bookmarkTarget(me,ref,sources))return null;
    const entry=sourceMedia(ref,sources);
    requireAlbum(entry && entry.gallery && entry.id===id);
    const raw=rawMedia(entry,chat);
    const ride=chat.gallery?.find(row=>row.id===id)?.rideId;
    const title=ride ? club.rides.find(r=>r.id===ride)?.title : null;
    const item=parseExactPhoto(raw,id,'demo',title??null);
    if(item){options.localCredits?.watchOriginal(item.authorId);options.localCredits?.watchArchiveRide?.(item.rideId);}
    return item;
  }});
}
