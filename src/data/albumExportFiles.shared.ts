import { AlbumTransferFailure } from './albumExportFailures';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { AlbumContentChanged } from '../domain/albumExport';
import { ALBUM_EXPORT_LIMITS, AlbumSizeLimit, type AlbumAcquisitionTicket, type AlbumByteReader,
  type AlbumGuard, type AlbumLiveOriginal, type AlbumOriginal } from './albumExportPorts';

export function verified(value: unknown): asserts value {
  if (!value) throw new AlbumContentChanged();
}
// Only the archive reader binds a complete-purpose decision to its capture guard and ticket.
type ArchiveAdmission = {
  ticket: AlbumAcquisitionTicket;
  signal: AbortSignal;
  check: () => Promise<void>;
  fresh: boolean;
};
const archiveAdmissions = new WeakMap<AlbumGuard, ArchiveAdmission>();

export function archiveInputGuard(ticket: AlbumAcquisitionTicket, guard: AlbumGuard, signal: AbortSignal,
  check: () => Promise<void>): AlbumGuard {
  const bound = () => current(guard, signal);
  const admission = { ticket, signal, check, fresh: true };
  archiveAdmissions.set(bound, admission);
  // Immediate dispatch consumes the just-completed check. Any wait for cleanup, import or copy expires it.
  void Promise.resolve().then(() => { admission.fresh = false; });
  return bound;
}

export function dispatchAlbumInput<T>(ticket: AlbumAcquisitionTicket, guard: AlbumGuard, signal: AbortSignal,
  start: () => T): T | Promise<T> {
  const admission = archiveAdmissions.get(guard);
  if (!admission) return start();
  verified(admission.ticket === ticket && admission.signal === signal);
  if (admission.fresh) {
    admission.fresh = false;
    current(guard, signal);
    return start();
  }
  return admission.check().then(() => {
    current(guard, signal);
    return start();
  });
}
export function current(guard: AlbumGuard, signal: AbortSignal) {
  guard();
  if (signal.aborted) throw new Error('Album export cancelled.');
}
/** SDK/HTTP errors can include a signed URL or private path; only domain classifications leave this boundary. */
export function privateFailure(error: unknown, guard: AlbumGuard, signal: AbortSignal): never {
  current(guard, signal);
  if (error instanceof AlbumContentChanged || error instanceof AlbumSizeLimit) throw error;
  throw new AlbumTransferFailure();
}
export function admitted(original: AlbumOriginal) {
  verified(Number.isSafeInteger(original.bytes) && original.bytes > 0);
  if (original.bytes > ALBUM_EXPORT_LIMITS.fileBytes) throw new AlbumSizeLimit('file', original.bytes, ALBUM_EXPORT_LIMITS.fileBytes);
}
export function outputBytes(written: number, piece: Uint8Array) {
  verified(piece instanceof Uint8Array && piece.length > 0 && piece.length <= ALBUM_EXPORT_LIMITS.pieceBytes);
  const total = written + piece.length;
  if (total > ALBUM_EXPORT_LIMITS.mediaBytes + ALBUM_EXPORT_LIMITS.overheadBytes) {
    throw new AlbumSizeLimit('overhead', total - ALBUM_EXPORT_LIMITS.mediaBytes, ALBUM_EXPORT_LIMITS.overheadBytes);
  }
  return total;
}
export function exportFilename(filename: string) {
  verified(/^ride-album-\d{4}-\d{2}-\d{2}\.zip$/.test(filename));
}

/** Retire the caller immediately even if native IO takes longer to acknowledge cancellation. */
export function interruptible<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Error('Album export cancelled.'));
    signal.addEventListener('abort', stop);
    if (signal.aborted) stop();
    work.then(value => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) stop();
      else resolve(value);
    }, error => { signal.removeEventListener('abort', stop); reject(error); });
  });
}

/** One input may be opening, reading or retiring in this foreground runtime across all factories. */
let activeInput: AlbumInputOwner | undefined;
export class AlbumInputOwner {
  acquiring = false;
  retiring = false;
  private cleanup: () => Promise<void> = async () => {};
  private closing?: Promise<void>;

  own(cleanup: () => Promise<void>) { this.cleanup = cleanup; }

  /** Keep the input slot through physical settlement, even if our caller has already cancelled. */
  trackAcquisition<T>(work: Promise<T>, discard?: (result: T) => Promise<void>, stop?: () => void): Promise<T> {
    this.acquiring = true;
    const pending = work.finally(() => { this.acquiring = false; });
    this.own(async () => {
      stop?.();
      let result: T;
      try { result = await pending; } catch { return; } // A failed acquisition yielded no resource to discard.
      await discard?.(result);
    });
    return pending;
  }

  close(): Promise<void> {
    this.retiring = true;
    return this.closing ??= Promise.resolve().then(() => this.cleanup()).then(() => {
      if (activeInput === this) activeInput = undefined;
      this.cleanup = async () => {};
    }, () => {
      // A subsequent open or close retries this single owner, independently of its retired guard.
      this.closing = undefined;
      throw new AlbumTransferFailure();
    });
  }
}

export async function openOwnedInput(guard: AlbumGuard, signal: AbortSignal,
  acquire: (owner: AlbumInputOwner) => Promise<AlbumByteReader>): Promise<AlbumByteReader> {
  current(guard, signal);
  if (activeInput?.retiring) {
    await interruptible(activeInput.close(), signal);
    current(guard, signal);
  }
  if (activeInput) throw new AlbumTransferFailure();
  const owner = new AlbumInputOwner();
  activeInput = owner;
  try {
    const reader = await acquire(owner);
    current(guard, signal);
    return reader;
  } catch (error) {
    const cleanup = owner.close();
    // The slot still owns any pending SDK copy or GET and its eventual cleanup when the caller retires.
    if (signal.aborted && owner.acquiring) void cleanup.catch(() => {});
    else await cleanup;
    privateFailure(error, guard, signal);
  }
}

export interface AlbumInput {
  next(): Promise<Uint8Array | null>;
  close(): Promise<void>;
}
export function streamInput(body: ReadableStream<Uint8Array>): AlbumInput {
  const reader = body.getReader();
  let errored = false;
  void reader.closed.catch(() => { errored = true; });
  return {
    async next() {
      const { done, value } = await reader.read();
      return done ? null : value;
    },
    async close() {
      try { await reader.cancel(); } catch (error) { if (!errored) throw error; }
      reader.releaseLock();
    },
  };
}
export function mimeClaim(value: string | null) {
  if (value === null) return null;
  const type = value.split(';', 1)[0].trim().toLowerCase();
  if (type === 'application/octet-stream') return null;
  verified(['image/jpeg','image/png','image/webp','video/mp4','video/quicktime'].includes(type));
  return type;
}

export function validateInputMetadata(original: AlbumOriginal, contentType: string | null) {
  const inspected = mimeClaim(original.contentType), observed = mimeClaim(contentType);
  verified(!inspected || !observed || inspected === observed);
  if (original.kind !== 'live' && original.revision.startsWith('sha256:')) {
    verified(/^sha256:[a-f0-9]{64}$/.test(original.revision));
  }
}

export function boundedReader(original: AlbumOriginal, contentType: string | null, source: AlbumInput,
  guard: AlbumGuard, parent: AbortSignal, owner: AlbumInputOwner, stopTransport?: () => void): AlbumByteReader {
  const life = new AbortController();
  let busy = false, eof = false, received = 0;
  let tail: Uint8Array | undefined;
  const digest = original.kind !== 'live' && original.revision.startsWith('sha256:') ? sha256.create() : null;
  function stop() {
    if (life.signal.aborted) return;
    parent.removeEventListener('abort', abort);
    life.abort(); tail = undefined; digest?.destroy();
    stopTransport?.();
  }
  function close() { stop(); return owner.close(); }
  function abort() { void close().catch(() => {}); }
  owner.own(async () => { stop(); await source.close(); });
  parent.addEventListener('abort', abort);
  current(guard, parent);

  return {
    original, expectedBytes: original.bytes, contentType, close, abort,
    async read() {
      verified(!busy); busy = true;
      try {
        current(guard, life.signal);
        if (eof) return null;
        if (!tail) {
          const chunk = await interruptible(source.next(), life.signal);
          current(guard, life.signal);
          if (chunk === null) {
            verified(received === original.bytes);
            if (digest && original.kind !== 'live') verified('sha256:' + bytesToHex(digest.digest()) === original.revision);
            eof = true;
            return null;
          }
          verified(chunk instanceof Uint8Array && chunk.length > 0);
          received += chunk.length;
          if (received > ALBUM_EXPORT_LIMITS.fileBytes) throw new AlbumSizeLimit('file', received, ALBUM_EXPORT_LIMITS.fileBytes);
          verified(received <= original.bytes);
          tail = chunk;
        }
        const part = tail.subarray(0, ALBUM_EXPORT_LIMITS.pieceBytes);
        tail = part.length === tail.length ? undefined : tail.subarray(part.length);
        digest?.update(part);
        return part;
      } catch (error) { abort(); privateFailure(error, guard, parent); }
      finally { busy = false; }
    },
  };
}

type LiveTicket = Extract<AlbumAcquisitionTicket, {kind:'live'}>;
function locationFor(ticket: LiveTicket) {
  const { storageBaseUrl: base, signedUrl, original } = ticket;
  const project = new URL(base);
  verified((project.protocol === 'https:' || project.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(project.hostname))
    && !project.username && !project.password && !project.search && !project.hash
    && base === project.origin + project.pathname.replace(/\/+$/, '') && !/[\\#?]|%(?:2e|2f|5c)/i.test(base));
  verified(original.bucket === 'chat-media' && original.path.split('/').every(s => /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(s)));
  const target = base + '/storage/v1/object/sign/chat-media/' + original.path;
  verified(signedUrl.startsWith(target + '?token=') && !signedUrl.includes('#'));
  const url = new URL(signedUrl), tokens = url.searchParams.getAll('token');
  verified(url.origin + url.pathname === target && tokens.length === 1 && /^[A-Za-z0-9._~-]+$/.test(tokens[0]) && signedUrl === target + '?token=' + tokens[0] &&
    [...url.searchParams.keys()].every(key => key === 'token'));
  return { url: signedUrl, token: tokens[0] };
}
function tokenClaims(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts.every(s => /^[\w-]+$/.test(s)) || parts[1].length > 8192) return null;
  try {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    let bits = 0, count = 0, json = '';
    for (const char of parts[1]) {
      bits = (bits << 6) | alphabet.indexOf(char);
      count += 6;
      if (count >= 8) {
        count -= 8;
        json += String.fromCharCode((bits >>> count) & 255);
      }
    }
    const claims = JSON.parse(json);
    return claims && typeof claims === 'object' ? claims : null;
  } catch { return null; }
}
function verifyVersion(original: AlbumLiveOriginal, headers: Headers, token: string) {
  const version = original.version, responseETag = headers.get('etag');
  const strong = version.strongETag;
  if (strong !== null) {
    verified(/^"[!#-~]+"$/.test(strong));
    if (responseETag !== null) verified(responseETag === strong);
  }
  const claims = tokenClaims(token);
  if (claims) verified(claims.url === original.bucket + '/' + original.path &&
    (claims.scope === undefined || claims.scope === 'download') && !claims.transformations && !claims.format);
  const evidence = [claims?.versionId, ...['x-amz-version-id','x-version-id','x-object-version-id','x-supabase-version-id']
    .map(key => headers.get(key))].filter(value => value !== undefined && value !== null);
  verified(evidence.every(value => typeof value === 'string' && /^[A-Za-z0-9_.-]+$/.test(value) && value === evidence[0]));
  if (version.kind === 'strong-etag') { verified(strong !== null && responseETag === strong); return; }
  verified(/^[A-Za-z0-9_.-]+$/.test(version.versionId) && evidence.every(value => value === version.versionId));
  // Storage verifies this exact token on GET and selects its signed versionId for the signed bucket/path.
  verified(claims?.versionId === version.versionId || strong !== null && strong === responseETag);
}

interface ByteResponse {
  readonly status: number; readonly redirected: boolean; readonly headers: Headers; readonly url: string;
  readonly body: ReadableStream<Uint8Array> | null;
}
export type ByteFetch = (url: string, options: RequestInit) => Promise<ByteResponse>;
export async function openNetwork(original: AlbumOriginal, url: string, token: string | null, fetcher: ByteFetch,
  guard: AlbumGuard, parent: AbortSignal, owner: AlbumInputOwner): Promise<AlbumByteReader> {
  current(guard, parent); admitted(original);
  const network = new AbortController(), cancel = () => network.abort();
  const stop = () => { parent.removeEventListener('abort', cancel); cancel(); };
  parent.addEventListener('abort', cancel);
  owner.own(async () => { stop(); });
  current(guard, parent);
  const request = fetcher(url, { method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store',
    referrerPolicy: 'no-referrer', signal: network.signal });
  const pending = owner.trackAcquisition(request, async response => {
    if (response.body) {
      const input = streamInput(response.body);
      owner.own(() => input.close());
      await input.close();
    }
  }, stop);
  const response = await interruptible(pending, network.signal);
  current(guard, parent);
  if (response.status === 408 || response.status === 429 || response.status >= 500) throw new AlbumTransferFailure();
  verified(response.status === 200 && !response.redirected && (!response.url || response.url === url)
    && response.body && !response.headers.has('content-range') && !response.headers.has('x-transformations'));
  const encoding = response.headers.get('content-encoding');
  verified(encoding === null || encoding.trim().toLowerCase() === 'identity');
  const length = response.headers.get('content-length');
  if (length !== null) verified(/^[1-9]\d*$/.test(length) && Number(length) === original.bytes);
  if (original.kind === 'live') { verified(token !== null); verifyVersion(original, response.headers, token); }
  const type = response.headers.get('content-type');
  validateInputMetadata(original, type);
  const input = streamInput(response.body);
  owner.own(async () => { stop(); await input.close(); });
  return boundedReader(original, type, input, guard, parent, owner, stop);
}
export function openLive(ticket: LiveTicket, fetcher: ByteFetch, guard: AlbumGuard, signal: AbortSignal, owner: AlbumInputOwner) {
  current(guard, signal); admitted(ticket.original);
  const { url, token } = locationFor(ticket);
  return openNetwork(ticket.original, url, token, fetcher, guard, signal, owner);
}
