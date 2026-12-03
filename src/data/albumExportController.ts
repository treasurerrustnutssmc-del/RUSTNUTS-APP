import { ALBUM_MAX_FILES, AlbumContentChanged, advanceAlbumPage, albumExportItem, captureAlbumPlan, createAlbumCapture,
  sameAlbumEvidence, toggleAlbumSelection, type AlbumCapture, type AlbumExportContext, type AlbumExportItem,
  type AlbumMediaEvidence, type AlbumPlan, type AlbumScope } from '../domain/albumExport';
import { bookmarkKey, type BookmarkMediaRef } from '../domain/memberBookmarks';
import { melbourneDate } from '../domain/rides';
import { AlbumAdmissionExpired, AlbumDownloadBlocked, AlbumHandoffUnavailable, AlbumTransferFailure } from './albumExportFailures';
import { ALBUM_EXPORT_LIMITS as limits, AlbumSizeLimit, sameAlbumOriginal, type AlbumArtifact, type AlbumByteReader,
  type AlbumExportFiles, type AlbumExportSource, type AlbumGuard, type AlbumHandoffResult, type AlbumOriginal,
  type AlbumSink, type AlbumWriteProgress } from './albumExportPorts';
import { writeAlbumZip } from './albumExportZip';

export interface AlbumExportClock {
  /** Monotonic milliseconds, independent of changes to the device's date. */
  now(): number;
  isoNow(): string;
  schedule(delayMs: number, callback: () => void): () => void;
}
const systemClock: AlbumExportClock = {
  now: () => performance.now(),
  isoNow: () => new Date().toISOString(),
  schedule(delay, callback) { const timer = setTimeout(callback, delay); return () => clearTimeout(timer); },
};

export type AlbumPreviewRow = AlbumExportItem['presentation'] & Readonly<{ key: string }>;
type Summary = Readonly<{ count: number; scope: AlbumScope; rideTitle: string; rideDate: string }>;
export type AlbumExportSnapshot =
  | Readonly<{ phase: 'idle' | 'checking' | 'cancelled' | 'unavailable' | 'idle-expired' }>
  | Readonly<{ phase: 'preview'; rideTitle: string; rideDate: string; page: readonly AlbumPreviewRow[];
      selected: readonly AlbumPreviewRow[]; choosing: boolean; terminal: boolean; fullCount: number | null }>
  | Readonly<{ phase: 'preparing' } & Summary & AlbumWriteProgress>
  | Readonly<{ phase: 'checking-access' | 'ready' | 'expired' | 'handing-off'; zipBytes: number } & Summary>
  | Readonly<{ phase: 'limited'; kind: AlbumSizeLimit['kind']; observedBytes: number; limitBytes: number } & AlbumWriteProgress>
  | Readonly<{ phase: 'retryable' | 'download-blocked' | 'handoff-unavailable' } & AlbumWriteProgress>
  | Readonly<{ phase: 'handed-off'; result: AlbumHandoffResult }>;

export interface AlbumExportController {
  snapshot(): AlbumExportSnapshot;
  subscribe(listener: () => void): () => void;
  /** Pure render-time check, including this capture's local content and session guards. */
  isCurrent(): boolean;
  /** Layout/lifecycle callback after provider changes. Permanently releases a revoked capture. */
  invalidateIfChanged(): void;
  discover(view: AlbumExportSnapshot): Promise<void>;
  older(view: AlbumExportSnapshot): Promise<void>;
  choose(view: AlbumExportSnapshot): void;
  toggle(view: AlbumExportSnapshot, key: string): void;
  prepare(view: AlbumExportSnapshot, scope: AlbumScope): Promise<void>;
  retry(view: AlbumExportSnapshot): Promise<void>;
  recoverSelection(view: AlbumExportSnapshot): Promise<void>;
  recheck(view: AlbumExportSnapshot): Promise<void>;
  handoff(view: AlbumExportSnapshot): Promise<void>;
  cancel(view: AlbumExportSnapshot): void;
  /** Call before invalidating a focus token. Only the actual native sheet owns an expected blur. */
  foregroundLost(): 'native-share' | 'cancelled';
  retire(): void;
}

function requireCurrent(condition: unknown): asserts condition {
  if (!condition) throw new AlbumContentChanged();
}
function sameContext(a: AlbumExportContext, b: AlbumExportContext) {
  return a.mode === b.mode && a.ownerId === b.ownerId && a.rideId === b.rideId && a.approval === b.approval
    && a.memberStatus === b.memberStatus && a.rideTitle === b.rideTitle && a.rideStartsAt === b.rideStartsAt
    && a.rideChatId === b.rideChatId;
}
const zero: AlbumWriteProgress = Object.freeze({ completedFiles: 0, observedMediaBytes: 0, writtenZipBytes: 0 });
function authors(rows: readonly (AlbumMediaEvidence | null)[]) {
  return [...new Set(rows.flatMap(row => row?.authorId ? [row.authorId] : []))];
}

async function boundedMap<T, R>(items: readonly T[], read: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const result = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      result[i] = await read(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, limits.metadataConcurrency) }, worker));
  return result;
}

/** A stage owns its timer and signal. A closed ZIP instead retains the guard for its entire job. */
class Stage {
  private readonly abort = new AbortController();
  readonly signal = this.abort.signal;
  private clearTimer?: () => void;
  private failure: unknown = new AlbumContentChanged();
  private stalledAt: number;
  private end: number;
  constructor(private owner: AlbumGuard, private clock: AlbumExportClock, duration: number, private transfer = false,
    private timeout: Error = new AlbumTransferFailure()) {
    const start = clock.now();
    this.end = start + duration;
    this.stalledAt = start + limits.stalledMs;
    this.arm();
  }
  private deadline() { return this.transfer ? Math.min(this.end, this.stalledAt) : this.end; }
  private arm() {
    this.clearTimer = this.clock.schedule(Math.max(0, this.deadline() - this.clock.now()), () => {
      if (this.signal.aborted) return;
      if (this.clock.now() >= this.deadline()) this.stop(this.timeout);
      else this.arm();
    });
  }
  check = () => {
    if (this.signal.aborted) throw this.failure;
    this.owner();
    if (this.clock.now() >= this.deadline()) {
      this.stop(this.timeout); throw this.timeout;
    }
  };
  progress() { this.check(); this.stalledAt = this.clock.now() + limits.stalledMs; }
  admitInvocation(deadline: number) {
    this.clearTimer?.();
    this.clearTimer = undefined;
    this.end = Math.min(this.end, deadline);
    // Timer teardown and the owner check may take time. Sample the absolute deadline after both.
    this.check();
    if (this.signal.aborted) throw this.failure;
    this.end = Infinity;
  }
  stop(reason: unknown = new AlbumContentChanged()) {
    if (this.signal.aborted) return;
    this.clearTimer?.();
    this.failure = reason;
    this.abort.abort();
  }
  /** Cancel immediately even if a provider ignores abort. Release any resource it delivers later. */
  wait<T>(start: () => Promise<T>, orphan?: (value: T) => Promise<void>): Promise<T> {
    this.check();
    return new Promise<T>((resolve, reject) => {
      const cancelled = () => reject(this.failure);
      this.signal.addEventListener('abort', cancelled, { once: true });
      const done = () => this.signal.removeEventListener('abort', cancelled);
      let result: Promise<T>;
      try { result = start(); } catch (error) { done(); reject(error); return; }
      result.then(value => {
        done();
        try { this.check(); } catch (error) {
          if (orphan) void orphan(value).catch(() => {});
          reject(error); return;
        }
        resolve(value);
      }, error => { done(); reject(error); });
    });
  }
}

interface Job {
  source: AlbumExportSource;
  guard: AlbumGuard;
  capture?: AlbumCapture;
  choosing: boolean;
  stage?: Stage;
  plan?: AlbumPlan;
  recovering?: Recovery;
  originals: Map<string, AlbumOriginal>;
  progress: AlbumWriteProgress;
  progressViews: WeakSet<AlbumExportSnapshot>;
  artifact?: AlbumArtifact;
  cancelTimer?: () => void;
  admission: number;
  idle: number;
  nativeSheet: boolean;
}
interface Recovery {
  refs: readonly Readonly<BookmarkMediaRef>[];
  scope?: AlbumScope;
  identity?: Pick<AlbumExportContext, 'mode' | 'ownerId' | 'rideId'>;
  guard: AlbumGuard;
  choosing: boolean;
}
interface Options { source: () => AlbumExportSource; files: AlbumExportFiles; clock?: AlbumExportClock; current: () => boolean }

export function createAlbumExportController(options: Options): AlbumExportController {
  const { files, clock = systemClock } = options;
  let view: AlbumExportSnapshot = Object.freeze({ phase: 'idle' });
  let active: Job | undefined, recovery: Recovery | undefined, retired = false;
  const listeners = new Set<() => void>();

  function publish(value: AlbumExportSnapshot) {
    view = Object.freeze(value);
    for (const listener of listeners) listener();
  }
  function current() {
    try { requireCurrent(!retired && options.current()); } catch { throw new AlbumContentChanged(); }
  }
  function stopStage(job: Job) { job.stage?.stop(); job.stage = undefined; }
  function release(job: Job) {
    const artifact = job.artifact;
    job.artifact = undefined;
    return artifact?.dispose();
  }
  function detach() {
    const job = active;
    active = undefined;
    if (job) {
      job.cancelTimer?.(); stopStage(job);
      job.capture = undefined; job.plan = undefined; job.recovering = undefined; job.originals.clear();
      // Native/web owners retain a cleanup retry or delivery grace when their OS owns the file.
      void release(job)?.catch(() => {});
    }
    recovery = undefined;
  }
  function clean(phase: 'unavailable' | 'cancelled' | 'idle-expired') {
    detach(); publish({ phase });
  }
  function owner(viewAtRender: AlbumExportSnapshot) {
    if (view !== viewAtRender || retired) return false;
    try { current(); return true; } catch { clean('unavailable'); return false; }
  }
  function authorized(viewAtRender: AlbumExportSnapshot): Job | undefined {
    if (!owner(viewAtRender) || !active) return;
    try { active.guard(); return active; } catch { clean('unavailable'); }
  }
  function isCurrent() {
    try { current(); active?.guard(); recovery?.guard(); return true; } catch { return false; }
  }
  function fresh() {
    current();
    const source = options.source();
    const job: Job = { source, guard() {
      current(); requireCurrent(active === job);
      try { source.guard(); } catch { throw new AlbumContentChanged(); }
    }, choosing: false, originals: new Map(), progress: zero, progressViews: new WeakSet(), admission: 0, idle: 0, nativeSheet: false };
    active = job; job.guard(); return job;
  }
  function stage(job: Job, duration: number, transfer = false, timeout?: Error) {
    job.guard(); stopStage(job);
    return job.stage = new Stage(job.guard, clock, duration, transfer, timeout);
  }
  function remember(job: Job): Recovery {
    if (job.recovering) return { ...job.recovering, guard: job.source.guard };
    const ctx = job.plan?.context ?? job.capture?.context;
    return { refs: (job.plan?.items ?? job.capture?.selected ?? []).map(item => ({ ...item.evidence.ref })),
      scope: job.plan?.scope, identity: ctx && { mode: ctx.mode, ownerId: ctx.ownerId, rideId: ctx.rideId },
      guard: job.source.guard, choosing: job.choosing };
  }
  function failed(job: Job, error: unknown) {
    if (active !== job) return;
    try { job.guard(); } catch { return clean('unavailable'); }
    if (error instanceof AlbumContentChanged) return clean('unavailable');
    const next = remember(job), counts = job.progress;
    if (error instanceof AlbumSizeLimit && next.scope !== 'selected') next.refs = [];
    detach(); recovery = next;
    if (error instanceof AlbumSizeLimit) {
      publish({ phase: 'limited', kind: error.kind, observedBytes: error.observedBytes, limitBytes: error.limitBytes, ...counts });
    } else if (error instanceof AlbumDownloadBlocked) publish({ phase: 'download-blocked', ...counts });
    else if (error instanceof AlbumHandoffUnavailable) publish({ phase: 'handoff-unavailable', ...counts });
    else publish({ phase: 'retryable', ...counts });
  }

  async function context(job: Job, op: Stage, ids: readonly string[], expected?: AlbumExportContext) {
    const result = await op.wait(() => job.source.readContext(ids, op.signal));
    op.check();
    if (expected) requireCurrent(sameContext(expected, result.context));
    return result;
  }
  function retainCaptureCredits(job: Job) {
    const { full, page, selected } = job.capture!;
    // Until overflow, Full already includes the current page. Recovered older choices can be disjoint.
    job.source.retainCredits?.(authors([...(full ?? page), ...selected].map(item => item.evidence)));
  }
  function preview(job: Job) {
    job.guard();
    retainCaptureCredits(job);
    const capture = job.capture!;
    const row = (item: AlbumExportItem): AlbumPreviewRow => Object.freeze({ ...item.presentation, key: bookmarkKey(item.evidence.ref) });
    publish({ phase: 'preview', rideTitle: capture.context.rideTitle, rideDate: melbourneDate(capture.context.rideStartsAt),
      page: Object.freeze(capture.page.map(row)), selected: Object.freeze(capture.selected.map(row)), choosing: job.choosing,
      terminal: capture.terminal, fullCount: capture.full?.length ?? null });
  }
  async function page(job: Job, op: Stage) {
    const capture = job.capture!;
    const candidate = await op.wait(() => job.source.readPage(capture.nextCursor, op.signal));
    const exact = await boundedMap(candidate.candidates, item => op.wait(() => job.source.readExact(item.ref, op.signal)));
    const checked = await context(job, op, authors(exact), capture.context);
    op.check();
    job.capture = advanceAlbumPage(capture, { page: candidate, exact, credits: checked.credits });
    stopStage(job); preview(job);
  }
  async function open(viewAtRender: AlbumExportSnapshot, retained?: Recovery, rebuild = false) {
    if (!owner(viewAtRender)) return;
    if (!isCurrent()) return clean('unavailable');
    detach();
    let job: Job;
    try { job = fresh(); } catch { return clean('unavailable'); }
    job.recovering = retained;
    try {
      const op = stage(job, limits.pageMs);
      publish({ phase: 'checking' });
      const { context: ctx } = await context(job, op, []);
      if (retained?.identity) {
        const previous = retained.identity;
        requireCurrent(ctx.mode === previous.mode && ctx.ownerId === previous.ownerId && ctx.rideId === previous.rideId);
      }
      const refs = retained?.refs ?? [];
      const exact = await boundedMap(refs, async ref => {
        const result = await op.wait(() => job.source.readExact(ref, op.signal));
        requireCurrent(result && bookmarkKey(result.ref) === bookmarkKey(ref));
        return result;
      });
      const credits = exact.length ? (await context(job, op, authors(exact), ctx)).credits : new Map();
      op.check();
      job.capture = createAlbumCapture(ctx, exact.map(row => albumExportItem(row, credits)));
      retainCaptureCredits(job);
      job.choosing = retained?.choosing ?? false;
      job.recovering = undefined;
      if (rebuild && retained?.scope) {
        const selected = captureAlbumPlan(job.capture, 'selected');
        await pack(job, Object.freeze({ ...selected, scope: retained.scope }));
      } else await page(job, op);
    } catch (error) { failed(job, error); }
  }

  return {
    snapshot: () => view,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    isCurrent,
    invalidateIfChanged() {
      if (!retired && view.phase !== 'unavailable' && !isCurrent()) clean('unavailable');
    },
    async discover(expected) {
      if (['idle', 'preview', 'unavailable', 'cancelled', 'idle-expired', 'handed-off', 'retryable', 'limited',
        'download-blocked', 'handoff-unavailable'].includes(expected.phase)) await open(expected);
    },
    async older(expected) {
      const job = authorized(expected);
      if (!job || expected.phase !== 'preview' || expected.terminal) return;
      try {
        const op = stage(job, limits.pageMs); publish({ phase: 'checking' }); await page(job, op);
      } catch (error) { failed(job, error); }
    },
    choose(expected) {
      const job = authorized(expected);
      if (job && expected.phase === 'preview' && !job.choosing) { job.choosing = true; preview(job); }
    },
    toggle(expected, key) {
      const job = authorized(expected);
      if (!job?.capture || expected.phase !== 'preview' || !job.choosing) return;
      const matches = (item: AlbumExportItem) => bookmarkKey(item.evidence.ref) === key;
      const selected = job.capture.selected.find(matches);
      const item = selected ?? job.capture.page.find(matches);
      if (!item || (!selected && job.capture.selected.length >= ALBUM_MAX_FILES)) return;
      job.capture = toggleAlbumSelection(job.capture, item); preview(job);
    },
    async prepare(expected, scope) {
      const job = authorized(expected);
      if (!job?.capture || expected.phase !== 'preview') return;
      if (scope === 'full-captured' ? !expected.terminal || !expected.fullCount : !job.choosing || !expected.selected.length) return;
      try { await pack(job, captureAlbumPlan(job.capture, scope)); } catch (error) { failed(job, error); }
    },
    async recoverSelection(expected) {
      if (expected.phase === 'limited' && recovery) await open(expected, { ...recovery, scope: undefined, choosing: true });
    },
    async retry(expected) {
      if (['retryable', 'download-blocked', 'handoff-unavailable'].includes(expected.phase) && recovery) {
        await open(expected, recovery, true);
      }
    },
    recheck,
    handoff,
    cancel(expected) {
      if (retired || view.phase === 'cancelled') return;
      if (expected === view || (view.phase === 'preparing' && active?.progressViews.has(expected))) clean('cancelled');
    },
    foregroundLost() {
      if (active?.nativeSheet) return 'native-share';
      if (!retired && view.phase !== 'cancelled') clean('cancelled');
      return 'cancelled';
    },
    retire() { if (!retired) { retired = true; clean('cancelled'); listeners.clear(); } },
  };

  function summary(job: Job): Summary {
    const { items, scope, context: ctx } = job.plan!;
    return { count: items.length, scope, rideTitle: ctx.rideTitle, rideDate: melbourneDate(ctx.rideStartsAt) };
  }
  function prepared(job: Job, phase: 'checking-access' | 'ready' | 'expired' | 'handing-off') {
    job.guard();
    publish({ phase, ...summary(job), zipBytes: job.artifact!.bytes });
  }
  async function checkCredits(job: Job, op: Stage) {
    const { items, context: ctx } = job.plan!;
    const { credits } = await context(job, op, authors(items.map(item => item.evidence)), ctx);
    for (const { evidence, presentation } of items) {
      const freshCredit = evidence.authorId === null ? null : credits.get(evidence.authorId) ?? null;
      requireCurrent(freshCredit === presentation.credit);
    }
  }
  async function exactOriginal(job: Job, op: Stage, item: AlbumExportItem) {
    const row = await op.wait(() => job.source.readExact(item.evidence.ref, op.signal));
    requireCurrent(row && sameAlbumEvidence(row, item.evidence));
    const original = await op.wait(() => job.source.inspectOriginal(row, op.signal));
    op.check();
    requireCurrent(Number.isSafeInteger(original.bytes) && original.bytes > 0 &&
      (original.kind !== 'live' || (original.bucket === 'chat-media' && original.path === row.path)));
    return { row, original };
  }
  async function closeUnclaimed(reader: AlbumByteReader) {
    try { reader.abort(); } finally { await reader.close(); }
  }
  async function openItem(job: Job, op: Stage, item: AlbumExportItem, remaining: number): Promise<AlbumByteReader> {
    const { row, original } = await exactOriginal(job, op, item);
    if (original.bytes > limits.fileBytes) throw new AlbumSizeLimit('file', original.bytes, limits.fileBytes);
    if (original.bytes > remaining) throw new AlbumSizeLimit('media', limits.mediaBytes - remaining + original.bytes, limits.mediaBytes);
    const ticket = await op.wait(() => job.source.acquireOriginal(row, original, op.signal));
    requireCurrent(sameAlbumOriginal(original, ticket.original));
    const reader = await op.wait(() => files.openBytes(ticket, op.check, op.signal), closeUnclaimed);
    try {
      op.check();
      requireCurrent(sameAlbumOriginal(original, reader.original) && reader.expectedBytes === original.bytes);
      job.originals.set(bookmarkKey(row.ref), original);
      return { original: reader.original, expectedBytes: reader.expectedBytes, contentType: reader.contentType,
        read: () => op.wait(() => reader.read()), abort: () => reader.abort(), close: () => reader.close() };
    } catch (error) { await closeUnclaimed(reader); throw error; }
  }
  function writerSink(op: Stage, sink: AlbumSink): AlbumSink {
    return {
      async write(piece) { await op.wait(() => sink.write(piece)); op.progress(); },
      finish: bytes => op.wait(() => sink.finish(bytes), artifact => artifact.dispose()),
      dispose: () => sink.dispose(),
    };
  }
  async function pack(job: Job, plan: AlbumPlan) {
    const op = stage(job, limits.preparationMs, true);
    job.source.retainCredits?.(authors(plan.items.map(item => item.evidence)));
    job.plan = plan; job.capture = undefined; job.progress = zero;
    const detail = summary(job);
    function report(progress: AlbumWriteProgress) {
      op.check();
      if (progress.observedMediaBytes > job.progress.observedMediaBytes) op.progress();
      job.progress = progress;
      const snapshot = { phase: 'preparing' as const, ...detail, ...progress };
      job.progressViews.add(snapshot); publish(snapshot);
    }
    report(zero);
    await checkCredits(job, op);
    // Fix the timestamp before allocating a sink. From writer dispatch, the writer owns all unfinished output.
    const fixed = { ...plan, preparedAt: clock.isoNow() };
    const sink = await op.wait(() => files.newSink(job.guard, op.signal), value => value.dispose());
    let writerOwnsSink = false;
    let artifact: AlbumArtifact;
    try {
      artifact = await op.wait(() => {
        writerOwnsSink = true;
        return writeAlbumZip(fixed, (item, remaining) => openItem(job, op, item, remaining),
          writerSink(op, sink), op.check, report);
      }, late => late.dispose());
    } finally {
      // A cancellation can land between the sink's delivery and the writer's first instruction.
      if (!writerOwnsSink) await sink.dispose();
    }
    try { op.check(); } catch (error) { await artifact.dispose(); throw error; }
    job.artifact = artifact;
    if (artifact.bytes !== job.progress.writtenZipBytes || !Number.isSafeInteger(artifact.bytes) || artifact.bytes <= 0) {
      throw new AlbumTransferFailure();
    }
    await sweep(job);
  }
  function checkWaiting(job: Job) {
    try { job.guard(); } catch { if (active === job) clean('unavailable'); return false; }
    if (clock.now() >= job.idle) { clean('idle-expired'); return false; }
    return true;
  }
  function watchWaiting(job: Job) {
    job.cancelTimer?.();
    if (!checkWaiting(job)) return;
    if (view.phase === 'ready' && clock.now() >= job.admission) prepared(job, 'expired');
    if (active !== job || (view.phase !== 'expired' && view.phase !== 'ready')) return;
    const at = view.phase === 'ready' ? Math.min(job.idle, job.admission) : job.idle;
    const scheduledView = view;
    job.cancelTimer = clock.schedule(Math.max(0, at - clock.now()), () => {
      if (active === job && view === scheduledView) watchWaiting(job);
    });
  }
  async function sweep(job: Job) {
    job.cancelTimer?.();
    const start = clock.now();
    const op = stage(job, limits.sweepMs);
    prepared(job, 'checking-access');
    await boundedMap(job.plan!.items, async item => {
      const { original } = await exactOriginal(job, op, item);
      const captured = job.originals.get(bookmarkKey(item.evidence.ref));
      requireCurrent(captured && sameAlbumOriginal(original, captured));
    });
    if (!await op.wait(() => files.canHandoff(op.check, op.signal))) throw new AlbumHandoffUnavailable();
    await checkCredits(job, op);
    op.check();
    const end = clock.now();
    if (end >= start + limits.sweepMs) throw new AlbumTransferFailure();
    job.admission = Math.min(start + limits.sweepMs, end + limits.admissionMs);
    // The first wait starts at Ready. Subsequent waits count from the member's actual recheck tap.
    if (!job.idle) job.idle = end + limits.idleMs;
    stopStage(job); prepared(job, 'ready');
    if (active === job && view.phase === 'ready') watchWaiting(job);
  }
  async function recheck(expected: AlbumExportSnapshot) {
    const job = authorized(expected);
    if (!job || expected.phase !== 'expired' || !checkWaiting(job)) return;
    job.idle = clock.now() + limits.idleMs;
    try { await sweep(job); } catch (error) { failed(job, error); }
  }
  async function handoff(expected: AlbumExportSnapshot) {
    const job = authorized(expected);
    if (!job || expected.phase !== 'ready' || !checkWaiting(job)) return;
    const deadline = job.admission, remaining = deadline - clock.now();
    if (remaining <= 0) { watchWaiting(job); return; }
    let invoked = false;
    try {
      job.cancelTimer?.();
      const native = files.platform === 'native';
      const expiry = new AlbumAdmissionExpired();
      const op = stage(job, remaining, false, expiry);
      prepared(job, 'handing-off');
      const filename = 'ride-album-' + expected.rideDate + '.zip';
      const atInvocation = () => {
        op.check();
        if (!invoked && clock.now() >= deadline) { op.stop(expiry); throw expiry; }
      };
      // Call the platform directly in this tap's stack, before the first await.
      const result = await op.wait(() => job.artifact!.handoff(filename, atInvocation, () => {
        op.admitInvocation(deadline); invoked = true; job.nativeSheet = native;
      }));
      job.nativeSheet = false;
      op.check();
      await release(job); op.check();
      detach(); publish({ phase: 'handed-off', result });
    } catch (error) {
      if (!invoked && error instanceof AlbumAdmissionExpired && active === job && checkWaiting(job)) {
        job.stage?.stop(error); prepared(job, 'expired'); watchWaiting(job);
      } else failed(job, error);
    }
  }
}
