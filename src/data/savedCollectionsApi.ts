import { bookmarkKey, isBookmarkKind, type BookmarkRef } from '../domain/memberBookmarks';
import {
  classifySavedCollectionFailure, cleanCollectionName, compareSavedCollections, decodeSavedCollectionReply,
  encodeSavedCollectionCommand, isSavedCollectionUuid, SAVED_COLLECTION_REVISION_MAX, type SavedCollectionCommand,
  type SavedCollectionIndex, type SavedCollectionRefusalCode, type SavedCollectionsApi
} from '../domain/savedCollections';
import type { GuardedAuthStorage } from './guardedAuthStorage';
import { frozenPostgrestTransport } from './frozenPostgrestTransport';
import { liveSessionIdFromAccessToken } from './liveSessionIdentity';

export class SavedCollectionError extends Error {
  constructor(readonly kind: 'invalid-read' | 'first-refusal' | 'local-invalid' | 'inconclusive' | 'retired',
    readonly reason?: SavedCollectionRefusalCode) {
    super(reason ?? ({
      'invalid-read': 'Couldn’t read collections. Try again.', 'first-refusal': 'This change was refused.',
      'local-invalid': 'Check the collection change.', inconclusive: 'Couldn’t confirm this change.', retired: 'Your account changed.'
    })[kind]);
  }
}
export type SavedRpc = (name: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
function valid(condition: unknown): asserts condition {
  if (!condition) throw new SavedCollectionError('invalid-read');
}
function fields(raw: unknown, keys: string[]): asserts raw is Record<string, unknown> {
  valid(raw && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length === keys.length &&
    keys.every(k => Object.hasOwn(raw, k)));
}
function unique(set: Set<string>, key: string) {
  valid(!set.has(key));
  set.add(key);
}
function parseRef(row: Record<string, unknown>): BookmarkRef {
  valid(isBookmarkKind(row.kind) && isSavedCollectionUuid(row.targetId));
  return { kind: row.kind, targetId: row.targetId };
}
function decodeIndex(raw: unknown): SavedCollectionIndex {
  fields(raw, ['collections', 'refs', 'links']);
  valid(Array.isArray(raw.collections) && Array.isArray(raw.refs) && Array.isArray(raw.links));
  const ids = new Set<string>(), names = new Set<string>(), keys = new Set<string>(), instances = new Set<string>(), edges = new Set<string>();
  const collections = raw.collections.map((row: unknown) => {
    fields(row, ['id', 'name', 'revision']);
    valid(isSavedCollectionUuid(row.id) && typeof row.name === 'string' && typeof row.revision === 'number' &&
      Number.isInteger(row.revision) && row.revision > 0 && row.revision <= SAVED_COLLECTION_REVISION_MAX);
    try { valid(cleanCollectionName(row.name) === row.name); } catch { throw new SavedCollectionError('invalid-read'); }
    unique(ids, row.id);
    unique(names, row.name);
    return { id: row.id, name: row.name, revision: row.revision };
  }).sort(compareSavedCollections);
  const refs = raw.refs.map((row: unknown) => {
    fields(row, ['kind', 'targetId', 'instanceId']);
    const ref = parseRef(row);
    valid(isSavedCollectionUuid(row.instanceId));
    unique(keys, bookmarkKey(ref));
    unique(instances, row.instanceId);
    return { ...ref, instanceId: row.instanceId };
  });
  const links = raw.links.map((row: unknown) => {
    fields(row, ['kind', 'targetId', 'collectionId']);
    const ref = parseRef(row);
    valid(isSavedCollectionUuid(row.collectionId) && ids.has(row.collectionId) && keys.has(bookmarkKey(ref)));
    unique(edges, row.collectionId + ':' + bookmarkKey(ref));
    return { ...ref, collectionId: row.collectionId };
  });
  return { collections, refs, links };
}

export function createSavedCollectionsApi(rpc: SavedRpc, guard: () => void = () => { }): SavedCollectionsApi {
  async function run(raw: SavedCollectionCommand, check: boolean) {
    guard();
    let command: SavedCollectionCommand;
    try { command = encodeSavedCollectionCommand(raw, 'live').command; }
    catch (error) { throw new SavedCollectionError('local-invalid', classifySavedCollectionFailure('first', error).code); }
    try {
      const { data, error } = await rpc(check ? 'check_saved_collection' : 'apply_saved_collection', { p_command: command });
      guard();
      if (error) {
        const result = classifySavedCollectionFailure(check ? 'check' : 'first', error);
        throw new SavedCollectionError(result.kind === 'first-refusal' ? 'first-refusal' : 'inconclusive', result.code);
      }
      const reply = decodeSavedCollectionReply(data, command, check ? 'check' : 'apply');
      if (!reply) throw new SavedCollectionError('inconclusive');
      return reply;
    } catch (error) {
      guard();
      if (error instanceof SavedCollectionError && error.kind !== 'invalid-read') throw error;
      throw new SavedCollectionError('inconclusive');
    }
  }
  return {
    async index() {
      guard();
      try {
        const { data, error } = await rpc('member_saved_collections');
        guard();
        valid(!error);
        return decodeIndex(data);
      }
      catch (error) {
        guard();
        if (error instanceof SavedCollectionError) throw error;
        throw new SavedCollectionError('invalid-read');
      }
    }, apply: c => run(c, false), check: c => run(c, true)
  };
}

/** Capture before getSession and recheck the binding at the actual fetch. */
export function bindSavedClient(options: {
  ownerId: string | null; guard(): void; storage: Pick<GuardedAuthStorage, 'capture' | 'assertBearer' | 'sessionIdentity'>;
  getSession(): Promise<{ data: { session: { user: { id: string }; access_token: string } | null }; error: unknown }>;
  url: string; key: string; onRetire?(): void;
}) {
  const { ownerId, storage } = options, revision = storage.sessionIdentity.revision(), disk = storage.capture();
  const same = ownerId ? storage.sessionIdentity.capture(ownerId) : () => revision === storage.sessionIdentity.revision();
  let retired = false;
  function retire(): never {
    retired = true;
    options.onRetire?.();
    throw new SavedCollectionError('retired');
  }
  function guard() {
    options.guard();
    if (retired) throw new SavedCollectionError('retired');
    if (!same()) throw new SavedCollectionError('retired');
    try { disk(); } catch { throw new SavedCollectionError('retired'); }
  }
  async function open() {
    guard();
    const { data, error } = await options.getSession();
    guard();
    if (error) throw new SavedCollectionError('invalid-read');
    if (!data.session) retire();
    const { access_token: token, user } = data.session;
    const subject = user.id;
    if (ownerId && subject && subject !== ownerId) retire();
    const sessionId = liveSessionIdFromAccessToken(token);
    if (!subject || !sessionId) throw new SavedCollectionError('invalid-read');
    if (!storage.sessionIdentity.matches(subject, sessionId)) retire();
    const dispatch = (headers: Headers) => {
      guard();
      try { storage.assertBearer(headers); } catch { retire(); }
      guard();
    };
    dispatch(new Headers({ Authorization: 'Bearer ' + token }));
    return frozenPostgrestTransport(options.url, options.key, token, {guard: dispatch, retry: false});
  }
  let pinned: ReturnType<typeof open> | undefined;
  return {
    guard, retire, client: () => {
      guard();
      return pinned ??= open();
    }
  };
}
