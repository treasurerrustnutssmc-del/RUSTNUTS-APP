import type { AlbumCandidatePage, AlbumExportContext, AlbumExportItem, AlbumMediaEvidence, AlbumPlan } from '../domain/albumExport';
import type { GalleryGuard } from '../domain/gallerySubmission';
import type { BookmarkMediaRef } from '../domain/memberBookmarks';
import type { PhotoCursor } from './chat/photoCursor';

export const ALBUM_EXPORT_LIMITS = Object.freeze({
  fileBytes: 50 * 1024 * 1024, mediaBytes: 128 * 1024 * 1024, overheadBytes: 1024 * 1024,
  pieceBytes: 256 * 1024, metadataConcurrency: 4, pageMs: 90_000, stalledMs: 30_000, preparationMs: 600_000,
  sweepMs: 90_000, admissionMs: 10_000, idleMs: 120_000, downloadGraceMs: 10_000,
});

/** Throws synchronously once the initiating capture or its operation is retired. */
export type AlbumGuard = GalleryGuard;
export class AlbumSizeLimit extends Error {
  constructor(readonly kind: 'file' | 'media' | 'overhead', readonly observedBytes: number, readonly limitBytes: number) {
    super('The album export exceeds its size limit.');
  }
}
export interface AlbumReadContext {
  readonly context: AlbumExportContext;
  /** Only successful bounded lookups through the approved ordinary-member directory. */
  readonly credits: ReadonlyMap<string, string | null>;
}
export type AlbumObjectVersion =
  | Readonly<{ kind: 'version'; versionId: string; strongETag: string | null }>
  | Readonly<{ kind: 'strong-etag'; strongETag: string }>;
interface OriginalMetadata {
  /** Stable object identity, independent of its locator. */
  readonly objectId: string;
  /** Positive, trusted length inspected before byte dispatch. */
  readonly bytes: number;
  readonly contentType: string | null;
}
export interface AlbumLiveOriginal extends OriginalMetadata {
  readonly kind: 'live';
  readonly bucket: 'chat-media';
  readonly path: string;
  readonly version: AlbumObjectVersion;
}
export interface AlbumDemoOriginal extends OriginalMetadata {
  readonly kind: 'demo-bundled' | 'demo-file';
  /** Immutable packaged asset revision or verifiable current local file revision. */
  readonly revision: string;
}
export type AlbumOriginal = AlbumLiveOriginal | AlbumDemoOriginal;

/** Compare the closed package's private evidence with a new inspection of the current object. */
export function sameAlbumOriginal(a: AlbumOriginal, b: AlbumOriginal): boolean {
  if (a.kind !== b.kind || a.objectId !== b.objectId || a.bytes !== b.bytes || a.contentType !== b.contentType) return false;
  if (a.kind === 'live' && b.kind === 'live') {
    return a.bucket === b.bucket && a.path === b.path && a.version.kind === b.version.kind
      && a.version.strongETag === b.version.strongETag
      && (a.version.kind !== 'version' || (b.version.kind === 'version' && a.version.versionId === b.version.versionId));
  }
  return a.kind !== 'live' && b.kind !== 'live' && a.revision === b.revision;
}

/** Private, short-lived dispatch instructions. The live adapter validates the signed route, origin and revision again on open. */
export type AlbumAcquisitionTicket =
  | Readonly<{ kind: 'live'; original: AlbumLiveOriginal; storageBaseUrl: string; signedUrl: string }>
  | Readonly<{ kind: 'demo-bundled'; original: AlbumDemoOriginal & { kind: 'demo-bundled' };
      asset: number | Readonly<{ uri: string }> }>
  | Readonly<{ kind: 'demo-web-file'; original: AlbumDemoOriginal & { kind: 'demo-file' }; file: File }>
  | Readonly<{ kind: 'demo-file'; original: AlbumDemoOriginal & { kind: 'demo-file' }; uri: string }>;

export interface AlbumExportSource {
  readonly guard: AlbumGuard;
  /** Sources observing local directory publications pin these retained authors in addition to a bounded lookup.
   * Full and Selected can contain 120 disjoint authors each after recovery. No directory query is performed. */
  retainCredits?(authorIds: readonly string[]): void;
  readContext(authorIds: readonly string[], signal: AbortSignal): Promise<AlbumReadContext>;
  /** Validates raw page, group and cursor evidence before exact reads may be scheduled. */
  readPage(before: PhotoCursor | null, signal: AbortSignal): Promise<AlbumCandidatePage>;
  readExact(ref: Readonly<BookmarkMediaRef>, signal: AbortSignal): Promise<AlbumMediaEvidence | null>;
  /** Always inspect the current path. Selecting an archived version here invalidates the final check. */
  inspectOriginal(item: AlbumMediaEvidence, signal: AbortSignal): Promise<AlbumOriginal>;
  /** Issue a revision-bound live ticket or verified demo handle. No original-byte transfer. */
  acquireOriginal(item: AlbumMediaEvidence, inspected: AlbumOriginal, signal: AbortSignal): Promise<AlbumAcquisitionTicket>;
}
export type BeginAlbumExport = (rideId: string, screenGuard: AlbumGuard) => AlbumExportSource;

export interface AlbumByteReader {
  /** Verified response identity, exact expected length and observed response content type. */
  readonly original: AlbumOriginal;
  readonly expectedBytes: number;
  readonly contentType: string | null;
  /** Null is EOF. Each nonempty piece fits the 256 KiB consumer budget. */
  read(): Promise<Uint8Array | null>;
  /** Interrupt an outstanding read immediately. Cleanup remains usable after guard retirement. */
  abort(): void;
  close(): Promise<void>;
}
export type AlbumHandoffResult = 'download-requested' | 'share-sheet-closed';
export interface AlbumArtifact {
  /** Measured from the closed artifact. A path or download URL is never exposed. */
  readonly bytes: number;
  /** Web dispatches in the same gesture. onInvoke marks actual external invocation for native lifecycle handling. */
  handoff(filename: string, guard: AlbumGuard, onInvoke: () => void): Promise<AlbumHandoffResult>;
  /** Idempotent, including after owner retirement. Respect native sheet ownership and activated browser grace. */
  dispose(): Promise<void>;
}
export interface AlbumSink {
  /** Resolves once this bounded piece drains. Caller waits before supplying the next piece. */
  write(piece: Uint8Array): Promise<void>;
  /** Finish once. Close, measure and verify before transferring artifact ownership; a mismatch rejects and is cleaned up. */
  finish(expectedZipBytes: number): Promise<AlbumArtifact>;
  /** Release unfinished output. Successful finish transfers disposal to the artifact. */
  dispose(): Promise<void>;
}
export interface AlbumExportFiles {
  readonly platform: 'web' | 'native';
  /** Only this operation dispatches original bytes. Guard at dispatch and validate response revision/length/MIME. */
  openBytes(ticket: AlbumAcquisitionTicket, guard: AlbumGuard, signal: AbortSignal): Promise<AlbumByteReader>;
  newSink(guard: AlbumGuard, signal: AbortSignal): Promise<AlbumSink>;
  /** Native probes OS availability before Ready. Web still needs a fresh user gesture. */
  canHandoff(guard: AlbumGuard, signal: AbortSignal): Promise<boolean>;
}

/** Controller checks exact evidence, inspects the current original, admits its size, obtains its ticket, opens
 * one reader and retains its object evidence for the final sweep. Dispose any reader that resolves after retirement. */
export type OpenAlbumItem = (item: AlbumExportItem, remainingMediaBytes: number) => Promise<AlbumByteReader>;
export interface AlbumWriteProgress {
  readonly completedFiles: number;
  readonly observedMediaBytes: number;
  readonly writtenZipBytes: number;
}
export interface AlbumZipPlan extends AlbumPlan {
  /** UTC ISO timestamp fixed once for the manifest and every ZIP entry. */
  readonly preparedAt: string;
}
/** Writer drains sequentially, closes every reader and finishes its sink once. The controller receives the sole
 * finished artifact, checks final access, admits a single external handoff, and disposes even a late result. */
export type WriteAlbumZip = (plan: AlbumZipPlan, open: OpenAlbumItem, sink: AlbumSink, guard: AlbumGuard,
  progress: (value: AlbumWriteProgress) => void) => Promise<AlbumArtifact>;
