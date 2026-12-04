import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ALBUM_MAX_FILES, AlbumContentChanged, isAlbumId, isAlbumInstant, parseAlbumExact, parseAlbumPage,
  type AlbumExportContext, type AlbumMediaEvidence, type AlbumMode } from '../../domain/albumExport';
import type { BookmarkMediaRef } from '../../domain/memberBookmarks';
import { AlbumExportLocalContent, type AlbumLocalCredits } from '../albumExportLocalContent';
import { AlbumTransferFailure } from '../albumExportFailures';
import type { AlbumAcquisitionTicket, AlbumExportSource, AlbumGuard, AlbumOriginal, AlbumReadContext } from '../albumExportPorts';
import type { PhotoCursor } from './photoCursor';

export type { AlbumLocalCredits } from '../albumExportLocalContent';

export function requireAlbum(ok: unknown): asserts ok {
  if (!ok) throw new AlbumContentChanged();
}

/** Rendered chat visibility and synchronously accepted club changes both guard the same source. */
export function useAlbumContentRevision(projection: string) {
  const local = useContext(AlbumExportLocalContent);
  const [publication, setPublication] = useState(0);
  const revision = JSON.stringify([publication, projection]);
  const marker = useMemo(() => Symbol(revision), [revision]);
  const current = useRef({ marker: null as symbol | null, revision: 0 });
  const retire = useCallback(() => {
    current.current.marker = null;
    current.current.revision++;
    setPublication(n => n + 1);
  }, []);
  useLayoutEffect(() => {
    const scope = current.current;
    scope.marker = marker;
    return () => { scope.marker = null; scope.revision++; };
  }, [marker]);
  return useMemo(() => ({
    capture(rideId: string | null) {
      requireAlbum(local && current.current.marker === marker);
      const at = current.current.revision, facts = local(rideId);
      return {
        ...facts,
        guard() {
          requireAlbum(current.current.marker === marker && current.current.revision === at);
          facts.guard();
        },
      };
    },
    revision, retire,
  }), [local, marker, revision, retire]);
}

export function albumMemberStatus(ownerId: string, member: Record<string, unknown>): AlbumExportContext['memberStatus'] {
  const status = member.status;
  requireAlbum(member.id === ownerId && member.approval === 'approved' &&
    (status === 'introduced' || status === 'fng' || status === 'full' || status === 'nomad' || status === 'supporter' || status === 'legacy'));
  return status;
}
export function albumContext(mode: AlbumMode, ownerId: string, rideId: string, member: Record<string, unknown>,
  ride: Record<string, unknown>, chats: readonly Record<string, unknown>[]): AlbumExportContext {
  const status = albumMemberStatus(ownerId, member);
  requireAlbum(ride.id === rideId && typeof ride.title === 'string' && ride.title.trim() && isAlbumInstant(ride.starts_at));
  requireAlbum(chats.length <= 1);
  const chat = chats[0];
  if (chat) requireAlbum(chat.kind === 'ride' && chat.ride_id === rideId && isAlbumId(chat.id, mode));
  return Object.freeze({ mode, ownerId, approval: 'approved', memberStatus: status, rideId, rideTitle: ride.title,
    rideStartsAt: ride.starts_at, rideChatId: chat ? chat.id as string : null });
}

interface Read { guard: AlbumGuard; signal: AbortSignal; retire(): never; archiveBatch?:object; beforeSign?:()=>Promise<void> }
interface SourceIO {
  mode: AlbumMode; ownerId: string; rideId: string; guard: AlbumGuard;
  context(ids: readonly string[], op: Read): Promise<AlbumReadContext>;
  page(ctx: AlbumExportContext, before: PhotoCursor | null, op: Read): Promise<unknown>;
  exact(ctx: AlbumExportContext, ref: BookmarkMediaRef, op: Read): Promise<unknown>;
  validate?(item: AlbumMediaEvidence): void;
  localCredits?: AlbumLocalCredits;
  inspect(item: AlbumMediaEvidence, op: Read): Promise<AlbumOriginal>;
  acquire(item: AlbumMediaEvidence, original: AlbumOriginal, op: Read): Promise<AlbumAcquisitionTicket>;
}
export type AlbumSourceRead = Read;

/** Only a row returned by this capture's exact read can reach storage. Weak keys do not retain discarded pages. */
export function captureAlbumSource(io: SourceIO): AlbumExportSource {
  requireAlbum(isAlbumId(io.ownerId, io.mode) && isAlbumId(io.rideId, io.mode));
  let retired = false;
  const retire = (): never => { retired = true; throw new AlbumContentChanged(); };
  const guard = () => { requireAlbum(!retired); io.guard(); };
  guard();
  let context: AlbumExportContext | undefined;
  const exactItems = new WeakSet<AlbumMediaEvidence>(), inspected = new WeakMap<AlbumOriginal, AlbumMediaEvidence>();
  const operation = (signal: AbortSignal): Read => {
    const check = () => {
      guard();
      // This signal belongs to one operation. Its timeout cannot retire a still-authorised source.
      if (signal.aborted) throw new AlbumTransferFailure();
    };
    check(); return { guard: check, signal, retire };
  };
  const readContext = async (ids: readonly string[], signal: AbortSignal) => {
    const op = operation(signal);
    requireAlbum(ids.length <= ALBUM_MAX_FILES && ids.every(id => isAlbumId(id, io.mode)));
    try {
      const bounded = [...new Set(ids)]; io.localCredits?.watchCredits(bounded);
      const result = await io.context(bounded, op);
      guard();
      if (context) requireAlbum(context.memberStatus === result.context.memberStatus && context.rideTitle === result.context.rideTitle &&
        context.rideStartsAt === result.context.rideStartsAt && context.rideChatId === result.context.rideChatId);
      op.guard();
      context = result.context;
      return result;
    } catch (error) {
      if (error instanceof AlbumContentChanged) retired = true;
      throw error;
    }
  };
  const source: AlbumExportSource = {
    guard, readContext,
    retainCredits(ids) {
      guard();
      requireAlbum(ids.length <= 2 * ALBUM_MAX_FILES && ids.every(id => isAlbumId(id, io.mode)));
      io.localCredits?.retainCredits(ids);
    },
    async readPage(before, signal) {
      const op = operation(signal);
      if (before) requireAlbum(isAlbumInstant(before.createdAt) && isAlbumId(before.id, io.mode) && typeof before.gallery === 'boolean');
      const boundary = before === null ? null : Object.freeze({ ...before });
      const ctx = context ?? (await readContext([], signal)).context; op.guard();
      const raw = await io.page(ctx, boundary, op); op.guard();
      const page = parseAlbumPage(raw, ctx, boundary);
      if (io.validate) page.candidates.forEach(io.validate);
      return page;
    },
    async readExact(ref, signal) {
      const op = operation(signal);
      requireAlbum((ref.kind === 'gallery_media' || ref.kind === 'chat_media') && isAlbumId(ref.targetId, io.mode));
      const requested = { ...ref };
      const ctx = context ?? (await readContext([], signal)).context; op.guard();
      const raw = await io.exact(ctx, requested, op); op.guard();
      const item = parseAlbumExact(raw, ctx, requested);
      if (item) { io.validate?.(item); exactItems.add(item); }
      return item;
    },
    async inspectOriginal(item, signal) {
      const op = operation(signal); requireAlbum(exactItems.has(item));
      io.localCredits?.watchOriginal(item.authorId);
      const value = await io.inspect(item, op); op.guard();
      inspected.set(value, item);
      return value;
    },
    async acquireOriginal(item, original, signal) {
      const op = operation(signal); requireAlbum(inspected.get(original) === item);
      const ticket = await io.acquire(item, original, op); op.guard();
      return Object.freeze(ticket);
    },
  };
  return Object.freeze(source);
}
