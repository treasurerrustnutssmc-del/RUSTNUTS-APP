import { AlbumAdmissionExpired, AlbumDownloadBlocked, AlbumHandoffUnavailable } from './albumExportFailures';
import { ALBUM_EXPORT_LIMITS, type AlbumArtifact, type AlbumExportFiles, type AlbumGuard, type AlbumSink } from './albumExportPorts';
import { dispatchAlbumInput, admitted, boundedReader, current, exportFilename, openLive, openNetwork, openOwnedInput, outputBytes, streamInput, validateInputMetadata, verified } from './albumExportFiles.shared';

function available() {
  try { return typeof Blob === 'function' && typeof URL.createObjectURL === 'function' && typeof URL.revokeObjectURL === 'function'
    && typeof document !== 'undefined' && !!document.body && 'download' in document.createElement('a'); }
  catch { throw new AlbumHandoffUnavailable(); }
}

function downloadArtifact(data: Blob, owner: AlbumGuard): AlbumArtifact {
  let blob: Blob | null = data;
  let used = false;
  return {
    bytes: data.size,
    async dispose() { blob = null; },
    async handoff(filename, guard, onInvoke) {
      verified(!used && blob); used = true;
      let url: string | null = null, anchor: HTMLAnchorElement | undefined, activated = false;
      let invoked = false, preserve = false;
      const revoke = () => { if (url) { URL.revokeObjectURL(url); url = null; } };
      const check = () => {
        owner(); guard();
        if (!blob || !available()) throw new AlbumHandoffUnavailable();
        if (globalThis.navigator?.userActivation?.isActive === false) throw new AlbumDownloadBlocked();
      };
      try {
        check(); exportFilename(filename);
        try {
          url = URL.createObjectURL(blob);
          const locator = new URL(url);
          if (locator.protocol !== 'blob:' || locator.origin !== location.origin || !url.startsWith('blob:' + location.origin + '/')) {
            throw new AlbumHandoffUnavailable();
          }
          anchor = document.createElement('a');
          anchor.href = url; anchor.download = filename; anchor.rel = 'noopener noreferrer'; anchor.style.display = 'none';
          document.body.appendChild(anchor);
        } catch { throw new AlbumHandoffUnavailable(); }
        let click: () => void;
        try { click = anchor.click.bind(anchor); } catch { throw new AlbumDownloadBlocked(); }
        check(); onInvoke();
        if (!blob) throw new AlbumHandoffUnavailable();
        invoked = true;
        try { click(); } catch { throw new AlbumDownloadBlocked(); }
        activated = true;
        return 'download-requested';
      } catch (error) {
        if (error instanceof AlbumAdmissionExpired && !invoked && blob) { owner(); preserve = true; }
        throw error;
      } finally {
        try {
          try { anchor?.remove(); } finally {
            if (activated) setTimeout(revoke, ALBUM_EXPORT_LIMITS.downloadGraceMs);
            else revoke();
          }
        } catch { preserve = false; throw new AlbumHandoffUnavailable(); }
        finally { if (preserve) used = false; else blob = null; }
      }
    },
  };
}

function webSink(guard: AlbumGuard, signal: AbortSignal): AlbumSink {
  current(guard, signal);
  const parts: Blob[] = [];
  let partial: Uint8Array<ArrayBuffer> | undefined;
  let offset = 0, written = 0, open = true;
  function close() {
    open = false; parts.length = 0; partial = undefined; signal.removeEventListener('abort', close);
  }
  signal.addEventListener('abort', close);
  return {
    async write(piece) {
      try {
        verified(open); current(guard, signal);
        written = outputBytes(written, piece);
        let start = 0;
        while (start < piece.length) {
          partial ??= new Uint8Array(ALBUM_EXPORT_LIMITS.pieceBytes);
          const count = Math.min(piece.length - start, partial.length - offset);
          partial.set(piece.subarray(start, start + count), offset);
          offset += count; start += count;
          if (offset === partial.length) { parts.push(new Blob([partial])); partial = undefined; offset = 0; }
        }
        current(guard, signal);
      } catch (error) { close(); throw error; }
    },
    async finish(expected) {
      try {
        verified(open && written > 0 && written === expected); current(guard, signal);
        if (partial) { parts.push(new Blob([partial.subarray(0, offset)])); partial = undefined; }
        const blob = new Blob(parts, { type: 'application/zip' });
        current(guard, signal); verified(blob.size === expected);
        return downloadArtifact(blob, guard);
      } finally { close(); }
    },
    async dispose() { close(); },
  };
}

export function createAlbumExportFiles(): AlbumExportFiles {
  return {
    platform: 'web',
    openBytes(ticket, guard, signal) {
      return openOwnedInput(guard, signal, async owner => {
        current(guard, signal); admitted(ticket.original);
        if (ticket.kind === 'live') return dispatchAlbumInput(ticket,guard,signal,()=>openLive(ticket,fetch,guard,signal,owner));
        if (ticket.kind === 'demo-web-file') {
          const { file, original } = ticket;
          verified(typeof File !== 'undefined' && file instanceof File && file.size === original.bytes
            && original.revision === original.objectId && /^picker-[1-9]\d*$/.test(original.revision));
          const type = file.type || null;
          validateInputMetadata(original, type);
          return dispatchAlbumInput(ticket,guard,signal,()=>{
            const input=streamInput(file.stream());
            owner.own(()=>input.close());
            return boundedReader(original,type,input,guard,signal,owner);
          });
        }
        verified(ticket.kind === 'demo-bundled' && /^sha256:[a-f0-9]{64}$/.test(ticket.original.revision));
        let uri: string;
        if (typeof ticket.asset === 'number') {
          const { Asset } = await import('expo-asset'); current(guard, signal);
          uri = Asset.fromModule(ticket.asset).uri;
        } else uri = ticket.asset.uri;
        verified(!/[\\#]|%(?:2e|2f|5c)/i.test(uri) && !uri.split(/[/?]/).some(p => p === '.' || p === '..'));
        const url = new URL(uri, location.href);
        verified(['http:', 'https:'].includes(url.protocol) && url.origin === location.origin && !url.username && !url.password);
        return dispatchAlbumInput(ticket,guard,signal,()=>openNetwork(ticket.original,url.href,null,fetch,guard,signal,owner));
      });
    },
    async newSink(guard, signal) { return webSink(guard, signal); },
    async canHandoff(guard, signal) { current(guard, signal); return available(); },
  };
}
