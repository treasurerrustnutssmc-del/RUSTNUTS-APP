import { type ArchiveCursor, type ArchiveSelectionRef } from '../domain/archiveMaterial';
import {
  clubYearReportKey,
  CLUB_YEAR_REPORT_CHANGED,
  CLUB_YEAR_REPORT_ACCOUNT,
  type ClubYearReport,
} from '../domain/clubYearReport';
import {
  makeYearbookIssue,
  YearbookAnnualLimit,
  type YearbookEdition,
  YEARBOOK_MAX_PHOTOS,
  YEARBOOK_MAX_PIXELS,
  YearbookLimit,
  type YearbookFigure,
  type YearbookIssue,
} from '../domain/archiveYearbook';
import { MAINTENANCE_EXPORT_CLEANUP } from '../domain/maintenanceExport';
import { type ArchiveProjection, type ArchiveSession, ArchiveRefused } from './archiveRepository';
import type { YearbookReportSource } from './clubYearReportSource';
import { ARCHIVE_JPEG_BYTES, UnsupportedArchivePhoto } from './chat/archivePhotos';
import { recognitionBase64 } from './guestHostRecognitionApi';
import type { YearbookTransport } from './archiveYearbookTransport';
import type { MaintenanceExportArtifact } from './maintenanceExportController';

type Candidate = Extract<ArchiveProjection, { scope: 'entry' }>;
const selectionRef = ({ galleryId, ownerVersion, placementVersion, historyId }: ArchiveSelectionRef) => ({
  galleryId,
  ownerVersion,
  placementVersion,
  historyId,
});
const refKey = (ref: ArchiveSelectionRef) => JSON.stringify(selectionRef(ref));
const figureKey = (rows: readonly Candidate[]) =>
  JSON.stringify(
    rows.map((r) => [
      refKey(r),
      r.caption,
      r.date?.on,
      r.date?.precision,
      r.time,
      r.photoCredit,
      r.source,
      r.accountKind,
      r.account,
      r.narrator,
    ]),
  );
type PreviewEpoch = symbol;
type Preview = {
  epoch: PreviewEpoch;
  renderKey: number;
  figures: readonly (YearbookFigure & { slot: number })[];
};
interface State {
  phase: 'idle' | 'loading' | 'choosing' | 'paging' | 'preparing' | 'preview' | 'exporting' | 'sharing';
  report: ClubYearReport | null;
  candidates: readonly Candidate[];
  selected: readonly Candidate[];
  next: ArchiveCursor | null;
  hasPrevious: boolean;
  preview: Preview | null;
  decoded: boolean;
  error: string | null;
  message: string | null;
}
const initial = (): State => ({
  phase: 'idle',
  report: null,
  candidates: [],
  selected: [],
  next: null,
  hasPrevious: false,
  preview: null,
  decoded: false,
  error: null,
  message: null,
});
const changed = () => new Error(CLUB_YEAR_REPORT_CHANGED);
const safeErrors = new Set([
  CLUB_YEAR_REPORT_CHANGED,
  CLUB_YEAR_REPORT_ACCOUNT,
  MAINTENANCE_EXPORT_CLEANUP,
  'This phone cannot share PDF files with other apps.',
  'The print preview took too long to load. Refresh the preview.',
  'The print preview could not verify every selected photograph. Prepare the yearbook again.',
  'A selected photograph could not be verified in the print preview.',
  'The complete history could not be read.',
  'The complete club year could not be read. Refresh the preview and try again.',
]);
function uniqueTargets(report: ClubYearReport, rows: readonly Candidate[]) {
  const counts = new Map<string, number>();
  for (const e of report.entries) counts.set(e.id, (counts.get(e.id) ?? 0) + 1);
  if (rows.some((r) => counts.get(r.historyId) !== 1)) throw changed();
}
export function createArchiveYearbookController({
  strictReportSource,
  archive,
  yearbookTransport,
  today,
  guard,
}: {
  strictReportSource: YearbookReportSource;
  archive: ArchiveSession;
  yearbookTransport: YearbookTransport;
  today: () => string;
  guard: () => void;
}) {
  let state = initial();
  const editions = new WeakMap<ClubYearReport, Pick<YearbookEdition, 'digest' | 'days'>>();
  let cursors: (ArchiveCursor | null)[] = [null];
  let preparation = 0;
  let operation = new AbortController();
  let issue: YearbookIssue | null = null;
  let releaseFile: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const seen = new Set<number>();
  const publish = (s: State) => {
    Object.freeze(s.candidates);
    Object.freeze(s.selected);
    state = Object.freeze(s);
    listeners.forEach((fn) => fn());
  };
  const check = (op: AbortController) => {
    if (operation !== op || op.signal.aborted) throw new ArchiveRefused();
    guard();
    archive.guard();
  };
  function retire() {
    const old = operation;
    operation = new AbortController();
    old.abort();
    issue = null;
    seen.clear();
    const dispose = releaseFile;
    releaseFile = null;
    try {
      dispose?.();
      return null;
    } catch {
      return MAINTENANCE_EXPORT_CLEANUP;
    }
  }
  function cancel() {
    publish({ ...initial(), error: retire() });
  }
  function fail(op: AbortController, error: unknown) {
    if (op !== operation) return;
    let message =
      error instanceof ArchiveRefused
        ? CLUB_YEAR_REPORT_ACCOUNT
        : error instanceof Error && safeErrors.has(error.message)
          ? error.message
          : 'The yearbook could not be verified. Check your connection and refresh the preview.';
    try {
      check(op);
    } catch {
      message = CLUB_YEAR_REPORT_ACCOUNT;
    }
    publish({ ...initial(), error: retire() ?? message });
  }
  function wireRows(report: ClubYearReport, rows: readonly Candidate[]) {
    const bound = editions.get(report);
    if (!bound) throw changed();
    const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    return [...rows].sort(
      (a, b) =>
        cmp(bound.days[a.historyId], bound.days[b.historyId]) ||
        cmp(a.historyId, b.historyId) ||
        cmp(a.galleryId, b.galleryId),
    );
  }
  async function authorize(op: AbortController, report: ClubYearReport, rows: readonly Candidate[]) {
    check(op);
    const bound = editions.get(report);
    if (!bound) throw changed();
    let fresh: YearbookEdition;
    try {
      fresh = await strictReportSource.readEdition(report.year, report.preparedOn, () => check(op), today());
    } catch (error) {
      if (error instanceof YearbookAnnualLimit) throw changed();
      throw error;
    }
    check(op);
    uniqueTargets(fresh.report, rows);
    if (fresh.digest !== bound.digest || clubYearReportKey(fresh.report) !== clubYearReportKey(report))
      throw changed();
    const ordered = wireRows(report, rows);
    const current = await archive.checkYearbookEdition(
      report.year,
      bound.digest,
      ordered.map(selectionRef),
      op.signal,
    );
    check(op);
    if (!current || figureKey(current) !== figureKey(ordered)) throw changed();
  }
  async function page(op: AbortController, report: ClubYearReport, after: ArchiveCursor | null) {
    const result = await archive.page(
      { scope: 'yearbook', year: report.year, target: null, limit: 25 },
      after,
      op.signal,
    );
    check(op);
    const candidates = result.rows.map(({ ref, detail }) => {
      if (ref.scope !== 'entry' || detail.scope !== 'entry' || refKey(ref) !== refKey(detail))
        throw changed();
      return Object.freeze({ ...detail, date: detail.date && Object.freeze({ ...detail.date }) });
    });
    uniqueTargets(report, candidates);
    return { candidates, next: result.next };
  }
  async function load(year: number) {
    cancel();
    cursors = [null];
    const op = operation;
    publish({ ...initial(), phase: 'loading' });
    try {
      check(op);
      const day = today();
      const viewed = await strictReportSource.readEdition(year, day, () => check(op), day);
      const report = viewed.report;
      editions.set(report, { digest: viewed.digest, days: viewed.days });
      check(op);
      if (!(await archive.checkYearbookEdition(year, viewed.digest, [], op.signal)))
        throw new ArchiveRefused();
      check(op);
      const result = await page(op, report, null);
      check(op);
      publish({ ...initial(), ...result, phase: 'choosing', report });
    } catch (error) {
      if (error instanceof YearbookAnnualLimit && op === operation) {
        try {
          check(op);
          publish({ ...initial(), error: retire() ?? error.message });
        } catch (loss) {
          fail(op, loss);
        }
      } else fail(op, error);
    }
  }
  async function turnPage(previous: boolean) {
    if (state.phase !== 'choosing' || !state.report) return;
    const nextCursors = previous ? cursors.slice(0, -1) : state.next && [...cursors, state.next];
    if (!nextCursors?.length) return;
    const op = operation,
      { report, selected } = state;
    publish({ ...state, phase: 'paging' });
    try {
      await authorize(op, report, selected);
      const result = await page(op, report, nextCursors[nextCursors.length - 1]);
      await authorize(op, report, selected);
      check(op);
      cursors = nextCursors;
      publish({ ...state, ...result, hasPrevious: cursors.length > 1, phase: 'choosing' });
    } catch (error) {
      fail(op, error);
    }
  }
  function editSelection() {
    if (state.phase !== 'preview') return;
    try {
      check(operation);
    } catch (error) {
      fail(operation, error);
      return;
    }
    const error = retire();
    publish({ ...state, phase: 'choosing', preview: null, decoded: false, error, message: null });
  }
  function setSelected(ref: ArchiveSelectionRef, desired: boolean) {
    if (!['choosing', 'preview'].includes(state.phase)) return;
    try {
      check(operation);
    } catch (error) {
      fail(operation, error);
      return;
    }
    const key = refKey(ref),
      exists = state.selected.some((r) => refKey(r) === key);
    const candidate = state.candidates.find((r) => refKey(r) === key);
    if (exists === desired || (desired && !candidate)) return;
    if (!exists && state.selected.length === YEARBOOK_MAX_PHOTOS) {
      publish({ ...state, error: 'Choose up to eight photographs. Remove one to add another.' });
      return;
    }
    const selected = desired
      ? [...state.selected, candidate!]
      : state.selected.filter((r) => refKey(r) !== key);
    const error = retire();
    publish({ ...state, phase: 'choosing', selected, preview: null, decoded: false, error, message: null });
  }
  async function prepare() {
    if (!['choosing', 'preview'].includes(state.phase) || !state.report || !state.selected.length) return;
    retire();
    const op = operation,
      report = state.report;
    const order = new Map(report.entries.map((e, i) => [e.id, i]));
    const rows = [...state.selected].sort(
      (a, b) =>
        (order.get(a.historyId) ?? -1) - (order.get(b.historyId) ?? -1) ||
        a.galleryId.localeCompare(b.galleryId),
    );
    const refs = Object.freeze(wireRows(report, rows).map((row) => Object.freeze(selectionRef(row))));
    const epoch = Symbol('yearbook'),
      renderKey = ++preparation;
    publish({
      ...state,
      selected: rows,
      phase: 'preparing',
      preview: null,
      decoded: false,
      error: null,
      message: null,
    });
    let slot = 0;
    try {
      await authorize(op, report, rows);
      check(op);
      const admitted = await Promise.allSettled(
        rows.map((row) =>
          archive.openFigure(
            { scope: 'yearbook', year: report.year, refs, ref: selectionRef(row) },
            op.signal,
          ),
        ),
      );
      check(op);
      let total = 0;
      const proofs = admitted.map((result, i) => {
        if (result.status === 'rejected') throw result.reason;
        const proof = result.value;
        if (!proof || !Number.isSafeInteger(proof.originalBytes) || proof.originalBytes <= 0)
          throw new ArchiveRefused();
        if (proof.originalBytes > ARCHIVE_JPEG_BYTES)
          throw new YearbookLimit('Photograph ' + (i + 1) + ' exceeds 2 MiB. Remove it and prepare again.');
        total += proof.originalBytes;
        return proof;
      });
      if (total > 6 * 1024 * 1024)
        throw new YearbookLimit(
          'The selected originals exceed 6 MiB. Remove a photograph and prepare again.',
        );
      await authorize(op, report, rows);
      check(op);
      let area = 0;
      const figures: (YearbookFigure & { slot: number })[] = [];
      for (const proof of proofs) {
        const row = rows[slot++];
        const { bytes, width, height } = await archive.readArchiveJpeg(proof, op.signal);
        check(op);
        if (![width, height].every((v) => Number.isInteger(v) && v > 0 && v <= 2048))
          throw new UnsupportedArchivePhoto();
        area += width * height;
        if (area > YEARBOOK_MAX_PIXELS)
          throw new YearbookLimit(
            'Photograph ' +
              slot +
              ' takes the selection over 12 million pixels. Remove a photograph and prepare again.',
          );
        const { caption, date, time, photoCredit, source, accountKind, account, narrator, historyId } = row;
        figures.push(
          Object.freeze({
            slot,
            width,
            height,
            historyId,
            caption,
            date,
            time,
            photoCredit,
            source,
            accountKind,
            account,
            narrator,
            src: 'data:image/jpeg;base64,' + recognitionBase64(bytes),
          }),
        );
      }
      const assets = await yearbookTransport.assets();
      check(op);
      const composed = makeYearbookIssue(report, figures, assets);
      await authorize(op, report, rows);
      check(op);
      issue = composed;
      publish({
        ...state,
        selected: rows,
        phase: 'preview',
        preview: Object.freeze({ epoch, renderKey, figures: Object.freeze(figures) }),
        decoded: false,
      });
    } catch (error) {
      if (error instanceof YearbookLimit || error instanceof UnsupportedArchivePhoto) {
        if (op !== operation) return;
        const cleanup = retire(),
          recovery = operation;
        try {
          if (cleanup) throw new Error(cleanup);
          await authorize(recovery, report, rows);
          check(recovery);
          publish({
            ...state,
            phase: 'choosing',
            candidates: [...rows],
            preview: null,
            decoded: false,
            error:
              error instanceof UnsupportedArchivePhoto
                ? 'Photograph ' + slot + ' could not be illustrated. Remove it and prepare again.'
                : error.message,
          });
        } catch (loss) {
          fail(recovery, loss);
        }
      } else fail(op, error);
    }
  }
  function imageFailed(epoch: PreviewEpoch, slot: number) {
    if (state.preview?.epoch !== epoch || !state.preview.figures.some((f) => f.slot === slot)) return;
    try {
      check(operation);
    } catch (error) {
      fail(operation, error);
      return;
    }
    const error = retire();
    publish({
      ...state,
      phase: 'choosing',
      preview: null,
      decoded: false,
      error: error ?? 'Photograph ' + slot + ' could not be displayed. Remove it or prepare again.',
    });
  }
  function imageDecoded(epoch: PreviewEpoch, slot: number, width: number, height: number) {
    if (state.phase !== 'preview' || state.preview?.epoch !== epoch) return;
    try {
      check(operation);
    } catch (error) {
      fail(operation, error);
      return;
    }
    const expected = state.preview.figures.find((f) => f.slot === slot);
    if (!expected) return;
    if (expected.width !== width || expected.height !== height) {
      imageFailed(epoch, slot);
      return;
    }
    seen.add(slot);
    if (!state.decoded && seen.size === state.preview.figures.length) publish({ ...state, decoded: true });
  }
  async function handoff(epoch: PreviewEpoch | undefined) {
    if (
      !epoch ||
      state.preview?.epoch !== epoch ||
      state.phase !== 'preview' ||
      !state.decoded ||
      !issue ||
      !state.report
    )
      return;
    const op = operation,
      { report, selected } = state;
    const composed = issue;
    const validate = () => authorize(op, report, selected);
    const current = () => check(op);
    publish({ ...state, phase: 'exporting', error: null });
    let artifact: MaintenanceExportArtifact | null = null;
    function dispose() {
      const file = artifact;
      artifact = null;
      if (releaseFile === dispose) releaseFile = null;
      try {
        file?.dispose();
      } catch {
        throw new Error(MAINTENANCE_EXPORT_CLEANUP);
      }
    }
    try {
      await validate();
      current();
      artifact = await yearbookTransport.prepareIssue(
        composed,
        'Club-yearbook-' + report.year + '.pdf',
        current,
        validate,
        op.signal,
      );
      current();
      releaseFile = dispose;
      await validate();
      current();
      await artifact.share(current, validate, () => {
        current();
        releaseFile = null;
        publish({ ...state, phase: 'sharing' });
      });
      current();
      dispose();
      retire();
      publish({
        ...initial(),
        message: 'The print or share window has closed. Check your chosen destination for the copy.',
      });
    } catch (error) {
      fail(op, error);
    } finally {
      try {
        dispose();
      } catch {
        if (op === operation || !state.report) publish({ ...initial(), error: MAINTENANCE_EXPORT_CLEANUP });
      }
    }
  }
  return {
    snapshot: () => state,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    load,
    more: () => turnPage(false),
    previous: () => turnPage(true),
    setSelected,
    prepare,
    editSelection,
    imageDecoded,
    imageFailed,
    handoff,
    cancel,
  };
}
