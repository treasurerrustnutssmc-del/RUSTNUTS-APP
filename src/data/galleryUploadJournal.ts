import { GALLERY_UPLOAD_LIMITS as limits, advanceGalleryBatchRecord, advanceGalleryDeletionRecord,
  createGalleryBatchRecord, createGalleryDeletionRecord, createGalleryUploadNamespace,
  decodeGalleryUploadRecord, encodeGalleryUploadRecord, galleryUploadNamespaceKey, recoverGalleryUploadJournal,
  validateGalleryUploadPlan, type GalleryBatchRecord, type GalleryDeletionRecord, type GalleryUploadJournalPort,
  type GalleryUploadNamespace, type GalleryUploadReadResult, type GalleryUploadRecord } from '../domain/galleryUploadJournal';
import { createGalleryUploadFiles, disposeGalleryBodies, galleryDiskAdmission, galleryLocalId, verifyGalleryBody,
  type GalleryLocalScope, type GalleryUploadCoordinator, type GalleryUploadDisk, type GalleryUploadPreparation } from './galleryUploadFiles';

type Lifetime = { epoch: number; blocked: boolean };
type Installation = { tail: Promise<unknown>; owners: Map<string, Lifetime> };
// Only ordering/lifetime state lives here. Every recovery/current-generation decision reads disk.
const installations = new Map<string, Installation>();
const identity = (namespace: GalleryUploadNamespace) => {
  const n = createGalleryUploadNamespace(namespace.project, namespace.ownerId);
  if (namespace.mode !== 'live' || n.project !== namespace.project) throw Error('Invalid gallery upload namespace.');
  return JSON.stringify([namespace.project, namespace.mode, namespace.ownerId]);
};
const TEMP = /^tmp-[0-9a-f-]{36}\.json$/;
const COMMITTED = /^([bad])-(\d{10})-([0-9a-f-]{36})\.json$/;
type History = { result: GalleryUploadReadResult; names: string[]; deletion: GalleryDeletionRecord | undefined };

export function createGalleryUploadLocalAdapters(disk: GalleryUploadDisk, preparation: GalleryUploadPreparation) {
  let installation = installations.get(disk.key);
  if (!installation) { installation = { tail: Promise.resolve(), owners: new Map() }; installations.set(disk.key, installation); }
  const shared = installation;
  const lifetime = (namespace: GalleryUploadNamespace) => {
    const key = identity(namespace); let value = shared.owners.get(key);
    if (!value) { value = { epoch: 0, blocked: false }; shared.owners.set(key, value); } return value;
  };
  const retire = (namespace: GalleryUploadNamespace) => { lifetime(namespace).epoch++; };
  const run: GalleryUploadCoordinator['run'] = (namespace, guard, action, restricted = false) => {
    // Capture synchronously, before entering the shared queue (including an A -> out -> A turn).
    let local: Lifetime, epoch: number;
    try { guard(); local = lifetime(namespace); epoch = local.epoch; }
    catch (error) { return Promise.reject(error); }
    const check = () => { guard(); if (local.epoch !== epoch || !restricted && local.blocked) throw Error('This upload operation was retired after the account changed.'); };
    const io = async <T,>(operation: () => Promise<T>): Promise<T> => { check(); const result = await operation(); check(); return result; };
    const work = shared.tail.catch(() => {}).then(async () => {
      check(); const key = await io(() => galleryUploadNamespaceKey(namespace, text => io(() => disk.digestText(text))));
      return action({ key, check, io });
    });
    shared.tail = work.catch(() => {}); return work;
  };
  const load = async (scope: GalleryLocalScope, namespace: GalleryUploadNamespace): Promise<History> => {
    const names: string[] = []; const batch: string[] = [], anchors: string[] = [], deletion: string[] = [];
    let lastDeletion: GalleryDeletionRecord | undefined;
    const digest = (text: string) => scope.io(() => disk.digestText(text));
    try {
      const entries = await scope.io(() => disk.list(`${scope.key}/journal`));
      const committed = entries.filter(entry => !TEMP.test(entry.name));
      if (committed.length > limits.records || committed.some(entry => entry.directory || !COMMITTED.test(entry.name))) return { result: { kind: 'quarantined', reason: 'Unexpected committed upload history.' }, names, deletion: undefined };
      let totalBytes = 0;
      // Confirmed deletion is authoritative even if an obsolete batch is damaged.
      committed.sort((a, b) => Number(b.name.startsWith('d-')) - Number(a.name.startsWith('d-')) || a.name.localeCompare(b.name));
      for (const entry of committed) {
        if (!entry.name.startsWith('d-') && deletion.length) {
          const state = await recoverGalleryUploadJournal([], deletion, namespace, digest);
          if (state.kind === 'erased' || state.kind === 'deletion-pending' || state.kind === 'quarantined') return { result: state, names: committed.map(e => e.name), deletion: lastDeletion };
        }
        const name = `${scope.key}/journal/${entry.name}`; names.push(entry.name);
        const bytes = await scope.io(() => disk.size(name));
        if (bytes === null || bytes > limits.recordBytes || bytes < 1 || (totalBytes += bytes) > limits.journalBytes) return { result: { kind: 'quarantined', reason: 'Saved upload history exceeds its bounds.' }, names, deletion: lastDeletion };
        const raw = await scope.io(() => disk.readText(name, limits.recordBytes));
        const decoded = await decodeGalleryUploadRecord(raw, namespace, digest), match = COMMITTED.exec(entry.name)!;
        if (decoded.kind !== 'valid' || decoded.record.generation !== Number(match[2]) || (match[1] === 'd') !== (decoded.record.kind === 'deletion') ||
          match[1] === 'a' && decoded.record.kind === 'batch' && decoded.record.progress.publication !== 'may-have-started') {
          return { result: { kind: 'quarantined', reason: 'Saved upload history is damaged.' }, names, deletion: lastDeletion };
        }
        if (decoded.record.kind === 'deletion') { deletion.push(raw); lastDeletion = decoded.record; }
        else (match[1] === 'a' ? anchors : batch).push(raw);
      }
      return { result: await recoverGalleryUploadJournal(batch, deletion, namespace, digest, anchors), names, deletion: lastDeletion };
    } catch { scope.check(); return { result: { kind: 'unreadable', message: 'This phone could not read the saved upload. Try again.' }, names, deletion: lastDeletion }; }
  };
  const assertOpen = async (scope: GalleryLocalScope, namespace: GalleryUploadNamespace) => {
    const { result } = await load(scope, namespace);
    if (result.kind === 'erased' || result.kind === 'deletion-pending') { lifetime(namespace).blocked = true; throw Error('This owner has a pending or confirmed account deletion.'); }
    if (result.kind === 'quarantined' || result.kind === 'unreadable') throw Error(result.kind === 'quarantined' ? result.reason : result.message);
  };
  const digestFor = (scope: GalleryLocalScope) => (text: string) => scope.io(() => disk.digestText(text));
  const compact = async (scope: GalleryLocalScope, namespace: GalleryUploadNamespace) => {
    const history = await load(scope, namespace);
    if (history.result.kind === 'unreadable' || history.result.kind === 'quarantined') return;
    const deletionOnly = history.result.kind === 'deletion-pending' || history.result.kind === 'erased';
    for (const isDeletion of [true, false]) {
      if (!isDeletion && deletionOnly) continue; // An unconfirmed intent retains the entire batch.
      const names = history.names.filter(name => name.startsWith('d-') === isDeletion)
        .sort((a, b) => Number(COMMITTED.exec(a)![2]) - Number(COMMITTED.exec(b)![2]));
      // The last committed generation and its predecessor are retained. Removing oldest first
      // leaves a contiguous valid tail even if the process stops during compaction.
      for (const name of names.slice(0, -2)) await scope.io(() => disk.remove(`${scope.key}/journal/${name}`));
    }
  };
  const write = async (scope: GalleryLocalScope, record: GalleryUploadRecord, anchor = false) => {
    const text = await encodeGalleryUploadRecord(record, digestFor(scope));
    await galleryDiskAdmission(disk, scope, text.length * 4);
    const folder = `${scope.key}/journal`; await scope.io(() => disk.mkdir(folder));
    const existing = await scope.io(() => disk.list(folder));
    if (existing.filter(e => !TEMP.test(e.name)).length >= limits.records) throw Error('Saved upload history is full. It must be recovered before continuing.');
    const temporary = `${folder}/tmp-${galleryLocalId(disk.uuid())}.json`;
    const final = `${folder}/${record.kind === 'deletion' ? 'd' : anchor ? 'a' : 'b'}-${String(record.generation).padStart(10, '0')}-${galleryLocalId(disk.uuid())}.json`;
    const verify = async (path: string) => {
      const raw = await scope.io(() => disk.readText(path, limits.recordBytes));
      const read = await decodeGalleryUploadRecord(raw, record.namespace, digestFor(scope));
      if (read.kind !== 'valid' || read.record.checksum !== record.checksum || raw !== text) throw Error('Saved upload readback did not match.');
    };
    await scope.io(() => disk.writeNew(temporary, text)); await verify(temporary);
    await scope.io(() => disk.moveNew(temporary, final)); await verify(final);
    if (existing.filter(e => !TEMP.test(e.name)).length >= 63) {
      try { await compact(scope, record.namespace); } catch { scope.check(); /* Committed save is still valid; retry compaction on the next mutation. */ }
    }
  };
  const currentBatch = async (scope: GalleryLocalScope, record: GalleryBatchRecord) => {
    const history = await load(scope, record.namespace);
    if (!('record' in history.result) || history.result.record.checksum !== record.checksum) throw Error('Saved upload changed. Reopen it before continuing.');
    return history;
  };
  const journal: GalleryUploadJournalPort = {
    retire,
    hydrate(namespace, guard) { return run(namespace, guard, async scope => {
      const { result } = await load(scope, namespace);
      lifetime(namespace).blocked = result.kind === 'deletion-pending' || result.kind === 'erased'; return result;
    }, true); },
    seal(input, guard) {
      const plan = validateGalleryUploadPlan(input);
      return run(plan.namespace, guard, async scope => {
        const history = await load(scope, plan.namespace);
        const old = 'record' in history.result ? history.result.record : undefined;
        const terminal = history.result.kind === 'acknowledged' || history.result.kind === 'discarded' && old?.progress.localCleaned && old.progress.remoteCleaned;
        if (history.result.kind !== 'empty' && !terminal) throw Error('A saved upload or unresolved local record already exists.');
        for (const object of plan.objects) await verifyGalleryBody(disk, scope, plan.batchId, object.body);
        // An acknowledged/fully cleaned terminal result is safe to forget. Remove its newest
        // snapshot last so an interrupted compaction cannot reveal an earlier editable state.
        if (terminal) {
          // Anchors use a different prefix from snapshots. Lexical filename order can
          // punch a hole in the middle of valid history if this cleanup is interrupted.
          const retired = history.names.filter(name => !name.startsWith('d-')).sort((a, b) =>
            Number(COMMITTED.exec(a)![2]) - Number(COMMITTED.exec(b)![2]) || a.localeCompare(b));
          const newest = retired.find(name => Number(COMMITTED.exec(name)![2]) === old!.generation);
          for (const name of [...retired.filter(n => n !== newest), ...(newest ? [newest] : [])]) await scope.io(() => disk.remove(`${scope.key}/journal/${name}`));
        }
        const record = await createGalleryBatchRecord(plan, digestFor(scope)); await write(scope, record); return record;
      });
    },
    checkpoint(record, event, guard) { return run(record.namespace, guard, async scope => {
      await currentBatch(scope, record);
      const next = await advanceGalleryBatchRecord(record, event, digestFor(scope)); await write(scope, next, event.kind === 'dispatch'); return next;
    }); },
    prepareDeletion(namespace, intentId, guard) {
      retire(namespace); lifetime(namespace).blocked = true;
      return run(namespace, guard, async scope => {
        const history = await load(scope, namespace);
        if (history.result.kind === 'unreadable' || history.result.kind === 'quarantined') throw Error('Read saved upload state before preparing account deletion.');
        const record = await createGalleryDeletionRecord(namespace, intentId, digestFor(scope), history.deletion);
        await write(scope, record); return record;
      }, true);
    },
    settleDeletion(record, outcome, guard) {
      if (outcome === 'confirmed') { retire(record.namespace); lifetime(record.namespace).blocked = true; }
      return run(record.namespace, guard, async scope => {
        const history = await load(scope, record.namespace);
        if (history.deletion?.checksum !== record.checksum) throw Error('Account deletion state changed.');
        const next = await advanceGalleryDeletionRecord(record, outcome, digestFor(scope)); await write(scope, next);
        lifetime(record.namespace).blocked = next.outcome !== 'released'; return next;
      }, true);
    },
    async eraseConfirmed(record) {
      if (record.outcome !== 'confirmed') throw Error('Only confirmed account deletion permits local erasure.');
      retire(record.namespace); lifetime(record.namespace).blocked = true;
      return run(record.namespace, () => {}, async scope => {
        const history = await load(scope, record.namespace);
        if (history.result.kind !== 'erased' || history.result.deletion.checksum !== record.checksum) throw Error('Confirmed deletion has not been durably saved.');
        const removeTree = async (folder: string, depth: number): Promise<void> => {
          if (depth > 2) throw Error('Unexpected local upload directory.');
          const entries = await scope.io(() => disk.list(folder));
          if (entries.length > 4096) throw Error('Too many local upload files.');
          for (const entry of entries) {
            if (!/^[a-z0-9][a-z0-9.-]*$/.test(entry.name) || entry.name === '..') throw Error('Unexpected local upload path.');
            if (entry.directory) await removeTree(`${folder}/${entry.name}`, depth + 1);
            else await scope.io(() => disk.remove(`${folder}/${entry.name}`));
          }
        };
        try {
          await removeTree(`${scope.key}/bodies`, 0);
          for (const entry of await scope.io(() => disk.list(`${scope.key}/journal`))) {
            if (entry.directory || !TEMP.test(entry.name) && !COMMITTED.test(entry.name)) throw Error('Unexpected local upload history.');
            if (!entry.name.startsWith('d-')) await scope.io(() => disk.remove(`${scope.key}/journal/${entry.name}`));
          }
          return { kind: 'complete' as const };
        } catch { return { kind: 'pending' as const, message: 'Account deletion succeeded. Some phone files still need cleanup.' }; }
      }, true);
    },
    cleanupLocal(record, guard) { return run(record.namespace, guard, async scope => {
      await currentBatch(scope, record);
      if (!record.progress.discarded && record.progress.publication !== 'confirmed') throw Error('Keep saved media until a confirmed result or discard.');
      const result = await disposeGalleryBodies(disk, scope, record.plan.batchId, record.plan.objects.map(o => o.body));
      if (result.kind === 'pending') return result;
      if (!record.progress.localCleaned) {
        try { await write(scope, await advanceGalleryBatchRecord(record, { kind: 'local-cleaned' }, digestFor(scope))); }
        catch { scope.check(); return { kind: 'pending', message: 'Phone files were removed; saving cleanup status needs another try.' }; }
      }
      return { kind: 'complete' };
    }); },
  };
  return { journal, files: createGalleryUploadFiles(disk, preparation, { run, assertOpen }) };
}
