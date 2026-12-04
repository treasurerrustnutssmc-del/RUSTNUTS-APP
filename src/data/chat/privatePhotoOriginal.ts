import { AlbumContentChanged, isAlbumId, isAlbumInstant, type AlbumMediaEvidence, type AlbumMode } from '../../domain/albumExport';
import { sameAlbumOriginal, type AlbumAcquisitionTicket, type AlbumGuard, type AlbumOriginal } from '../albumExportPorts';
import { requireAlbum, type AlbumSourceRead } from './albumExportSource';
export class ArchiveOriginalUnavailable extends Error {
  constructor() {
    super('The original photograph is no longer available.');
  }
}
export type PhysicalMedia = Pick<AlbumMediaEvidence, 'ref' | 'path' | 'authorId' | 'conversationId' | 'kind'>;
export interface ExactPhoto extends PhysicalMedia {
  kind: 'photo';
  authorId: string;
  rideId: string | null;
  rideTitle: string | null;
  caption: string | null;
  postedAt: string;
}
export function parseExactPhoto(raw: unknown, id: string, mode: AlbumMode, rideTitle: string | null): ExactPhoto | null {
  if (raw === null) return null;
  requireAlbum(raw && typeof raw === 'object' && !Array.isArray(raw));
  const r = raw as Record<string, unknown>;
  requireAlbum(r.gallery === true && r.id === id && isAlbumId(id, mode) && r.conversation_id === null && r.message_id === null && r.position === 0 && (r.kind === 'photo' || r.kind === 'video') && (r.ride_id === null || isAlbumId(r.ride_id, mode)) && (r.author_id === null || isAlbumId(r.author_id, mode)) && isAlbumInstant(r.created_at) && (r.caption === null || typeof r.caption === 'string') && typeof r.path === 'string' && r.path.trim());
  if (r.kind === 'video' || r.author_id === null) return null;
  requireAlbum(r.ride_id === null ? rideTitle === null : typeof rideTitle === 'string' && rideTitle.trim());
  return Object.freeze({
    ref: Object.freeze({
      kind: 'gallery_media' as const,
      targetId: id
    }),
    kind: 'photo',
    path: r.path,
    conversationId: null,
    authorId: r.author_id,
    rideId: r.ride_id,
    rideTitle,
    caption: r.caption,
    postedAt: r.created_at
  });
}
export interface ArchivePhotos {
  guard(): void;
  exact(id: string, signal: AbortSignal): Promise<ExactPhoto | null>;
  inspect(item: ExactPhoto, signal: AbortSignal): Promise<AlbumOriginal>;
  acquire(item: ExactPhoto, original: AlbumOriginal, signal: AbortSignal, beforeSign?: () => Promise<void>): Promise<AlbumAcquisitionTicket>;
}
export interface PhysicalIO<T extends PhysicalMedia> {
  inspect(item: T, op: AlbumSourceRead): Promise<AlbumOriginal>;
  acquire(item: T, original: AlbumOriginal, op: AlbumSourceRead): Promise<AlbumAcquisitionTicket>;
}
type Observation = { item: ExactPhoto; original: AlbumOriginal };
type Observe = (id: string, signal: AbortSignal, accepts: (item: ExactPhoto) => boolean, batch?: object) => Promise<Observation | null>;
const observers = new WeakMap<ArchivePhotos, Observe>();
/** One fresh ordinary row and one Storage measurement inside the issuing capture. */
export async function observeArchivePhoto(source: ArchivePhotos, id: string, signal: AbortSignal,
  accepts: (item: ExactPhoto) => boolean, batch?: object): Promise<Observation | null> {
  const observe = observers.get(source);
  if (observe) return observe(id, signal, accepts, batch);
  const item = await source.exact(id, signal);
  return item && accepts(item) ? { item, original: await source.inspect(item, signal) } : null;
}
export function captureArchivePhotos(io: PhysicalIO<ExactPhoto> & {
  guard: AlbumGuard;
  mode: AlbumMode;
  read(id: string, op: AlbumSourceRead): Promise<ExactPhoto | null>;
}): ArchivePhotos {
  const exactItems = new WeakSet<ExactPhoto>(),
    originals = new WeakMap<AlbumOriginal, ExactPhoto>();
  let retired = false;
  const guard = () => {
    requireAlbum(!retired);
    io.guard();
  };
  const operation = (signal: AbortSignal, beforeSign?: () => Promise<void>): AlbumSourceRead => ({
    signal,
    beforeSign,
    guard: () => {
      guard();
      signal.throwIfAborted();
    },
    retire: () => {
      retired = true;
      throw new AlbumContentChanged();
    }
  });
  const current = async (item: ExactPhoto, op: AlbumSourceRead) => {
    op.guard();
    requireAlbum(exactItems.has(item));
    const fresh = await io.read(item.ref.targetId, op);
    op.guard();
    requireAlbum(fresh && JSON.stringify(item) === JSON.stringify(fresh));
  };
  async function readExact(id: string, op: AlbumSourceRead) {
    op.guard();
    requireAlbum(isAlbumId(id, io.mode));
    const item = await io.read(id, op);
    op.guard();
    if (item) {
      requireAlbum(item.ref.kind === 'gallery_media' && item.ref.targetId === id && item.kind === 'photo');
      exactItems.add(item);
    }
    return item;
  }
  guard();
  const source = Object.freeze({
    guard,
    exact: (id: string, signal: AbortSignal) => readExact(id, operation(signal)),
    async inspect(item: ExactPhoto, signal: AbortSignal) {
      const op = operation(signal);
      await current(item, op);
      op.guard();
      const original = await io.inspect(item, op);
      op.guard();
      originals.set(original, item);
      return original;
    },
    async acquire(item: ExactPhoto, original: AlbumOriginal, signal: AbortSignal, beforeSign?: () => Promise<void>) {
      const op = operation(signal, beforeSign);
      op.guard();
      requireAlbum(originals.get(original) === item);
      originals.delete(original);
      await current(item, op);
      op.guard();
      const fresh = await io.inspect(item, op);
      op.guard();
      requireAlbum(sameAlbumOriginal(original, fresh));
      const ticket = await io.acquire(item, original, op);
      op.guard();
      requireAlbum(ticket.original === original);
      return Object.freeze(ticket);
    }
  });
  observers.set(source, async (id, signal, accepts, batch) => {
    const op = { ...operation(signal), archiveBatch: batch };
    const item = await readExact(id, op);
    if (!item || !accepts(item)) return null;
    op.guard();
    const original = await io.inspect(item, op);
    op.guard();
    originals.set(original, item);
    return { item, original };
  });
  return source;
}
