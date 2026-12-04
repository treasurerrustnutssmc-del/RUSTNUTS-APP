import { MAX_STOP_NAME, STOP_KINDS } from '../domain/ridePlan';
import { parseYearbookRequest, yearbookSelectionDigest } from '../domain/archiveYearbook';
import { archiveObjectKey, cleanArchive, type ArchiveRef, type ArchiveSelectionRef, type ArchiveDetail, type ArchiveOwnDetail, type ArchiveOwnerCommand, type ArchiveCursor, type ArchivePageScope, type ArchiveSave, type ArchivePlacement, type SourceWitness, type ReviewedStop, type ArchiveStop, type ArchiveEntryDetail } from '../domain/archiveMaterial';
import { isAlbumId, isAlbumInstant, type AlbumMode } from '../domain/albumExport';
import { isRealIsoDate } from '../domain/dates';
import { ALBUM_EXPORT_LIMITS, sameAlbumOriginal, type AlbumExportFiles, type AlbumOriginal } from './albumExportPorts';
import { archiveInputGuard, mimeClaim } from './albumExportFiles.shared';
import { observeArchivePhoto, ArchiveOriginalUnavailable, type ArchivePhotos, type ExactPhoto } from './chat/privatePhotoOriginal';
import { readVerifiedArchiveJpeg, UnsupportedArchivePhoto, ARCHIVE_JPEG_BYTES, archiveJpegClaim } from './chat/archivePhotos';
export type FrozenCommand = Readonly<ArchiveSave | ArchivePlacement>;
export type FigurePurpose = Exclude<ArchiveRef, {
  scope: 'own';
}> | {
  scope: 'own';
  galleryId: string;
  ownerVersion: string;
} | {
  scope: 'yearbook';
  year: number;
  refs: readonly ArchiveSelectionRef[];
  ref: ArchiveSelectionRef;
};
declare const figure: unique symbol;
export type FigureProof = Readonly<{
  [figure]: true;
  originalBytes: number;
}>;
/** A Photos review receives only the measured length, MIME claim and sequential bytes. */
export type OfferImageInput = { bytes: number; contentType: string | null; read(): Promise<Uint8Array | null> };
export type ArchiveQuery = {
  scope: Exclude<ArchivePageScope, 'targets'>;
  target: string | null;
  year: number | null;
  limit?: number;
};
type Projection<T extends ArchiveDetail> = T extends ArchiveOwnDetail ? Omit<T, 'witness'> : Omit<T, 'objectKey'>;
export type ArchiveProjection = Projection<ArchiveDetail>;
type ForRef<R extends ArchiveRef> = Extract<ArchiveProjection, {
  scope: R['scope'];
}>;
// A bound form may reuse its words only against the saved original. A private edit also retains its reviewed stop.
type OwnReviewMode = 'selected' | 'bound-form' | 'retained';
type Receipt = {
  status: 'matched' | 'unconfirmed';
  version: string | null;
};
export interface ArchiveSession {
  guard(): void;
  detail<R extends ArchiveRef>(ref: R, s: AbortSignal): Promise<ForRef<R> | null>;
  detail<R extends ArchiveRef>(ref: R, s: AbortSignal, pending: FrozenCommand): Promise<{
    detail: ForRef<R>;
    receipt: Receipt;
  } | null>;
  page(query: ArchiveQuery, after: ArchiveCursor | null, s: AbortSignal): Promise<{
    rows: {
      ref: ArchiveRef;
      detail: ArchiveProjection;
    }[];
    next: ArchiveCursor | null;
  }>;
  targets(query: string, after: ArchiveCursor | null, s: AbortSignal): Promise<{
    rows: {
      id: string;
      title: string;
      happenedOn: string;
    }[];
    next: ArchiveCursor | null;
  }>;
  stops(id: string, s: AbortSignal): Promise<ReviewedStop[]>;
  reviewOwn(id: string, expected: string | null, stop: ArchiveStop | null, s: AbortSignal, mode?: OwnReviewMode): Promise<SourceWitness | null>;
  save(id: string, expected: string | null, change: string, command: ArchiveOwnerCommand, s: AbortSignal): Promise<string>;
  place(id: string, ownerVersion: string, expected: string | null, change: string, historyId: string | null, s: AbortSignal): Promise<string>;
  check(year: number, refs: readonly ArchiveSelectionRef[], s: AbortSignal): Promise<Projection<ArchiveEntryDetail>[] | null>;
  checkYearbookEdition(year:number,edition:string,refs:readonly ArchiveSelectionRef[],s:AbortSignal): Promise<Projection<ArchiveEntryDetail>[] | null>;
  openFigure(purpose: FigurePurpose, s: AbortSignal): Promise<FigureProof | null>;
  readOfferOriginal(proof: FigureProof, s: AbortSignal, display: (input: OfferImageInput) => Promise<void>): Promise<() => Promise<void>>;
  readArchiveJpeg(proof: FigureProof, s: AbortSignal): Promise<{
    bytes: Uint8Array;
    width: number;
    height: number;
  }>;
}
export interface ArchiveCapability {
  revision: string;
  begin(guard: () => void): ArchiveSession;
}
export function createArchiveLifetime() {
  let generation = 0, projection: string | null = null;
  const listeners = new Set<() => void>();
  const changed = () => {
    generation++;
    for (const notify of listeners) notify();
  };
  return {
    publish(next: string | null) {
      if (projection !== next) {
        projection = next;
        changed();
      }
    },
    changed,
    snapshot: () => String(generation),
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    capture(expected: string) {
      const at = generation;
      const guard = () => {
        if (at !== generation || expected !== projection) throw new ArchiveRefused();
      };
      guard();
      return guard;
    }
  };
}
export interface ArchiveBackend {
  guard?(): void;
  call(name: string, args: Record<string, unknown>, s: AbortSignal): Promise<unknown>;
}
export class ArchiveRefused extends Error {
  constructor() {
    super('These archive details are no longer available.');
  }
}
// Only an explicit rejection from the transaction establishes that a dispatched mutation was refused.
export class ArchiveMutationRefused extends ArchiveRefused {}
export class ArchiveTransportError extends Error {
  constructor() {
    super('Archive could not be read. Try again.');
  }
}
export class ArchiveWriteNotSent extends Error {
  constructor(){super('The archive change was not sent.');}
}
export class ArchiveWriteUncertain extends Error {
  constructor() {
    super('The archive change could not be confirmed. Check its receipt.');
  }
}
function valid(v: unknown): asserts v {
  if (!v) throw new ArchiveTransportError();
}
function record(v: unknown): Record<string, unknown> {
  valid(v && typeof v === 'object' && !Array.isArray(v));
  return v as Record<string, unknown>;
}
const nullableText = (v: unknown): v is string | null => v === null || typeof v === 'string';
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(k => Object.hasOwn(right, k) && same(left[k], right[k]));
}
function exactKeys(r: Record<string, unknown>, keys: string) {
  valid(same(Object.keys(r).sort(), keys.split(' ').sort()));
}
function parseStop(value: unknown): ReviewedStop {
  const r = record(value);
  exactKeys(r, 'rideId planVersion index name kind');
  valid(
    typeof r.rideId === 'string' &&
      r.rideId &&
      isAlbumInstant(r.planVersion) &&
      typeof r.index === 'number' &&
      Number.isInteger(r.index) &&
      r.index >= 0 &&
      r.index < 15 &&
      typeof r.name === 'string' &&
      r.name.trim().length > 0 &&
      [...r.name.trim()].length <= MAX_STOP_NAME &&
      typeof r.kind === 'string' &&
      STOP_KINDS.some((kind) => kind === r.kind),
  );
  return {
    rideId: r.rideId,
    planVersion: r.planVersion,
    index: r.index,
    name: r.name,
    kind: r.kind,
  };
}
function checkKey(key: unknown, mode: AlbumMode): asserts key is string {
  valid(typeof key === 'string' && key.length <= 1024);
  let k: unknown;
  try {
    k = JSON.parse(key);
  } catch {
    throw new ArchiveTransportError();
  }
  valid(Array.isArray(k) && (mode === 'live' ? k[0] === 'live' : ['demo-bundled', 'demo-file'].includes(k[0])));
  const original: AlbumOriginal = k[0] === 'live' ? {
    kind: 'live',
    objectId: k[1],
    bytes: k[2],
    contentType: k[3],
    bucket: 'chat-media',
    path: '',
    version: k[4] === 'version' ? {
      kind: 'version',
      versionId: k[5],
      strongETag: k[6]
    } : {
      kind: 'strong-etag',
      strongETag: k[6]
    }
  } : {
    kind: k[0],
    objectId: k[1],
    bytes: k[2],
    contentType: k[3],
    revision: k[4]
  };
  valid(archiveObjectKey(original) === key);
}
function parseRef(raw: unknown, mode: AlbumMode): ArchiveRef {
  const r = record(raw);
  valid(isAlbumId(r.galleryId, mode));
  if (r.scope === 'own') {
    exactKeys(r, 'scope galleryId');
    return {
      scope: 'own',
      galleryId: r.galleryId
    };
  }
  valid(isAlbumId(r.ownerVersion, 'live'));
  if (r.scope === 'ride') {
    exactKeys(r, 'scope galleryId ownerVersion rideId');
    valid(isAlbumId(r.rideId, mode));
    return r as ArchiveRef;
  }
  exactKeys(r, 'scope galleryId ownerVersion placementVersion historyId');
  valid((r.scope === 'entry' || r.scope === 'offer') && (isAlbumId(r.placementVersion, 'live') || r.scope === 'offer' && r.placementVersion === null) && (isAlbumId(r.historyId, mode) || r.scope === 'offer' && r.historyId === null));
  return r as ArchiveRef;
}
function parseDetail(raw: unknown, ref: ArchiveRef, mode: AlbumMode, today: string): ArchiveDetail | null {
  if (raw === null) return null;
  const r = record(raw);
  for (const [key, value] of Object.entries(ref)) valid(r[key] === value);
  if (ref.scope === 'own') {
    exactKeys(r, 'scope galleryId ownerVersion state input witness controls');
    valid(r.state === 'absent' || r.state === 'cleared' || r.state === 'unbound-private' || r.state === 'bound');
    valid(r.state === 'absent' ? r.ownerVersion === null : isAlbumId(r.ownerVersion, 'live'));
    const material = r.state === 'bound' || r.state === 'unbound-private';
    if (material) {
      const c = record(r.controls);
      exactKeys(c, 'rideVisible historyOffer pdfAllowed');
      valid(Object.values(c).every(v => typeof v === 'boolean') && (!c.pdfAllowed || c.historyOffer));
      if (r.input !== null) {
        const i = cleanArchive(r.input, today, 'permitted-ride');
        valid(same(i, r.input) && Object.entries(c).every(([key, v]) => r.input && (r.input as Record<string, unknown>)[key] === v));
      }
      if (r.state === 'unbound-private') valid(r.witness === null && r.input !== null && Object.values(c).every(v => v === false));
      if (r.state === 'bound') valid(r.witness === null === (r.input === null));
    } else valid(r.input === null && r.controls === null && r.witness === null);
    if (r.witness !== null) {
      const w = record(r.witness);
      exactKeys(w, 'galleryId uploadedBy kind path postedAt rideId rideTitle caption objectKey stop');
      valid(w.galleryId === ref.galleryId && isAlbumId(w.uploadedBy, mode) && w.kind === 'photo' && typeof w.path === 'string' && isAlbumInstant(w.postedAt) && (w.rideId === null || isAlbumId(w.rideId, mode)) && nullableText(w.rideTitle) && nullableText(w.caption));
      checkKey(w.objectKey, mode);
      if (w.stop !== null) parseStop(w.stop);
    }
  } else {
    exactKeys(r, Object.keys(ref).join(' ') + ' caption objectKey date time photoCredit source accountKind account narrator' + (ref.scope === 'ride' ? ' rideTitle order stop' : ''));
    checkKey(r.objectKey, mode);
    valid(nullableText(r.caption));
    const ride = ref.scope === 'ride';
    const i = cleanArchive({
      date: r.date,
      time: r.time,
      photoCredit: r.photoCredit,
      source: r.source,
      accountKind: r.accountKind,
      account: r.account,
      narrator: r.narrator,
      rideVisible: ride,
      order: ride ? r.order : null,
      stop: null,
      historyOffer: false,
      pdfAllowed: false
    }, today, ride ? ref.rideId : null);
    valid(i.account === r.account && i.narrator === r.narrator && i.accountKind === r.accountKind);
    if (ride) {
      valid(nullableText(r.rideTitle));
      if (r.stop !== null) valid(parseStop(r.stop).rideId === ref.rideId);
    }
  }
  return copy(r) as ArchiveDetail;
}
function project(detail: ArchiveDetail): ArchiveProjection {
  if (detail.scope === 'own') {
    const {
      witness: _,
      ...view
    } = detail;
    return view;
  }
  const {
    objectKey: _,
    ...view
  } = detail;
  return view;
}
function witnessFor(p: ExactPhoto, o: AlbumOriginal, stop: ReviewedStop | null): SourceWitness {
  return {
    galleryId: p.ref.targetId,
    uploadedBy: p.authorId,
    kind: 'photo',
    path: p.path,
    postedAt: p.postedAt,
    rideId: p.rideId,
    rideTitle: p.rideTitle,
    caption: p.caption,
    objectKey: archiveObjectKey(o),
    stop
  };
}
type Observed = {
  detail: ArchiveDetail;
  item: ExactPhoto;
  original: AlbumOriginal;
};
// Ordinary archive pages admit at most two candidate metadata checks at once in each pass.
async function checkPageRows<T, R>(rows: readonly T[], check: (row: T) => Promise<R>): Promise<R[]> {
  const checked: R[] = [];
  for (let start = 0; start < rows.length; start += 2) {
    checked.push(...await Promise.all(rows.slice(start, start + 2).map(check)));
  }
  return checked;
}

export function beginArchiveSession(options: {
  owner: string;
  mode: AlbumMode;
  today: string;
  guard: () => void;
  changed: () => void;
  photos: ArchivePhotos;
  backend: ArchiveBackend;
  open: AlbumExportFiles['openBytes'];
}): ArchiveSession {
  const {
    photos,
    backend,
    mode,
    today,
    owner
  } = options;
  const guard = () => {
    options.guard();
    photos.guard();
    backend.guard?.();
  };
  const current = (s: AbortSignal) => {
    guard();
    s.throwIfAborted();
  };
  const rpc = async (name: string, args: Record<string, unknown>, s: AbortSignal) => {
    current(s);
    const result = await backend.call(name, copy(args), s);
    current(s);
    return result;
  };
  const rawDetail = async (ref: ArchiveRef, s: AbortSignal) => {
    parseRef(ref, mode);
    return parseDetail(await rpc('archive_detail', {
      p_ref: ref,
      p_pending: null
    }, s), ref, mode, today);
  };
  const observed = async (detail: ArchiveDetail, s: AbortSignal, batch?: object): Promise<Observed | null> => {
    if (detail.scope === 'own' && !detail.witness) return null;
    const accepts = (item: ExactPhoto) => detail.scope === 'own'
      ? item.authorId === owner
      : item.caption === detail.caption && (detail.scope !== 'ride' ||
        detail.rideId === item.rideId && detail.rideTitle === item.rideTitle);
    let observation;
    try {
      observation = await observeArchivePhoto(photos, detail.galleryId, s, accepts, batch);
    } catch (error) {
      current(s);
      if (error instanceof ArchiveOriginalUnavailable) return null;
      throw error;
    }
    current(s);
    if (!observation) return null;
    const { item, original } = observation;
    const key = archiveObjectKey(original);
    if (detail.scope === 'own' ? !same(detail.witness, witnessFor(item, original, detail.witness!.stop)) : key !== detail.objectKey) return null;
    return {
      detail,
      item,
      original
    };
  };
  const visible = async (detail: ArchiveDetail | null, s: AbortSignal) => {
    if (!detail) return null;
    if (detail.scope === 'own') {
      const item = await photos.exact(detail.galleryId, s);
      current(s);
      if (!item || item.authorId !== owner) return null;
      if (detail.state !== 'bound') return project(detail);
      if (!detail.witness || !(await observed(detail, s))) return project({
        ...detail,
        input: null,
        witness: null
      });
      return project(detail);
    }
    return (await observed(detail, s)) ? project(detail) : null;
  };
  const readSelection = async (year: number, refs: readonly ArchiveSelectionRef[], s: AbortSignal, edition?:string) => {
    valid(Array.isArray(refs) && refs.length <= 8 && new Set(refs.map(r => r.galleryId)).size === refs.length);
    const raw = await rpc('archive_check', {
      p_year: year,
      p_pairs: refs
    }, s);
    if (raw === null) return null;
    valid(Array.isArray(raw) && raw.length === refs.length);
    const details = refs.map((pair, i) => {
      const ref = parseRef({ ...pair, scope: 'entry' }, mode);
      const detail = parseDetail(raw[i], ref, mode, today);
      valid(detail?.scope === 'entry');
      return detail;
    });
    const batch = {};
    const checked = await Promise.all(details.map(detail => observed(detail, s, batch)));
    const result = checked.filter((item): item is Observed => item !== null);
    if (result.length !== refs.length) return null;
    if (edition !== undefined) {
      const selection = yearbookSelectionDigest(year, details);
      const request = parseYearbookRequest({ v: 1, year, edition, selection, pairs: refs }, mode, today);
      valid(request);
      const decision = await rpc('archive_yearbook_check', { p_request: request }, s);
      if (decision === null) return null;
      valid(same(decision, { v: 1, year, edition, selection }));
      return result;
    }
    const confirmed = await rpc('archive_check', {
      p_year: year,
      p_pairs: refs
    }, s);
    if (!same(raw, confirmed)) return null;
    return result;
  };
  // Concurrent admissions for different figures in one ordered selection can share
  // the same batch. Each proof still owns one physical observation of its own target.
  type Preparing = { targets: Set<string>; rows: Promise<Observed[] | null> };
  const selections = new WeakMap<AbortSignal, Map<string, Preparing>>();
  function prepareSelection(year: number, refs: readonly ArchiveSelectionRef[], target: string, s: AbortSignal) {
    current(s);
    const key = JSON.stringify([year, refs]);
    let pending = selections.get(s);
    if (!pending) {
      pending = new Map();
      selections.set(s, pending);
    }
    const prior = pending.get(key);
    if (prior) {
      if (prior.targets.has(target)) return readSelection(year, refs, s);
      prior.targets.add(target);
      return prior.rows;
    }
    const rows = readSelection(year, refs, s).finally(() => pending.delete(key));
    pending.set(key, { targets: new Set([target]), rows });
    return rows;
  }
  const resolve = async (p: FigurePurpose, s: AbortSignal, preparing = false) => {
    if (p.scope === 'yearbook') {
      const rows = preparing
        ? await prepareSelection(p.year, p.refs, p.ref.galleryId, s)
        : await readSelection(p.year, p.refs, s);
      const at = p.refs.findIndex(r => same(r, p.ref));
      return rows?.[at] ?? null;
    }
    const ref = p.scope === 'own' ? {
      scope: 'own' as const,
      galleryId: p.galleryId
    } : p;
    const detail = await rawDetail(ref, s);
    if (!detail || p.scope === 'own' && (detail.scope !== 'own' || detail.ownerVersion !== p.ownerVersion || detail.state !== 'bound')) return null;
    const obs = await observed(detail, s);
    return obs && same(await rawDetail(ref, s), detail) ? obs : null;
  };
  const offers = new Map<string, Extract<ArchiveRef, {
    scope: 'offer';
  }>>();
  const proofs = new WeakMap<FigureProof, {
    purpose: FigurePurpose;
    obs: Observed;
  }>();
  // A mounted editor may reconcile a new fact version only while the original it opened still matches.
  const formOrigins = new Map<string, SourceWitness>();
  function takeFigure(proof: FigureProof, s: AbortSignal) {
    current(s);
    const held = proofs.get(proof);
    if (!held) throw new ArchiveRefused();
    proofs.delete(proof);
    const recheck = async () => {
      const checked = await resolve(held.purpose, s);
      current(s);
      if (
        !checked ||
        !same(checked.detail, held.obs.detail) ||
        !same(checked.item, held.obs.item) ||
        !sameAlbumOriginal(checked.original, held.obs.original)
      )
        throw new ArchiveRefused();
    };
    return { ...held, recheck };
  }
  const reviews = new WeakMap<
    SourceWitness,
    { id: string; expected: string | null; mode: OwnReviewMode; measured: SourceWitness }
  >();
  function wireOwnerCommand(command: ArchiveOwnerCommand): ArchiveOwnerCommand {
    if (command.op !== 'write' || !command.witness) return command;
    const held = reviews.get(command.witness);
    if (held?.mode !== 'retained') return command;
    if (command.affirmed.length || command.input.rideVisible || command.input.historyOffer || command.input.pdfAllowed)
      throw new ArchiveRefused();
    return { ...command, witness: held.measured };
  }
  async function stops(id: string, s: AbortSignal) {
    const raw = await rpc('archive_stops', {
      p_gallery: id
    }, s);
    valid(Array.isArray(raw) && raw.length <= 15);
    return raw.map(parseStop);
  }
  async function reviewOwn(
    id: string,
    expected: string | null,
    stop: ArchiveStop | null,
    s: AbortSignal,
    mode: OwnReviewMode = 'selected',
  ) {
    const detail = await rawDetail(
      {
        scope: 'own',
        galleryId: id,
      },
      s,
    );
    if (detail?.scope !== 'own' || detail.ownerVersion !== expected) return null;
    if (mode !== 'selected' && (detail.state !== 'bound' || !detail.input || !detail.witness)) return null;
    if (mode === 'retained' && stop !== null) return null;
    const wanted = mode === 'retained' ? detail.witness!.stop : stop;
    const item = await photos.exact(id, s);
    current(s);
    if (!item || item.authorId !== owner) return null;
    const selected = wanted
      ? (await stops(id, s)).find(
          (t) => t.rideId === item.rideId && t.planVersion === wanted.planVersion && t.index === wanted.index,
        )
      : null;
    if (wanted && !selected) return null;
    const original = await photos.inspect(item, s);
    current(s);
    if (
      !same(
        detail,
        await rawDetail(
          {
            scope: 'own',
            galleryId: id,
          },
          s,
        ),
      )
    )
      return null;
    const witness = Object.freeze(witnessFor(item, original, selected ? Object.freeze(selected) : null));
    if (mode !== 'selected') {
      const saved = detail.witness!;
      if (!same(saved, { ...witness, stop: mode === 'retained' ? witness.stop : saved.stop })) return null;
      const opened = formOrigins.get(id);
      if (mode === 'bound-form' && opened && !same(opened, { ...witness, stop: opened.stop })) return null;
    }
    // The withdrawn stop stays inside this capture even while a frozen write awaits its receipt.
    const issued = mode === 'retained' ? Object.freeze({ ...witness, stop: null }) : witness;
    reviews.set(issued, { id, expected, mode, measured: witness });
    return issued;
  }
  async function write(name: string, args: Record<string, unknown>, s: AbortSignal) {
    current(s);
    let result: unknown;
    try {
      result = await rpc(name, args, s);
      if (!isAlbumId(result, 'live')) throw new ArchiveWriteUncertain();
    } catch (error) {
      if (error instanceof ArchiveMutationRefused || error instanceof ArchiveWriteNotSent) throw error;
      throw new ArchiveWriteUncertain();
    }
    options.changed();
    return result;
  }
  async function detail<R extends ArchiveRef>(ref: R, s: AbortSignal): Promise<ForRef<R> | null>;
  async function detail<R extends ArchiveRef>(ref: R, s: AbortSignal, pending: FrozenCommand): Promise<{
    detail: ForRef<R>;
    receipt: Receipt;
  } | null>;
  async function detail(ref: ArchiveRef, s: AbortSignal, pending?: FrozenCommand) {
    ref = copy(ref);
    parseRef(ref, mode);
    if (!pending) {
      const initial = await rawDetail(ref, s),
        view = await visible(initial, s);
      if (!view || !same(initial, await rawDetail(ref, s))) return null;
      if (initial?.scope === 'own' && initial.witness && view.scope === 'own' && view.input && !formOrigins.has(ref.galleryId)) {
        formOrigins.set(ref.galleryId, initial.witness);
      }
      if (ref.scope === 'offer') offers.set(ref.galleryId, ref);
      return view;
    }
    const wire = 'command' in pending ? { ...pending, command: wireOwnerCommand(pending.command) } : pending;
    const raw = await rpc('archive_detail', {
      p_ref: ref,
      p_pending: wire
    }, s);
    if (raw === null) return null;
    const body = record(raw);
    exactKeys(body, 'detail receipt');
    const receipt = record(body.receipt);
    exactKeys(receipt, 'status version');
    valid(receipt.status === 'matched' ? isAlbumId(receipt.version, 'live') : receipt.status === 'unconfirmed' && receipt.version === null);
    const view = await visible(parseDetail(body.detail, ref, mode, today), s);
    return view && same(raw, await rpc('archive_detail', {
      p_ref: ref,
      p_pending: wire
    }, s)) ? {
      detail: view,
      receipt: receipt as Receipt
    } : null;
  }
  guard();
  return {
    guard,
    detail,
    stops,
    reviewOwn,
    async checkYearbookEdition(year, edition, refs, s) {
      valid(typeof edition === 'string' && /^[a-f0-9]{64}$/.test(edition));
      const rows = await readSelection(year, copy(refs), s, edition);
      current(s);
      return rows?.map((r) => project(r.detail) as Projection<ArchiveEntryDetail>) ?? null;
    },
    async check(year, refs, s) {
      const rows = await readSelection(year, copy(refs), s);
      current(s);
      return rows?.map((r) => project(r.detail) as Projection<ArchiveEntryDetail>) ?? null;
    },
    async page(query, after, s) {
      const {
        scope,
        target,
        year,
        limit = 25
      } = query;
      const args = { p_scope: scope, p_target: target, p_year: year, p_after: copy(after), p_limit: limit };
      const readPage = async () => parsePage(await rpc('archive_page', args, s), { scope, target, year, query: null }, after, limit, mode);
      const initial = await readPage();
      const staged = await checkPageRows(initial.rows, async row => {
        const ref = parseRef(row.ref, mode);
        valid(scope === 'offers' ? ref.scope === 'offer' : scope === 'ride' ? ref.scope === 'ride' && ref.rideId === target :
          ref.scope === 'entry' && (scope === 'yearbook' || ref.historyId === target));
        const first = await rawDetail(ref, s);
        return first && await visible(first, s) ? { ref, key: row.key, first } : null;
      });
      // Another actor may have changed an earlier row while a later row was being observed.
      const checked = await checkPageRows(staged, async candidate => {
        if (!candidate) return null;
        const { ref, key, first } = candidate;
        const fresh = await rawDetail(ref, s);
        if (!same(first, fresh)) return null;
        const view = await visible(fresh, s);
        return view && { ref, key, detail: view };
      });
      const confirmed = await readPage();
      const rows = [];
      for (const candidate of checked) {
        if (!candidate || !confirmed.rows.some(row => same(row.ref, candidate.ref) && same(row.key, candidate.key))) continue;
        if (candidate.ref.scope === 'offer') offers.set(candidate.ref.galleryId, candidate.ref);
        rows.push({ ref: candidate.ref, detail: candidate.detail });
      }
      current(s);
      return { rows, next: initial.next };
    },
    async targets(query, after, s) {
      const raw = await rpc('archive_targets', {
        p_query: query,
        p_after: after,
        p_limit: 25
      }, s);
      const parsed = parsePage(raw, {
        scope: 'targets',
        target: null,
        year: null,
        query: query.trim().toLowerCase()
      }, after, 25, mode);
      return {
        next: parsed.next,
        rows: parsed.rows.map(r => {
          valid(isAlbumId(r.id, mode) && typeof r.title === 'string' && r.title.trim() && typeof r.happenedOn === 'string' && isRealIsoDate(r.happenedOn));
          return {
            id: r.id,
            title: r.title,
            happenedOn: r.happenedOn
          };
        })
      };
    },
    async save(id, expected, change, command, s) {
      current(s);
      const request = copy(wireOwnerCommand(command));
      if (command.op === 'write' && command.witness) {
        const issued = reviews.get(command.witness);
        const fresh = issued && issued.id === id && issued.expected === expected
          ? await reviewOwn(id, expected, command.witness.stop, s, issued.mode) : null;
        if (!fresh || !same(issued?.measured, reviews.get(fresh)?.measured)) {
          const checked = await detail({
            scope: 'own',
            galleryId: id
          }, s, {
            galleryId: id,
            expected,
            change,
            command: request
          });
          if (checked?.receipt.status === 'matched' && checked.receipt.version) return checked.receipt.version;
          throw new ArchiveRefused();
        }
      }
      return write('archive_save', {
        p_gallery: id,
        p_expected: expected,
        p_change: change,
        p_command: request
      }, s);
    },
    async place(id, ownerVersion, expected, change, historyId, s) {
      if (historyId !== null) {
        const ref = expected === null ? {
          scope: 'offer' as const,
          galleryId: id,
          ownerVersion,
          placementVersion: null,
          historyId: null
        } : offers.get(id);
        if (!ref || ref.ownerVersion !== ownerVersion || ref.placementVersion !== expected || !(await detail(ref, s))) {
          const retry = await detail({
            scope: 'offer',
            galleryId: id,
            ownerVersion,
            placementVersion: offers.get(id)?.placementVersion ?? null,
            historyId
          }, s, {
            galleryId: id,
            ownerVersion,
            expected,
            change,
            historyId
          });
          if (retry?.receipt.status === 'matched' && retry.receipt.version) return retry.receipt.version;
          throw new ArchiveRefused();
        }
      }
      return write('archive_place', {
        p_gallery: id,
        p_owner_version: ownerVersion,
        p_expected: expected,
        p_change: change,
        p_history: historyId
      }, s);
    },
    async openFigure(purpose, s) {
      const frozen = copy(purpose);
      const obs = await resolve(frozen,s,true);
      current(s);
      if (!obs) return null;
      valid(Number.isSafeInteger(obs.original.bytes) && obs.original.bytes > 0);
      const proof = Object.freeze({
        originalBytes: obs.original.bytes
      }) as FigureProof;
      proofs.set(proof, {
        purpose: frozen,
        obs
      });
      return proof;
    },
    async readOfferOriginal(proof, s, display) {
      const { purpose, obs, recheck } = takeFigure(proof, s);
      if (purpose.scope !== 'offer' || obs.original.bytes > ALBUM_EXPORT_LIMITS.fileBytes) throw new ArchiveRefused();
      const inspected = mimeClaim(obs.original.contentType);
      if (inspected && !inspected.startsWith('image/')) throw new ArchiveRefused();
      await recheck();
      const ticket = await photos.acquire(obs.item, obs.original, s, recheck);
      await recheck();
      const reader = await options.open(ticket, archiveInputGuard(ticket, guard, s, recheck), s);
      const abort = () => reader.abort();
      s.addEventListener('abort', abort, { once: true });
      let size = 0,
        eof = false,
        finished = false;
      try {
        current(s);
        if (!sameAlbumOriginal(reader.original, obs.original) || reader.expectedBytes !== obs.original.bytes)
          throw new ArchiveRefused();
        const contentType = mimeClaim(reader.contentType) ?? inspected;
        if (contentType && !contentType.startsWith('image/')) throw new ArchiveRefused();
        await display({
          bytes: reader.expectedBytes,
          contentType,
          async read() {
            current(s);
            if (eof || finished) throw new ArchiveRefused();
            const piece = await reader.read();
            current(s);
            if (piece === null) {
              eof = true;
              if (size !== reader.expectedBytes) throw new ArchiveRefused();
            } else {
              if (
                !(piece instanceof Uint8Array) ||
                !piece.length ||
                piece.length > ALBUM_EXPORT_LIMITS.pieceBytes ||
                piece.length > reader.expectedBytes - size
              )
                throw new ArchiveRefused();
              size += piece.length;
            }
            return piece;
          },
        });
        if (!eof) throw new ArchiveRefused();
      } finally {
        finished = true;
        s.removeEventListener('abort', abort);
        if (!eof) reader.abort();
        await reader.close();
      }
      await recheck();
      return recheck;
    },
    async readArchiveJpeg(proof, s) {
      const { obs, recheck } = takeFigure(proof, s);
      if (obs.original.bytes > ARCHIVE_JPEG_BYTES || !archiveJpegClaim(obs.original.contentType)) {
        await recheck();
        throw new UnsupportedArchivePhoto();
      }
      // acquire re-reads the target and measured object; its signer checks the whole purpose.
      const ticket = await photos.acquire(obs.item, obs.original, s, recheck);
      current(s);
      const image = await readVerifiedArchiveJpeg(ticket, options.open, guard, recheck, s);
      current(s);
      return image;
    }
  };
}
function parsePage(raw: unknown, scope: Omit<ArchiveCursor, 'key'>, after: ArchiveCursor | null, limit: number, mode: AlbumMode) {
  const page = record(raw);
  exactKeys(page, 'rows next');
  valid(Number.isInteger(limit) && limit >= 1 && limit <= 25 && Array.isArray(page.rows) && page.rows.length <= limit);
  const checkKey = (value: unknown) => {
    valid(Array.isArray(value));
    const k = value as (string | number)[];
    if (scope.scope === 'ride') {
      valid(k.length === 4 && typeof k[0] === 'number' && Number.isInteger(k[0]) && k[0] >= 1 && k[0] <= 1000 &&
        typeof k[1] === 'string' && (k[1] === '9999-12-32' || isRealIsoDate(k[1])) &&
        typeof k[2] === 'string' && (k[2] === '99:99' || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(k[2])) && isAlbumId(k[3],mode));
    } else if (scope.scope === 'yearbook') {
      valid(k.length === 3 && typeof k[0] === 'string' && isRealIsoDate(k[0]) && Number(k[0].slice(0,4))===scope.year && isAlbumId(k[1],mode) && isAlbumId(k[2],mode));
    } else if (scope.scope === 'targets') {
      valid(k.length === 2 && typeof k[0] === 'string' && isRealIsoDate(k[0]) && isAlbumId(k[1],mode));
    } else {
      valid(k.length === 1 && isAlbumId(k[0],mode));
    }
    return k;
  };
  let previous: (string | number)[] | null = null;
  if (after) {
    const {
      key,
      ...context
    } = after;
    valid(same(context, scope));
    previous = checkKey(key);
  }
  const rows = page.rows.map(value => {
    const r = record(value);
    exactKeys(r, scope.scope === 'targets' ? 'id title happenedOn key' : 'ref key');
    const k = checkKey(r.key);
    if (previous) {
      const first = k.findIndex((v, i) => v !== previous![i]);
      valid(first >= 0 && k[first] > previous[first]);
    }
    valid(k.at(-1) === (scope.scope === 'targets' ? r.id : record(r.ref).galleryId));
    if (scope.scope === 'targets') valid(k[0] === r.happenedOn);
    if (scope.scope === 'yearbook') valid(k[1] === record(r.ref).historyId);
    previous = k;
    return r;
  });
  const next = page.next === null ? null : record(page.next);
  if (next) valid(rows.length === limit && same(next, {
    ...scope,
    key: previous
  }));
  return {
    rows,
    next: next as ArchiveCursor | null
  };
}
