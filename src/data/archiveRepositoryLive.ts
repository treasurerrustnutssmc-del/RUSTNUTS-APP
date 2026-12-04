import { createGalleryUploadNamespace } from '../domain/galleryUploadJournal';
import { liveSessionIdFromAccessToken } from './liveSessionIdentity';
import type { LiveOptions } from './chat/albumExportLive';
import { ArchiveWriteNotSent, ArchiveRefused, ArchiveMutationRefused, ArchiveTransportError, type ArchiveBackend } from './archiveRepository';
import { HistoryUnavailable, parseHistoryRow, readStrictCountedRows } from './strictHistoryRows';
import { toHistory } from './social/liveSocial';

/** The writer emits a small JSON envelope. Fetch implementations without streams expose only text(). */
async function readYearbookDecision(response: Response) {
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > 1024)) throw new ArchiveTransportError();
  const reader = response.body?.getReader?.();
  if (!reader) {
    const data = await response.text();
    if (data.length > 1024 || new TextEncoder().encode(data).length > 1024) throw new ArchiveTransportError();
    return JSON.parse(data) as unknown;
  }
  const bytes = new Uint8Array(1024);
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (chunk.value.length > bytes.length - size) {
        await reader.cancel();
        throw new ArchiveTransportError();
      }
      bytes.set(chunk.value, size);
      size += chunk.value.length;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size))) as unknown;
  } finally {
    reader.releaseLock();
  }
}
/** Pin the installed SDK's current authenticated session and the configured project for this capture. */
export function createLiveArchiveBackend(options: LiveOptions): ArchiveBackend & {
  history(today: string, signal: AbortSignal): Promise<import('../domain/social/history').HistoryEntry[]>;
} {
  const {ownerId,identity}=options;
  const sameSession=identity.capture(ownerId);
  const base=createGalleryUploadNamespace(options.url,ownerId).project;
  let retired=false;
  function retire():never {retired=true;throw new ArchiveRefused();}
  function guard(){
    options.guard();
    if(retired || !sameSession())retire();
  }
  async function dispatch(route: string, init: RequestInit, signal: AbortSignal, onSend?: () => void) {
    guard();
    signal.throwIfAborted();
    const {
      data,
      error
    } = await options.getSession();
    guard();
    if(error){
      const failure=error as {status?:number;name?:string};
      if(failure.status===401 || failure.status===403 || failure.name==='AuthSessionMissingError')retire();
      signal.throwIfAborted();throw new ArchiveTransportError();
    }
    const token = data.session?.access_token;
    if (data.session?.user.id !== ownerId || !token || !identity.matches(ownerId, liveSessionIdFromAccessToken(token))) retire();
    signal.throwIfAborted();
    const headers = new Headers(init.headers);
    headers.set('authorization', 'Bearer ' + token);
    headers.set('apikey', options.key);
    options.assertBearer?.(headers);
    onSend?.();
    const response = await (options.fetcher ?? fetch)(base + '/rest/v1/' + route, {
      ...init,
      headers,
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer'
    });
    guard();
    if (response.status === 401) retire();
    if (response.status !== 403) signal.throwIfAborted();
    let body: unknown;
    try {
      body =
        route === 'rpc/archive_yearbook_check' ? await readYearbookDecision(response) : await response.json();
    } catch {
      if (response.status === 403) retire();
      throw new ArchiveTransportError();
    }
    const databaseError = body as { code?: string; message?: string } | null;
    const sqlRefusal = !response.ok && typeof databaseError?.message === 'string' &&
      ['22023', '42501', '55P03', 'P0001'].includes(databaseError.code ?? '');
    if (response.status === 403 && !sqlRefusal) retire();
    if (sqlRefusal && onSend) throw new ArchiveMutationRefused();
    guard();
    signal.throwIfAborted();
    return {
      response,
      body
    };
  }
  async function readHistory(today: string, s: AbortSignal) {
    const rows = await readStrictCountedRows(async (offset, size) => {
      const query = new URLSearchParams({
        select: 'id,happened_on,precision,title,story,added_by,archived_at',
        archived_at: 'is.null',
        order: 'id.asc',
        offset: String(offset),
        limit: String(size)
      });
      const {
        body,
        response
      } = await dispatch('club_history?' + query, {
        method: 'GET',
        headers: {
          Prefer: 'count=exact'
        }
      }, s);
      if (!response.ok && ['42P01', 'PGRST205'].includes((body as {
        code: string;
      })?.code)) throw new HistoryUnavailable();
      if (response.status !== 200 && response.status !== 206) throw new ArchiveTransportError();
      const range = response.headers.get('content-range');
      const m = range?.match(/^(?:(\d+)-(\d+)|\*)\/(\d+)$/);
      if (!m || !Array.isArray(body) || (body.length ? Number(m[1]) !== offset || Number(m[2]) !== offset + body.length - 1 : m[1] !== undefined)) throw new ArchiveTransportError();
      return {
        data: body,
        count: Number(m[3]),
        error: null
      };
    }, v => parseHistoryRow(v, today), guard, {
      size: 200
    });
    return toHistory(rows);
  }
  return {
    guard,history: readHistory,
    async call(name, args, signal) {
      if (
        ![
          'archive_detail',
          'archive_page',
          'archive_targets',
          'archive_stops',
          'archive_check',
          'archive_yearbook_check',
          'archive_save',
          'archive_place',
        ].includes(name)
      )
        throw new ArchiveTransportError();
      if (name === 'archive_yearbook_check' && new TextEncoder().encode(JSON.stringify(args)).length > 8192)
        throw new ArchiveTransportError();
      const mutation = name === 'archive_save' || name === 'archive_place';
      let dispatched = false;
      try {
        const { body, response } = await dispatch('rpc/' + name, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(args)
        }, signal, mutation ? () => { dispatched = true; } : undefined);
        if (response.status !== 200) throw new ArchiveTransportError();
        return body;
      } catch (error) {
        if (mutation && !dispatched) throw new ArchiveWriteNotSent();
        throw error;
      }
    }
  };
}
