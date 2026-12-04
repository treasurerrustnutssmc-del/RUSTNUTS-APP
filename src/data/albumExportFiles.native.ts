import { AlbumAdmissionExpired, AlbumHandoffUnavailable, AlbumTransferFailure } from './albumExportFailures';
import { fetch as expoFetch } from 'expo/fetch';
import { Asset } from 'expo-asset';
import { randomUUID } from 'expo-crypto';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { ALBUM_EXPORT_LIMITS, type AlbumAcquisitionTicket, type AlbumArtifact, type AlbumExportFiles,
  type AlbumGuard, type AlbumOriginal, type AlbumSink } from './albumExportPorts';
import { dispatchAlbumInput, admitted, boundedReader, current, exportFilename, interruptible, openLive, openNetwork, openOwnedInput, outputBytes, privateFailure, validateInputMetadata, verified, type AlbumInputOwner, type ByteFetch } from './albumExportFiles.shared';

// Expo forwards headers, credentials, redirect and signal; it omits the browser cache option.
const fetchBytes: ByteFetch = (url, options) => expoFetch(url, { ...options, headers: { 'Cache-Control': 'no-store' } });
const folder = 'ride-album-export-v1';
const namePattern = /^album-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.zip$/;
const active = new Set<string>();
const retry = new Map<string, () => Promise<void>>();
const root = () => new Directory(Paths.cache, folder);
const flatUri = (dir: Directory, name: string) => dir.uri.replace(/\/+$/, '') + '/' + name;

function localInput(uri: string, original: AlbumOriginal, guard: AlbumGuard, signal: AbortSignal, owner: AlbumInputOwner) {
  current(guard, signal);
  verified(/^(?:file:\/\/\/|content:\/\/[^/]+\/|asset:\/\/\/)/.test(uri) && !/[\\?#]|%(?:2e|2f|5c)/i.test(uri)
    && !uri.split('/').some(p => p === '.' || p === '..'));
  const file = new File(uri);
  verified(file.exists);
  const contentType = file.type || null;
  validateInputMetadata(original, contentType);
  current(guard, signal);
  const handle = file.open(FileMode.ReadOnly);
  owner.own(async () => { handle.close(); });
  let pending: Promise<Uint8Array> | undefined;
  verified(handle.size === original.bytes);
  return boundedReader(original, contentType, {
    async next() {
      current(guard, signal); verified(handle.size === original.bytes);
      pending = handle.readBytes(ALBUM_EXPORT_LIMITS.pieceBytes);
      try {
        const bytes = await pending;
        current(guard, signal); verified(handle.size === original.bytes);
        return bytes.length ? bytes : null;
      } finally { pending = undefined; }
    },
    async close() {
      // The SDK does not guarantee concurrent operations on a handle are safe.
      try { await pending; } catch { /* close even on an IO error */ }
      handle.close();
    },
  }, guard, signal, owner);
}

async function nativeOpen(ticket: AlbumAcquisitionTicket, guard: AlbumGuard, signal: AbortSignal, owner: AlbumInputOwner) {
  current(guard, signal); admitted(ticket.original);
  if (ticket.kind === 'live') return dispatchAlbumInput(ticket,guard,signal,()=>openLive(ticket,fetchBytes,guard,signal,owner));
  verified(ticket.kind !== 'demo-web-file' && /^sha256:[a-f0-9]{64}$/.test(ticket.original.revision));
  if (ticket.kind === 'demo-file') return dispatchAlbumInput(ticket,guard,signal,()=>localInput(ticket.uri,ticket.original,guard,signal,owner));
  verified(typeof ticket.asset === 'number' && Number.isSafeInteger(ticket.asset) && ticket.asset > 0);
  const asset = Asset.fromModule(ticket.asset);
  let uri = asset.localUri || asset.uri;
  // Android drawable resources are package entries. Expo Asset can copy the selected immutable entry to its cache.
  if (/^[a-z][a-z0-9_]*$/.test(uri) || uri.startsWith('file:///android_res/')) {
    const resource = new Asset({ name: asset.name, type: asset.type, uri });
    current(guard, signal);
    // Expo owns the cache copy and cannot interrupt it. Hold the slot until the copy finishes.
    const copying=owner.trackAcquisition(Promise.resolve(dispatchAlbumInput(ticket,guard,signal,()=>resource.downloadAsync())));
    const copied = await interruptible(copying, signal);
    current(guard, signal); verified(copied.localUri);
    uri = copied.localUri;
  }
  if (/^https?:\/\//.test(uri)) {
    const url = new URL(uri); verified(!url.username && !url.password && !url.hash);
    return dispatchAlbumInput(ticket,guard,signal,()=>openNetwork(ticket.original,url.href,null,fetchBytes,guard,signal,owner));
  }
  return dispatchAlbumInput(ticket,guard,signal,()=>localInput(uri,ticket.original,guard,signal,owner));
}

function findOwned(file: File) {
  const dir = root();
  verified(namePattern.test(file.name) && file.uri === flatUri(dir, file.name));
  const entry = dir.list().find(child => child.name === file.name);
  if (entry) verified(entry instanceof File && entry.uri === file.uri);
  return entry;
}
async function prepareDirectory(guard: AlbumGuard, signal: AbortSignal) {
  current(guard, signal);
  for (const clean of [...retry.values()]) { await clean(); current(guard, signal); }
  const dir = root();
  dir.create({ idempotent: true });
  // Startup and same-process retries both use the exact exporter root. Never recurse.
  for (const entry of dir.list()) {
    if (entry instanceof File && namePattern.test(entry.name) && entry.uri === flatUri(dir, entry.name) && !active.has(entry.uri)) {
      entry.delete();
    }
  }
  return dir;
}
async function shareAvailable(): Promise<boolean> {
  try { return await Sharing.isAvailableAsync(); }
  catch { throw new AlbumHandoffUnavailable(); }
}

function shareArtifact(file: File, bytes: number, owner: AlbumGuard, clean: () => Promise<void>): AlbumArtifact {
  let retired = false, sheet = false;
  let pending: { guard: AlbumGuard } | undefined;
  return {
    bytes,
    async dispose() {
      retired = true;
      if (!sheet) await clean();
    },
    async handoff(filename, guard, onInvoke) {
      verified(!retired && !sheet);
      if (pending) {
        // The SDK availability probe cannot be cancelled. Only an expired preflight can be replaced.
        let expired = false;
        try { pending.guard(); } catch (error) {
          if (!(error instanceof AlbumAdmissionExpired)) throw error;
          expired = true;
        }
        verified(expired);
      }
      const attempt = { guard }; pending = attempt;
      let preserve = false;
      function check() { owner(); guard(); verified(!retired && pending === attempt); }
      try {
        check(); exportFilename(filename);
        let available: boolean;
        try { available = await shareAvailable(); } catch (error) { check(); throw error; }
        check();
        if (!available) throw new AlbumHandoffUnavailable();
        let stat: ReturnType<File['info']>;
        try { stat = file.info(); } catch { check(); throw new AlbumHandoffUnavailable(); }
        check();
        if (!stat.exists || stat.size !== bytes) throw new AlbumHandoffUnavailable();
        let share: () => Promise<void>;
        try {
          share = Sharing.shareAsync.bind(Sharing, file.uri, {
            mimeType: 'application/zip', UTI: 'public.zip-archive', dialogTitle: filename,
          });
        } catch { check(); throw new AlbumHandoffUnavailable(); }
        check(); onInvoke();
        // Only local retirement state may be inspected between the final admission and the bound OS call.
        verified(!retired && pending === attempt);
        sheet = true;
        try { await share(); }
        catch { check(); throw new AlbumHandoffUnavailable(); }
        return 'share-sheet-closed';
      } catch (error) {
        if (error instanceof AlbumAdmissionExpired && !sheet && !retired) { owner(); preserve = true; }
        throw error;
      } finally {
        // A late probe cannot delete the file or release a newer attempt's OS ownership.
        if (pending === attempt) {
          pending = undefined;
          if (!preserve) { retired = true; sheet = false; await clean(); }
        }
      }
    },
  };
}

async function nativeSink(guard: AlbumGuard, signal: AbortSignal): Promise<AlbumSink> {
  const dir = await prepareDirectory(guard, signal); current(guard, signal);
  const name = 'album-' + randomUUID() + '.zip';
  verified(namePattern.test(name));
  const file = new File(dir, name);
  verified(file.uri === flatUri(dir, name) && !active.has(file.uri));
  file.create({ overwrite: false });
  active.add(file.uri);
  let handle: ReturnType<File['open']> | undefined, pending: Promise<void> | undefined;
  let cleanup: Promise<void> | undefined, cleaned = false, open = true, transferred = false, written = 0;
  const writes = new AbortController();
  function closeHandle() { if (handle) { handle.close(); handle = undefined; } }
  function clean(): Promise<void> {
    if (cleaned) return Promise.resolve();
    return cleanup ??= Promise.resolve().then(async () => {
      try { await pending; } catch { /* an incomplete write still owns the file */ }
      closeHandle();
      findOwned(file)?.delete();
      active.delete(file.uri); retry.delete(file.uri); cleaned = true;
    }).catch(() => {
      retry.set(file.uri, clean);
      throw new AlbumTransferFailure();
    }).finally(() => { cleanup = undefined; });
  }
  function retire() {
    open = false; writes.abort(); signal.removeEventListener('abort', retire);
    if (!transferred) void clean().catch(() => {});
  }
  signal.addEventListener('abort', retire);
  try { current(guard, signal); handle = file.open(FileMode.WriteOnly); current(guard, signal); }
  catch (error) { retire(); await clean(); throw error; }
  return {
    async write(piece) {
      try {
        verified(open && handle && !pending); current(guard, signal);
        const total = outputBytes(written, piece);
        const io = handle.writeBytes(piece);
        pending = io;
        void io.finally(() => { if (pending === io) pending = undefined; }).catch(() => {});
        await interruptible(io, writes.signal);
        current(guard, signal); verified(open); written = total;
      } catch (error) { retire(); privateFailure(error, guard, signal); }
    },
    async finish(expected) {
      try {
        verified(open && handle && !pending && written > 0 && written === expected);
        current(guard, signal); open = false;
        closeHandle(); current(guard, signal);
        const stat = file.info();
        verified(stat.exists && stat.size === expected); current(guard, signal);
        transferred = true; signal.removeEventListener('abort', retire);
        return shareArtifact(file, stat.size, guard, clean);
      } catch (error) { if (!transferred) { retire(); await clean(); } privateFailure(error, guard, signal); }
    },
    async dispose() {
      if (transferred) return;
      retire(); await clean();
    },
  };
}

export function createAlbumExportFiles(): AlbumExportFiles {
  return {
    platform: 'native',
    openBytes(ticket, guard, signal) {
      return openOwnedInput(guard, signal, owner => nativeOpen(ticket, guard, signal, owner));
    },
    async newSink(guard, signal) {
      try { return await nativeSink(guard, signal); } catch (error) { privateFailure(error, guard, signal); }
    },
    async canHandoff(guard, signal) {
      current(guard, signal);
      try { return await interruptible(shareAvailable(), signal); }
      finally { current(guard, signal); }
    },
  };
}
