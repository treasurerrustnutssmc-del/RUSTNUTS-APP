import type { BoardFolderRef } from '../domain/boardFiles';
import { MAINTENANCE_EXPORT_CLEANUP } from '../domain/maintenanceExport';
import type { ContinuityRead } from '../domain/officerContinuity';
import {
  CONTINUITY_INDEX_FILENAME, continuityIndexHtml, makeContinuityIndex, type ContinuityIndex,
} from '../domain/officerContinuityIndex';
import type { MaintenanceExportArtifact, MaintenanceExportTransport } from './maintenanceExportController';
import { ContinuityRetired, sameContinuityEvidence, type OfficerContinuityReader } from './officerContinuitySource';

const CHANGED = 'The current handover could not be confirmed. Refresh this folder before sharing.';
const READ_FAILED = 'Couldn’t check this folder. Refresh to try again.';
const EXPORT_FAILED = 'The print or share window couldn’t open. Refresh and try again.';
const RETURNED = 'Check the destination you chose for your copy.';

type ExportNotice = Readonly<{ error: string | null; message: string | null }>;
type ContinuityExportState = ExportNotice & Readonly<{
  phase: 'idle' | 'loading' | 'ready' | 'exporting' | 'sharing';
  read: ContinuityRead | null;
  index: ContinuityIndex | null;
}>;
type Attempt = {
  abort: AbortController;
  artifact: MaintenanceExportArtifact | null;
  handedOff: boolean;
  noticeOwner: () => boolean;
};
const empty = (error: string | null = null): ContinuityExportState => ({
  phase: 'idle', read: null, index: null, error, message: null,
});

function dispose(operation: Attempt): string | null {
  const artifact = operation.artifact;
  operation.artifact = null;
  try { artifact?.dispose(); }
  catch { return MAINTENANCE_EXPORT_CLEANUP; }
  return null;
}

export function createOfficerContinuityExport({
  source, folder, transport, current, subscribeChanges, captureNoticeIdentity,
}: {
  source: OfficerContinuityReader;
  folder: BoardFolderRef;
  transport: MaintenanceExportTransport;
  current(): boolean;
  subscribeChanges?: OfficerContinuityReader['subscribe'];
  captureNoticeIdentity?(): () => boolean;
}) {
  let state = empty();
  let connected = false, active = false, epoch = 0, loadGeneration = 0;
  let attempt: Attempt | null = null;
  let stopSource: (() => void) | null = null, stopChanges: (() => void) | null = null;
  let recovery: ExportNotice | null = null;
  let noticeOwner: (() => boolean) | null = null;
  const listeners = new Set<() => void>();
  const publish = (next: ContinuityExportState) => {
    state = next;
    listeners.forEach(listener => listener());
  };
  const visible = () => connected && active && current();
  const assertCurrent = (token: number) => {
    if (token !== epoch || !visible()) throw new ContinuityRetired();
  };

  // Notice ownership can survive a data change or loss of foreground. The capture epoch cannot.
  const bindNoticeOwner = () => {
    const stillCurrent = captureNoticeIdentity?.();
    return () => stillCurrent?.() ?? true;
  };
  const ownsNotice = (operation: Attempt) => noticeOwner === operation.noticeOwner && operation.noticeOwner();

  function reportLateCleanup(operation: Attempt) {
    if (!ownsNotice(operation)) return;
    const warning = { error: MAINTENANCE_EXPORT_CLEANUP, message: null };
    if (!visible() || state.phase === 'loading') recovery = warning;
    if (visible()) publish({ ...state, ...warning });
  }

  function retire(preserveNotice = false) {
    epoch++;
    if (!preserveNotice) recovery = null;
    if (attempt && !attempt.handedOff) {
      const retired = attempt;
      attempt = null;
      const error = dispose(retired);
      retired.abort.abort();
      if (error && preserveNotice && ownsNotice(retired)) recovery = { error, message: null };
    }
    publish(empty(recovery?.error));
  }

  async function load() {
    if (!visible() || attempt?.handedOff) return;
    const token = epoch, generation = ++loadGeneration;
    const latest = () => token === epoch && generation === loadGeneration;
    const guard = () => {
      assertCurrent(token);
      if (!latest()) throw new ContinuityRetired();
    };
    publish({ ...empty(recovery?.error), phase: 'loading' });
    try {
      const read = await source.read(folder, guard);
      guard();
      const notice = recovery;
      recovery = null;
      publish({ phase: 'ready', read, index: null, error: notice?.error ?? null, message: notice?.message ?? null });
    } catch {
      if (!latest()) return;
      if (!visible()) {
        publish(empty());
        return;
      }
      const error = recovery?.error ?? READ_FAILED;
      recovery = null;
      publish(empty(error));
    }
  }

  function invalidate(preserveNotice: boolean) {
    retire(preserveNotice);
    const token = epoch;
    // Clear the capture synchronously. Read after the provider finishes publishing the snapshot.
    queueMicrotask(() => { if (epoch === token) void load(); });
  }

  function connect() {
    if (connected) return;
    connected = true;
    noticeOwner = bindNoticeOwner();
    stopSource = source.subscribe(() => {
      // The demo reader observes both accepted data and identity. Retire the checked view
      // for either, while keeping the notice only if the independent identity still matches.
      const sameOwner = captureNoticeIdentity !== undefined && noticeOwner?.() === true;
      if (!sameOwner) noticeOwner = bindNoticeOwner();
      invalidate(sameOwner);
    });
    stopChanges = subscribeChanges?.(() => invalidate(true)) ?? null;
  }

  function disconnect() {
    connected = false;
    active = false;
    stopSource?.();
    stopChanges?.();
    stopSource = null;
    stopChanges = null;
    noticeOwner = null;
    retire();
  }

  async function setActive(next: boolean) {
    if (!connected || next === active) return;
    active = next;
    if (!next) {
      retire(true);
      return;
    }
    await load();
  }

  async function refresh(expected = state) {
    if (expected !== state || !visible() || attempt?.handedOff) return;
    retire();
    await load();
  }

  function isCurrentRead(expected: ContinuityRead): boolean {
    return visible() && state.phase === 'ready' && state.read === expected;
  }

  function preview(expected: ContinuityRead | null) {
    if (!expected || !isCurrentRead(expected) || !sameContinuityEvidence(expected, expected)) return;
    const index = makeContinuityIndex(expected);
    if (index) publish({ ...state, index, message: null });
  }

  function closePreview(expected: ContinuityIndex) {
    if (visible() && state.phase === 'ready' && state.index === expected) publish({ ...state, index: null, message: null });
  }

  async function exportIndex(index: ContinuityIndex) {
    const read = state.read;
    if (!read || !noticeOwner || !isCurrentRead(read) || attempt || state.index !== index) return;
    const token = epoch;
    const operation: Attempt = { abort: new AbortController(), artifact: null, handedOff: false, noticeOwner };
    attempt = operation;
    let error: string | null = null;
    let dispatchReady = false;
    const guard = () => {
      assertCurrent(token);
      if (attempt !== operation || !sameContinuityEvidence(read, read)) throw new ContinuityRetired();
    };
    const authorize = async () => {
      guard();
      const fresh = await source.read(folder, guard);
      guard();
      if (!sameContinuityEvidence(read, fresh)) throw new ContinuityRetired();
    };
    publish({ ...state, phase: 'exporting', error: null, message: null });
    try {
      await authorize();
      const assets = await transport.assets();
      guard();
      operation.artifact = await transport.prepare(
        continuityIndexHtml(index, assets), CONTINUITY_INDEX_FILENAME, guard, authorize, operation.abort.signal,
      );
      guard();
      const guardShare = () => {
        if (operation.handedOff) return;
        guard();
        operation.handedOff = dispatchReady;
      };
      await operation.artifact.share(guardShare, authorize, () => {
        guard();
        dispatchReady = true;
        // The final guard and platform call run before subscribers are notified.
        queueMicrotask(() => {
          if (operation.handedOff && attempt === operation && token === epoch) publish({ ...state, phase: 'sharing' });
        });
      });
    } catch (failure) {
      error = failure instanceof ContinuityRetired ? CHANGED
        : failure instanceof Error && failure.message === MAINTENANCE_EXPORT_CLEANUP ? MAINTENANCE_EXPORT_CLEANUP : EXPORT_FAILED;
    } finally {
      error = dispose(operation) ?? error;
      operation.abort.abort();
      if (attempt !== operation) {
        if (error === MAINTENANCE_EXPORT_CLEANUP) reportLateCleanup(operation);
      } else {
        attempt = null;
        const message = operation.handedOff && !error ? RETURNED : null;
        if (token === epoch && visible()) {
          if (message) publish({ phase: 'ready', read, index, error: null, message });
          else {
            epoch++;
            publish(empty(error));
          }
        } else if (operation.handedOff && connected) {
          // A late deletion failure stays pending until this owner's recovery displays it.
          if (!ownsNotice(operation)) recovery = null;
          else if (recovery?.error !== MAINTENANCE_EXPORT_CLEANUP) recovery = { error, message };
          if (visible()) await load();
        } else if (token === epoch) {
          epoch++;
          publish(empty());
        }
      }
    }
  }

  return {
    snapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    connect, disconnect, setActive, refresh, isCurrentRead, preview, closePreview, export: exportIndex,
  };
}
