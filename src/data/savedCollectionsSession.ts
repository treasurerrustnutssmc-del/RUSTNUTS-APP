import { bookmarkKey, isBookmarkKind, type BookmarkEntry } from '../domain/memberBookmarks';
import {
  classifySavedCollectionFailure, decodeSavedCollectionReply, encodeSavedCollectionCommand, isSavedCollectionUuid,
  type SavedCollection, type SavedCollectionCommand, type SavedCollectionIndex, type SavedCollectionRefusalCode,
  type SavedCollectionsApi
} from '../domain/savedCollections';
import { SavedCollectionError } from './savedCollectionsApi';

type Phase = 'loading' | 'ready' | 'error';
type JoinedRow = BookmarkEntry & { instanceId: string; collectionIds: string[] };
type Joined = { phase: 'ready'; rows: JoinedRow[]; collections: SavedCollection[]; error: null } |
{ phase: 'error' | 'loading'; rows: null; collections: null; error: string | null };
export type SavedConfirmation = Pick<SavedCollectionCommand, 'op' | 'requestId' | 'collectionId'>;
export type SavedCollectionsState = {
  index: SavedCollectionIndex | null; phase: Phase; error: string | null; readError: string | null; actionError: string | null; pending: SavedCollectionCommand | null;
  outcome: 'idle' | 'sending' | 'uncertain' | 'unconfirmed' | 'accepted-refresh-failed' | 'refused';
  confirmed: SavedConfirmation | null; joined: Joined;
};
const waiting = (): Joined => ({ phase: 'loading', rows: null, collections: null, error: null });
const empty = (): SavedCollectionsState => ({ phase: 'loading', index: null, error: null, readError: null, actionError: null, pending: null, outcome: 'idle', confirmed: null, joined: waiting() });
const readError = 'Couldn’t refresh collections. Try again.';
const reasons: Record<SavedCollectionRefusalCode, string> = {
  D08_BAD_COMMAND: 'Check the collection change.', D08_ACCOUNT: 'Only approved members can do that.',
  D08_NAME: 'Choose a collection name of 1 to 60 characters.', D08_NAME_TAKEN: 'You already have a collection with that name.',
  D08_NO_COLLECTION: 'This collection is unavailable.', D08_STALE: 'This collection changed. Check it and try again.',
  D08_NO_ITEM: 'This save is no longer available.', D08_KEY_REUSED: 'Couldn’t confirm this change.',
  D08_REV_LIMIT: 'This collection has reached its edit limit.',
};
type Binding = { api: SavedCollectionsApi; list(): Promise<BookmarkEntry[]>; current(): boolean };
function join(rows: BookmarkEntry[], index: SavedCollectionIndex, mode: 'demo' | 'live'): Joined | null {
  const ordinary = new Map<string, string>(), seen = new Set<string>();
  for (const row of rows) {
    const key = bookmarkKey(row);
    if (!isBookmarkKind(row.kind) || !row.targetId || (mode === 'live' && !isSavedCollectionUuid(row.targetId)) ||
      !isSavedCollectionUuid(row.instanceId) || ordinary.has(key) || seen.has(row.instanceId)) throw new SavedCollectionError('invalid-read');
    ordinary.set(key, row.instanceId);
    seen.add(row.instanceId);
  }
  if (ordinary.size !== index.refs.length || index.refs.some(ref => ordinary.get(bookmarkKey(ref)) !== ref.instanceId)) return null;
  const memberships = new Map<string, string[]>();
  for (const link of index.links) {
    const key = bookmarkKey(link);
    if (!ordinary.has(key)) throw new SavedCollectionError('invalid-read');
    const ids = memberships.get(key) ?? [];
    ids.push(link.collectionId);
    memberships.set(key, ids);
  }
  return {
    phase: 'ready', rows: rows.map(row => ({ ...row, instanceId: row.instanceId!, collectionIds: memberships.get(bookmarkKey(row)) ?? [] })),
    collections: index.collections, error: null
  };
}

export function createSavedCollectionsSession(options: { mode: 'demo' | 'live'; bind(): Binding; changed(state: SavedCollectionsState): void }) {
  let bind = options.bind;
  let state = empty(), session = 0, ordinary = 0, metadata = 0, pair = 0, action = 0, wantsJoined = false;
  const masked = empty();
  let joinedVisit: object | null = null;
  let instances: Map<string, string> | null = null, instanceRevision = 0;
  let createDestinationGone = false;
  function observeIndex({ refs, collections }: SavedCollectionIndex) {
    const notice = acknowledged ?? state.confirmed;
    // A deleted collection ID cannot be recreated. Latch a current observation for this one confirmation.
    if (notice?.op === 'create' && !collections.some(row => row.id === notice.collectionId)) createDestinationGone = true;
    if (instances && (instances.size !== refs.length || refs.some(ref => instances!.get(bookmarkKey(ref)) !== ref.instanceId))) instanceRevision++;
    instances = new Map(refs.map(ref => [bookmarkKey(ref), ref.instanceId]));
  }
  let paused = false;
  let acknowledged: SavedCollectionCommand | null = null;
  const publish = (patch: Partial<Omit<SavedCollectionsState, 'error'>>) => {
    state = { ...state, ...patch };
    state.error = state.actionError ?? state.readError;
    options.changed(state);
  };
  function reset() {
    session++;
    instances = null;
    instanceRevision++;
    ordinary++;
    metadata++;
    pair++;
    action++;
    wantsJoined = false;
    joinedVisit = null;
    acknowledged = null;
    createDestinationGone = false;
    paused = false;
    state = empty();
    options.changed(state);
  }
  function suspend() {
    if (paused) return;
    paused = true;
    ordinary++;
    metadata++;
    pair++;
    action++;
    publish({
      index: null, phase: 'loading', actionError: null, readError: null, joined: waiting(), confirmed: null,
      outcome: acknowledged ? 'accepted-refresh-failed' : state.pending ? 'uncertain' : 'idle'
    });
  }
  function settleAccepted() {
    if (!acknowledged || state.phase === 'loading' || (wantsJoined && state.joined.phase === 'loading')) return;
    if (state.phase === 'error' || (wantsJoined && state.joined.phase === 'error')) {
      publish({ outcome: 'accepted-refresh-failed', actionError: 'Change saved. Couldn’t refresh collections.' });
      return;
    }
    const { op, requestId, collectionId } = acknowledged;
    acknowledged = null;
    publish({ outcome: 'idle', pending: null, actionError: null, confirmed: { op, requestId, collectionId } });
  }
  // Focus may transfer to another picker before the previous screen's cleanup runs.
  function retainJoined() {
    const visit = {};
    joinedVisit = visit;
    wantsJoined = true;
    return () => {
      if (joinedVisit !== visit) return;
      joinedVisit = null;
      wantsJoined = false;
      pair++;
      publish({ joined: waiting() });
      settleAccepted();
    };
  }
  async function refreshJoined() {
    if (paused) return;
    wantsJoined = true;
    const ticket = ++pair, left = ordinary, right = metadata, at = session;
    const current = () => at === session && ticket === pair && left === ordinary && right === metadata;
    publish({ joined: waiting() });
    try {
      const bound = bind();
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!current() || !bound.current()) return;
        const [rows, index] = await Promise.all([bound.list(), bound.api.index()]);
        if (!current() || !bound.current()) return;
        const view = join(rows, index, options.mode);
        if (view) {
          observeIndex(index);
          publish({ joined: view });
          settleAccepted();
          return;
        }
        instanceRevision++;
      }
      throw new SavedCollectionError('invalid-read');
    } catch {
      if (current()) {
        publish({ joined: { phase: 'error', rows: null, collections: null, error: readError } });
        settleAccepted();
      }
    }
  }
  function ordinaryChanged() {
    ordinary++;
    pair++;
    publish({ joined: waiting() });
  }
  async function refresh() {
    if (paused) return;
    const ticket = ++metadata, at = session;
    pair++;
    publish({ index: null, phase: 'loading', joined: waiting(), readError: null });
    const joined = wantsJoined ? refreshJoined() : Promise.resolve();
    try {
      const bound = bind();
      const index = await bound.api.index();
      if (at === session && ticket === metadata && bound.current()) {
        observeIndex(index);
        publish({ index, phase: 'ready' });
      }
    } catch {
      if (at === session && ticket === metadata) publish({ index: null, phase: 'error', readError });
    }
    // The paired read settles on its own completion. A retired pair must not hold the metadata result.
    if (at === session && ticket === metadata) settleAccepted();
    await joined;
  }
  async function send(attempt: 'first' | 'check' | 'retry', command: SavedCollectionCommand) {
    const ticket = ++action, at = session;
    const current = () => at === session && ticket === action;
    createDestinationGone = false;
    publish({ outcome: 'sending', pending: command, actionError: null, confirmed: null });
    try {
      const bound = bind();
      const raw = await (attempt === 'check' ? bound.api.check(command) : bound.api.apply(command));
      if (!current()) return;
      if (!bound.current()) throw new SavedCollectionError('inconclusive');
      const reply = decodeSavedCollectionReply(raw, command, attempt === 'check' ? 'check' : 'apply');
      if (!reply) throw new SavedCollectionError('inconclusive');
      if (reply.outcome === 'unconfirmed') {
        publish({ outcome: 'unconfirmed', actionError: null });
        return;
      }
      acknowledged = command;
      await refresh();
    } catch (error) {
      if (!current()) return;
      const f = error instanceof SavedCollectionError ? { kind: error.kind, code: error.reason } : classifySavedCollectionFailure(attempt, error);
      if (attempt === 'first' && (f.kind === 'first-refusal' || f.kind === 'local-invalid') && f.code) {
        publish({ outcome: 'refused', pending: null, actionError: reasons[f.code] });
        await refresh();
      } else {
        const messages = { first: 'Couldn’t confirm this change.', check: 'Couldn’t check this change.', retry: 'Still couldn’t confirm this change.' };
        publish({ outcome: 'uncertain', actionError: messages[attempt] });
      }
    }
  }
  async function apply(input: SavedCollectionCommand) {
    if (paused || state.pending || acknowledged) return;
    let command: SavedCollectionCommand;
    try { command = encodeSavedCollectionCommand(input, options.mode).command; }
    catch (error) {
      const { code } = classifySavedCollectionFailure('first', error);
      publish({ outcome: 'refused', actionError: reasons[code ?? 'D08_BAD_COMMAND'], confirmed: null });
      return;
    }
    if (command.op === 'setItem') {
      const key = bookmarkKey(command.ref), row = state.joined.rows?.find(r => bookmarkKey(r) === key);
      const collection = state.joined.collections?.find(c => c.id === command.collectionId);
      if (!row || !collection || collection.revision !== command.expectedRevision ||
        (command.present && (!row.target || command.instanceId !== row.instanceId))) return;
      Object.freeze(command.ref);
    }
    await send('first', Object.freeze(command));
  }
  async function recover(attempt: 'retry' | 'check') {
    if (!paused && !acknowledged && state.pending && (state.outcome === 'uncertain' || state.outcome === 'unconfirmed')) await send(attempt, state.pending);
  }
  function consumeConfirmed(requestId: string, collectionId: string) {
    const notice = state.confirmed;
    if (paused || !notice || notice.requestId !== requestId || notice.collectionId !== collectionId || state.phase !== 'ready' ||
      (wantsJoined && state.joined.phase !== 'ready')) return null;
    const destination = notice.op === 'create' && !createDestinationGone && state.index?.collections.some(c => c.id === collectionId) ? 'collection' as const : 'index' as const;
    publish({ confirmed: null });
    return { ...notice, destination };
  }
  return {
    instanceRevision: () => instanceRevision,
    get: () => paused ? masked : state, suspend, resume: () => { paused = false; }, setBinding: (next: () => Binding) => { bind = next; }, reset, ordinaryChanged, wantsJoined: () => wantsJoined, retainJoined, refresh, refreshJoined, apply,
    check: () => recover('check'), retry: () => recover('retry'), consumeConfirmed
  };
}
