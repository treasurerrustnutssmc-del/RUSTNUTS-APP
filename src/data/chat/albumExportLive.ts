import { ArchiveOriginalUnavailable, captureArchivePhotos, parseExactPhoto, type PhysicalIO, type PhysicalMedia } from './privatePhotoOriginal';
import { ALBUM_PAGE_TARGET, albumDisplayCredit, isAlbumId } from '../../domain/albumExport';
import { cleanGallerySearch } from '../../domain/gallerySearch';
import { createGalleryUploadNamespace } from '../../domain/galleryUploadJournal';
import type { AlbumGuard, AlbumLiveOriginal, AlbumObjectVersion } from '../albumExportPorts';
import { liveSessionIdFromAccessToken, type LiveSessionIdentity } from '../liveSessionIdentity';
import { albumContext, albumMemberStatus, captureAlbumSource, requireAlbum, type AlbumLocalCredits, type AlbumSourceRead } from './albumExportSource';
import { galleryTransport } from './galleryTransport';

export interface LiveOptions {
  ownerId: string; url: string; key: string; identity: LiveSessionIdentity; guard: AlbumGuard;
  getSession(): Promise<{ data: { session: { user: { id: string }; access_token: string } | null }; error: unknown }>;
  fetcher?: typeof fetch;
  assertBearer?(headers: Headers): void;
  localCredits?: AlbumLocalCredits;
}
const BUCKET = 'chat-media';

function validatePath(item: PhysicalMedia) {
  const parts = item.path.split('/');
  requireAlbum(parts.every(p => /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(p)));
  if (item.ref.kind === 'gallery_media') {
    requireAlbum(parts.length === 3 && parts[0] === 'gallery' && isAlbumId(parts[1], 'live') &&
      (item.authorId === null || parts[1] === item.authorId));
  } else requireAlbum(parts.length === 2 && parts[0] === item.conversationId);
}

function rows(value: unknown): Record<string, unknown>[] {
  requireAlbum(Array.isArray(value) && value.every(row => row && typeof row === 'object' && !Array.isArray(row)));
  return value;
}
async function result<T>(query: PromiseLike<{ error: unknown; data: T }>, op: AlbumSourceRead) {
  op.guard();
  const response = await query; op.guard();
  if (response.error) throw new Error('The private album could not be read. Try again.');
  return response.data;
}
function versionOf(version: unknown, etag: unknown): AlbumObjectVersion {
  const strongETag = typeof etag === 'string' && /^"[!#-~]+"$/.test(etag) ? etag : null;
  if (typeof version === 'string' && /^[A-Za-z0-9_.-]+$/.test(version)) return Object.freeze({ kind: 'version', versionId: version, strongETag });
  requireAlbum(strongETag);
  return Object.freeze({ kind: 'strong-etag', strongETag });
}

function livePhotoAccess(options: LiveOptions, screenGuard: AlbumGuard, archive=false) {
  const { ownerId, identity } = options, captured = identity.capture(ownerId);
  const guard = () => { screenGuard(); options.guard(); requireAlbum(captured()); };
  const project = createGalleryUploadNamespace(options.url, ownerId).project;
  const configured = new URL(project), origin = configured.origin;
  const client = async (op: AlbumSourceRead) => {
    op.guard();
    const checked = await options.getSession();
    const session = checked.data.session;
    // A failed lookup has no authoritative session result. An explicit auth refusal does.
    if (checked.error) {
      const error = checked.error as { status?: number; name?: string };
      if (error.status === 401 || error.status === 403 || error.name === 'AuthSessionMissingError') op.retire();
      op.guard();
      throw new Error('The private album could not be read. Try again.');
    }
    if (!session || session.user?.id !== ownerId) return op.retire();
    const token = session.access_token, sessionId = liveSessionIdFromAccessToken(token);
    const verify = () => { if (!identity.matches(ownerId, sessionId)) op.retire(); op.guard(); };
    verify();
    return galleryTransport(project, options.key, token, verify, async (input, init) => {
      verify();
      const headers = new Headers(init?.headers);
      requireAlbum(headers.get('authorization') === 'Bearer ' + token); options.assertBearer?.(headers);
      if (op.beforeSign && new URL(String(input)).pathname.includes('/storage/v1/object/sign/')) { await op.beforeSign(); verify(); }
      const response = await (options.fetcher ?? fetch)(input, { ...init, signal: op.signal, redirect: 'error',
        cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      // A returned denial applies to this capture even if its operation was cancelled while in flight.
      if ([401, 403, 404].includes(response.status) && !(archive && [403,404].includes(response.status) && new URL(String(input)).pathname.includes('/storage/v1/object/info/'))) op.retire();
      verify();
      // PostgREST's client maps an empty HTTP success to null as well. Only JSON null is a source decision.
      if (response.ok && new URL(String(input)).pathname.endsWith('/rpc/bookmark_source_media')) {
        requireAlbum(response.status === 200 && (await response.clone().text()).trim().length > 0); verify();
      }
      return response;
    });
  };
  const physical:PhysicalIO<PhysicalMedia> = {
    async inspect(item, op) {
      const db = await client(op); op.guard();
      const response=await db.storage.from(BUCKET).info(item.path);op.guard();
      if(archive && response.error && (response.error.status===403 || response.error.status===404 || ['403','404','NoSuchKey'].includes(response.error.statusCode??'')))throw new ArchiveOriginalUnavailable();
      const info=await result(Promise.resolve(response),op);op.guard();
      requireAlbum(info && info.name === item.path && info.bucketId === BUCKET && typeof info.id === 'string' && info.id.trim() &&
        info.archivedAt == null && info.isDeleteMarker !== true && typeof info.size === 'number' && Number.isSafeInteger(info.size) && info.size > 0 &&
        (info.contentType == null || typeof info.contentType === 'string'));
      return Object.freeze({ kind: 'live', bucket: BUCKET, path: item.path, objectId: info.id, bytes: info.size,
        contentType: info.contentType ?? null, version: versionOf(info.version, info.etag) } satisfies AlbumLiveOriginal);
    },
    async acquire(item, original, op) {
      requireAlbum(original.kind === 'live' && original.path === item.path);
      const db = await client(op); op.guard();
      const version = original.version.kind === 'version' ? { versionId: original.version.versionId } : undefined;
      const signed = await result(db.storage.from(BUCKET).createSignedUrl(item.path, 60, version), op); op.guard();
      requireAlbum(signed && typeof signed.signedUrl === 'string');
      const path = configured.pathname.replace(/\/$/, '') + '/storage/v1/object/sign/' + BUCKET + '/' + item.path;
      // Check the literal prefix before the URL parser normalizes dot segments or backslashes.
      requireAlbum(signed.signedUrl.startsWith(origin + path + '?') && !signed.signedUrl.includes('#'));
      const url = new URL(signed.signedUrl);
      requireAlbum(url.origin === origin && url.pathname === path && !url.username && !url.password &&
        url.searchParams.getAll('token').length === 1 && url.searchParams.get('token') && [...url.searchParams.keys()].every(k => k === 'token'));
      return { kind: 'live', original, storageBaseUrl: project, signedUrl: signed.signedUrl };
    },
  };
  return {client,guard,physical};
}
export function beginLiveAlbumExport(options:LiveOptions, rideId:string, screenGuard:AlbumGuard) {
  const {ownerId}=options, {client,guard,physical}=livePhotoAccess(options,screenGuard);
  return captureAlbumSource({ mode: 'live', ownerId, rideId, guard, validate: validatePath, localCredits: options.localCredits,
    async context(ids, op) {
      const db = await client(op); op.guard();
      const members = rows(await result(db.from('members').select('id,approval,status').eq('id', ownerId).limit(2), op));
      op.guard(); requireAlbum(members.length === 1); albumMemberStatus(ownerId, members[0]);
      const rides = rows(await result(db.from('rides').select('id,title,starts_at').eq('id', rideId).limit(2), op)); op.guard();
      requireAlbum(rides.length === 1);
      const chats = rows(await result(db.from('conversations').select('id,kind,ride_id').eq('kind', 'ride').eq('ride_id', rideId).limit(2), op)); op.guard();
      const context = albumContext('live', ownerId, rideId, members[0], rides[0], chats);
      const credits = new Map<string, string | null>();
      if (ids.length) {
        const directory = rows(await result(db.from('members').select('id,road_name,full_name').eq('approval', 'approved').in('id', ids), op)); op.guard();
        for (const row of directory) {
          requireAlbum(typeof row.id === 'string' && ids.includes(row.id) && !credits.has(row.id) &&
            (row.road_name === null || typeof row.road_name === 'string') && typeof row.full_name === 'string');
          credits.set(row.id, albumDisplayCredit({ roadName: row.road_name, fullName: row.full_name }));
        }
      }
      return { context, credits };
    },
    async page(ctx, before, op) {
      const db = await client(op); op.guard();
      const search = cleanGallerySearch({ rideId: ctx.rideId });
      return result(db.rpc('club_photos_search', { p_query: search.query, p_year: search.year, p_ride: search.rideId,
        p_author: search.authorId, p_before: before?.createdAt ?? null, p_before_id: before?.id ?? null,
        p_before_gallery: before?.gallery ?? null, p_limit: ALBUM_PAGE_TARGET }), op);
    },
    async exact(_ctx, ref, op) {
      const db = await client(op); op.guard();
      return result(db.rpc('bookmark_source_media', { p_kind: ref.kind, p_target: ref.targetId }), op);
    },
    ...physical,
  });
}
export function beginLiveArchivePhotos(options: LiveOptions, screenGuard: AlbumGuard) {
  const { client, guard, physical } = livePhotoAccess(options, screenGuard, true);
  options.localCredits?.watchArchiveActor?.(options.ownerId);
  const memberChecks = new WeakMap<object, Promise<void>>();
  return captureArchivePhotos({
    mode: 'live', guard, ...physical,
    async read(id, op) {
      const db = await client(op);
      op.guard();
      const batch = op.archiveBatch;
      let memberCheck = batch && memberChecks.get(batch);
      if (!memberCheck) {
        memberCheck = result(db.from('members').select('id,approval,status').eq('id', options.ownerId).limit(2), op).then(raw => {
          const members = rows(raw);
          requireAlbum(members.length === 1);
          albumMemberStatus(options.ownerId, members[0]);
        });
        if (batch) memberChecks.set(batch, memberCheck);
      }
      await memberCheck;
      op.guard();
      const raw = await result(db.rpc('bookmark_source_media', { p_kind: 'gallery_media', p_target: id }), op);
      let title: string | null = null;
      if (raw?.ride_id != null) {
        requireAlbum(isAlbumId(raw.ride_id, 'live'));
        const rides = rows(await result(db.from('rides').select('id,title').eq('id', raw.ride_id).limit(2), op));
        requireAlbum(rides.length === 1 && rides[0].id === raw.ride_id && typeof rides[0].title === 'string');
        title = rides[0].title;
      }
      const item = parseExactPhoto(raw, id, 'live', title);
      if (item) {
        validatePath(item);
        options.localCredits?.watchOriginal(item.authorId);
        options.localCredits?.watchArchiveRide?.(item.rideId);
      }
      return item;
    },
  });
}
