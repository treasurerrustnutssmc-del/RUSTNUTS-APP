import { createClient } from '@supabase/supabase-js';
import { liveSessionIdFromAccessToken } from '../liveSessionIdentity';
import type { Database } from '../database.types';
import {
  parseCommand, parseDetail, parseOutcome, parsePage, recordAccessOf, type AcceptedPage, type AssetCommand,
  type AssetPage, type ClubAssetsPort, type DetailReply, type Guard, type Mode, type PeoplePage, type RecordPage,
} from './clubAssetContract';
import { unavailable } from './clubAssetSession';

export type AssetRpcFunctions = {
  club_assets_page_v1: { Args: { p_filter: string; p_read: string; p_cursor: string | null; p_limit: number }; Returns: unknown };
  club_asset_detail_v1: { Args: { p_asset: string; p_read: string }; Returns: unknown };
  club_asset_records_v1: { Args: { p_asset: string; p_stream: string; p_read: string; p_cursor: string | null; p_limit: number }; Returns: unknown };
  club_asset_people_v1: { Args: { p_asset: string; p_purpose: string; p_query: string; p_read: string; p_cursor: string | null; p_limit: number }; Returns: unknown };
  club_asset_apply_v1: { Args: { p_request: string; p_op: string; p_asset: string; p_expected: number | null; p_input: AssetCommand['input'] }; Returns: unknown };
};
type Session = { data: { session: { user: { id: string; is_anonymous?: boolean }; access_token: string } | null }; error: unknown };
interface LiveIO {
  url: string; key: string; getSession(): Promise<Session>;
  matches(actor: string, sessionId: string | null, token: string): boolean;
}
export function createClubAssetLive(io: LiveIO, actor: string) {
  async function rpc<K extends keyof AssetRpcFunctions>(name: K, args: AssetRpcFunctions[K]['Args'], guard: Guard, dispatched?: () => void) {
    guard();
    const { data, error } = await io.getSession(); guard();
    const s = data.session, token = s?.access_token, sessionId = liveSessionIdFromAccessToken(token);
    if (error || !s || s.user.is_anonymous || s.user.id !== actor || !token || !sessionId) return unavailable();
    const verify = () => { guard(); if (!io.matches(actor, sessionId, token)) unavailable(); };
    verify();
    let success = false;
    const client = createClient<Database>(io.url, io.key, { accessToken: async () => { verify(); return token; },
      global: { fetch: async (url, init) => {
        verify();
        if (new Headers(init?.headers).get('Authorization') !== 'Bearer ' + token) return unavailable();
        dispatched?.();
        const response = await fetch(url, init); success = response.ok; return response;
      } } });
    // The endpoint and its parameters have already been paired by K at this boundary.
    const reply = await client.rpc(name, args).setHeader('Authorization', 'Bearer ' + token).retry(false);
    if (!dispatched) verify();
    if (reply.error || !success) {
      if (reply.error?.code === '40001' && reply.error.details === 'VIEW_CHANGED') throw new Error('VIEW_CHANGED');
      return unavailable();
    }
    return reply.data;
  }
  async function apply(input: AssetCommand, guard: Guard, dispatched: () => void) {
    const c = parseCommand(input, 'live');
    const frozen = parseCommand({ ...c, input: { ...c.input } }, 'live');
    const raw = await rpc('club_asset_apply_v1', { p_request: frozen.requestId, p_asset: frozen.assetId, p_expected: frozen.expected,
      p_op: frozen.op, p_input: frozen.input }, guard, dispatched);
    return parseOutcome(raw, frozen, true);
  }
  return { rpc, apply };
}

export type ReadPort = Omit<ClubAssetsPort, 'apply'>;
export function createReadGroup(subject: string | null) {
  return { subject, started: 0, accepted: 0, details: new Map<string, DetailReply>(),
    assets: new Map<string, Sequence<AssetPage>>(), records: new Map<string, Sequence<RecordPage>>(), people: new Map<string, Sequence<PeoplePage>>() };
}
interface Sequence<P extends AssetPage | RecordPage | PeoplePage> { page: AcceptedPage<P>; seen: Set<string> }
function remember<P extends AssetPage | RecordPage | PeoplePage>(map: Map<string, Sequence<P>>, key: string, page: AcceptedPage<P>, cursor: string | null) {
  const seen = cursor ? map.get(key)?.seen ?? new Set<string>() : new Set<string>();
  for (const row of page.items) seen.add(row.id);
  map.set(key, { page, seen });
  return page;
}
interface ReadIO {
  actor: string; mode: Mode; day: string; operator: boolean; guard: Guard;
  group(read: string): { guard: Guard; pages: ReturnType<typeof createReadGroup> };
  demo: ReadPort; live: ReturnType<typeof createClubAssetLive>;
}
/** Pair every stream and continuation with its accepted detail/prior pages in this traversal alone. */
export function createClubAssetReads(io: ReadIO): ReadPort {
  const { live, demo, actor: actorId, mode, day } = io;
  function begin(read: string, caller: Guard, subject: string | null) {
    const group = io.group(read);
    group.pages.started++;
    const guard = () => { io.guard(); caller(); group.guard(); if (subject !== group.pages.subject) unavailable(); }; guard();
    const accept = <T,>(value: T) => { guard(); group.pages.accepted++; return value; };
    return { guard, pages: group.pages, accept };
  }
  const paged = (q: { read: string; cursor: string | null; limit: number }) => ({ p_read: q.read, p_cursor: q.cursor, p_limit: q.limit });
  return {
    async detail(assetId, read, caller) {
      const { guard, pages, accept } = begin(read, caller, assetId);
      const raw = mode === 'demo' ? await demo.detail(assetId, read, guard) : await live.rpc('club_asset_detail_v1', { p_read: read, p_asset: assetId }, guard);
      guard(); const result = parseDetail(raw, assetId, read);
      if (result.day !== day || (result.asset?.viewer.operator && !io.operator)) return unavailable();
      const prior = pages.details.get(assetId);
      if (prior && JSON.stringify(prior) !== JSON.stringify(result)) throw new Error('VIEW_CHANGED');
      pages.details.set(assetId, result); return accept(result);
    },
    async page(filter, paging, caller) {
      const q = { ...paging }, { guard, pages, accept } = begin(q.read, caller, null);
      const raw = mode === 'demo' ? await demo.page(filter, q, guard) : await live.rpc('club_assets_page_v1', { ...paged(q), p_filter: filter }, guard);
      guard();
      const canAdd = !!(raw && typeof raw === 'object' && 'canAdd' in raw && raw.canAdd === true);
      if (canAdd && !io.operator) return unavailable();
      const prior = q.cursor ? pages.assets.get(filter) : undefined;
      const result = parsePage(raw, { ...q, kind: 'assets', mode, actorId, day, filter, canAdd, canReadRetired: canAdd }, undefined, prior?.page, prior?.seen);
      return accept(remember(pages.assets, filter, result, q.cursor));
    },
    async records(assetId, stream, paging, caller) {
      const q = { ...paging }, { guard, pages, accept } = begin(q.read, caller, assetId);
      const detail = pages.details.get(assetId);
      if (!detail?.asset?.streams.includes(stream)) return unavailable();
      const access = recordAccessOf(detail), key = JSON.stringify([assetId, stream]);
      const raw = mode === 'demo' ? await demo.records(assetId, stream, q, guard) : await live.rpc('club_asset_records_v1', { ...paged(q), p_asset: assetId, p_stream: stream }, guard);
      guard(); const prior = q.cursor ? pages.records.get(key) : undefined;
      const result = parsePage(raw, { ...q, kind: 'records', mode, actorId, day, assetId, assetRevision: access.assetRevision, stream }, access, prior?.page, prior?.seen);
      return accept(remember(pages.records, key, result, q.cursor));
    },
    async people(assetId, purpose, query, paging, caller) {
      const q = { ...paging }, { guard, pages, accept } = begin(q.read, caller, assetId);
      const detail = pages.details.get(assetId)?.asset;
      if (!detail?.actions.includes(purpose === 'custodian' ? 'appoint' : 'offer')) return unavailable();
      const key = JSON.stringify([assetId, purpose, query]);
      const raw = mode === 'demo' ? await demo.people(assetId, purpose, query, q, guard) :
        await live.rpc('club_asset_people_v1', { ...paged(q), p_asset: assetId, p_query: query, p_purpose: purpose }, guard);
      guard(); const prior = q.cursor ? pages.people.get(key) : undefined;
      const result = parsePage(raw, { ...q, kind: 'people', mode, actorId, day, assetId, assetRevision: detail.revision, purpose, query }, undefined, prior?.page, prior?.seen);
      return accept(remember(pages.people, key, result, q.cursor));
    },
  };
}
