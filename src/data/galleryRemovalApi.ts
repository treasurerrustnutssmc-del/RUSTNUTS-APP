import { cleanGalleryRemoval, type GalleryRemovalCursor, type GalleryRemovalInput, type GalleryRemovalPage, type GalleryRemovalStatus } from '../domain/galleryRemoval';
import type { GalleryGuard } from '../domain/gallerySubmission';
import type { FeedItem } from './chat/chatContext';
import { galleryOwnerAction } from './chat/galleryOwnerAction';
import { galleryTransport } from './chat/galleryTransport';
import { toFeedItem, type FeedJson } from './chat/liveChat';
import { friendlyError } from './friendlyError';

export class GalleryRemovalRequestError extends Error {
 constructor(message: string, readonly outcome: 'refused' | 'uncertain') { super(message); }
}
export interface GalleryRemovalApi {
 request(input: GalleryRemovalInput, guard?: GalleryGuard): Promise<GalleryRemovalStatus>;
 mine(cursor?: GalleryRemovalCursor, guard?: GalleryGuard): Promise<GalleryRemovalPage>;
 reviewMedia(reportId: string, guard?: GalleryGuard): Promise<FeedItem | null>;
}
export interface GalleryRemovalApiOptions {
 ownerId: string; url: string; key: string; begin(): GalleryGuard;
 checkOwner(guard: GalleryGuard): Promise<{ id: string; accessToken: string }>;
 fetcher?: typeof fetch;
}
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const instant = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const nullableString = (value: unknown): value is string | null => value === null || typeof value === 'string';
const uncertain = () => new GalleryRemovalRequestError('Couldn’t confirm this request. Check your connection and retry.','uncertain');

/** A strict whitelist keeps receipt keys, uploader details, paths and snapshots out of own history. */
export function galleryRemovalStatusFromJson(raw: unknown): GalleryRemovalStatus {
 if (!record(raw) || typeof raw.id !== 'string' || !raw.id || typeof raw.target_id !== 'string' || !raw.target_id ||
  !nullableString(raw.reason) || !instant(raw.created_at) || !(raw.resolved_at === null || instant(raw.resolved_at)) ||
  ![null,'removed','dismissed'].includes(raw.outcome as string | null) ||
  (raw.resolved_at === null) !== (raw.outcome === null)) throw uncertain();
 return {id:raw.id,targetId:raw.target_id,reason:raw.reason,createdAt:raw.created_at,resolvedAt:raw.resolved_at,outcome:raw.outcome as GalleryRemovalStatus['outcome']};
}
function pageFromJson(raw: unknown): GalleryRemovalPage {
 if (!record(raw) || !Array.isArray(raw.items) || !(raw.nextCursor === null || record(raw.nextCursor) && instant(raw.nextCursor.createdAt) && typeof raw.nextCursor.id === 'string')) throw uncertain();
 return {items:raw.items.map(galleryRemovalStatusFromJson),nextCursor:raw.nextCursor === null ? null :
  {createdAt:(raw.nextCursor as Record<string,string>).createdAt,id:(raw.nextCursor as Record<string,string>).id}};
}

/** Operation-scoped token plus final fetch guard: a shared client's next login never owns this RPC. */
export function createGalleryRemovalApi(options: GalleryRemovalApiOptions): GalleryRemovalApi {
 async function invoke(name: string, args: Record<string, unknown>, guard: GalleryGuard): Promise<unknown> {
  guard();
  return galleryOwnerAction(guard,options.checkOwner,async session => {
   if (session.id !== options.ownerId || !session.accessToken) throw new Error('Sign in with the original account.');
   const client=galleryTransport(options.url,options.key,session.accessToken,guard,options.fetcher);
   const {data,error}=await client.rpc(name,args);
   guard();
   if(error) {
    const code=error.code ?? '';
    const refused=code==='P0001' || code==='42501' || /^(22|23|40)/.test(code) || /^PGRST[123]/.test(code);
    throw new GalleryRemovalRequestError(friendlyError(error).message,refused?'refused':'uncertain');
   }
   return data;
  });
 }
 return {
  async request(input,guard=options.begin()) {
   const frozen=cleanGalleryRemoval(input);
   try {
    const raw=await invoke('request_gallery_removal',{p_target:frozen.targetId,p_reason:frozen.reason,p_client_ref:frozen.clientRef},guard);
    guard();const status=galleryRemovalStatusFromJson(raw);
    if(status.targetId!==frozen.targetId || (status.reason ?? '')!==frozen.reason) throw uncertain();
    return status;
   } catch(error) {
    guard(); // never translate an invalidated generation into a present-account error.
    if(error instanceof GalleryRemovalRequestError) throw error;
    throw uncertain();
   }
  },
  async mine(cursor,guard=options.begin()) {
   const raw=await invoke('my_gallery_removal_requests',{p_before:cursor?.createdAt ?? null,p_before_id:cursor?.id ?? null,p_limit:30},guard);
   guard();return pageFromJson(raw);
  },
  async reviewMedia(reportId,guard=options.begin()) {
   const raw=await invoke('gallery_report_media',{p_report:reportId},guard);guard();
   if(raw===null)return null;
   if(!record(raw) || raw.gallery!==true || !['photo','video'].includes(String(raw.kind)) || typeof raw.id!=='string' ||
    typeof raw.path!=='string' || !instant(raw.created_at)) throw new Error('That photo or video is unavailable.');
   return toFeedItem({...raw,author_id:raw.author_id ?? ''} as unknown as FeedJson);
  },
 };
}
