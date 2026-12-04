import assert from 'node:assert/strict';
import test from 'node:test';
import { AlbumContentChanged, albumDisplayCredit, type AlbumExportContext, type AlbumMediaEvidence } from '../domain/albumExport';
import { buildDemoData } from './demoData';
import { createAlbumExportLocalContent } from './albumExportLocalContent';
import { captureAlbumSource } from './chat/albumExportSource';
import { ALBUM_EXPORT_LIMITS as limits, type AlbumAcquisitionTicket, type AlbumArtifact, type AlbumByteReader,
  type AlbumDemoOriginal, type AlbumExportFiles, type AlbumExportSource } from './albumExportPorts';
import { AlbumDownloadBlocked, AlbumHandoffUnavailable, AlbumTransferFailure } from './albumExportFailures';
import { createAlbumExportController, type AlbumExportClock } from './albumExportController';

function deferred() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

function fakeClock() {
  let now = 0;
  const timers = new Set<{ at: number; run(): void }>();
  const clock: AlbumExportClock = {
    now: () => now,
    isoNow: () => '2026-12-04T00:00:00.000Z',
    schedule(delay, run) {
      const timer = { at: now + delay, run };
      timers.add(timer);
      return () => { timers.delete(timer); };
    },
  };
  return { clock, advance(ms: number, fire = true) {
    now += ms;
    if (fire) for (const timer of [...timers]) if (timer.at <= now && timers.delete(timer)) timer.run();
  } };
}

function media(id: string, timestamp: string): AlbumMediaEvidence {
  return { ref: { kind: 'gallery_media', targetId: id }, group: { createdAt: timestamp, id, gallery: true },
    rideId: 'ride', conversationId: null, messageId: null, position: 0, kind: 'photo', path: 'secret/' + id,
    authorId: 'author', caption: 'Private caption ' + id };
}

function fixture(platform: 'web' | 'native' = 'web') {
  const time = fakeClock();
  const a = media('newest', '2026-12-03T21:00:00.123456Z'), b = media('older', '2026-12-01T00:00:00Z');
  const context: AlbumExportContext = { mode: 'demo', ownerId: 'member', approval: 'approved', memberStatus: 'full',
    rideId: 'ride', rideTitle: 'Private ride', rideStartsAt: '2026-12-01T14:00:00Z', rideChatId: 'chat' };
  const state = { context, credit: 'Private name', owner: true, capture: true, paged: true, available: true,
    revision: 'revision', bytes: 3, sizeDelta: 0, invoked: 0, captures: 0, disposed: 0, discarded: 0,
    closed: 0, aborted: 0, writing: 0, exactInFlight: 0, peakExact: 0, handoffName: '', zipBytes: 0,
    handoffFailure: null as Error | null, onInvoke: () => {}, onFinish: () => {}, onLastWrite: () => {},
    failAt: '', pageRows: undefined as AlbumMediaEvidence[] | undefined, onWrite: () => {} };
  const rows = new Map<string, AlbumMediaEvidence | null>([[a.ref.targetId, a], [b.ref.targetId, b]]);
  const events: string[] = [];
  const signals = new Map<string, AbortSignal>();
  const gates = new Map<string, ReturnType<typeof deferred> & { hit: ReturnType<typeof deferred> }>();
  function pause(event: string) {
    const wait = { ...deferred(), hit: deferred() };
    gates.set(event, wait);
    return wait;
  }
  async function at(event: string, signal?: AbortSignal) {
    events.push(event);
    if (state.failAt === event) { state.failAt = ''; throw new AlbumTransferFailure(); }
    if (signal) signals.set(event, signal);
    const wait = gates.get(event);
    if (wait) { gates.delete(event); wait.hit.release(); await wait.promise; }
  }
  function source(): AlbumExportSource {
    state.captures++;
    const exact = new WeakSet<AlbumMediaEvidence>();
    const inspected = new WeakMap<AlbumDemoOriginal, AlbumMediaEvidence>();
    return {
      guard() { if (!state.capture) throw new AlbumContentChanged(); },
      async readContext(ids, signal) {
        await at('context', signal);
        return { context: { ...state.context }, credits: new Map(ids.map(id => [id, state.credit])) };
      },
      async readPage(before, signal) {
        await at(before ? 'older-page' : 'newest-page', signal);
        return { before, candidates: state.pageRows ?? (!state.paged ? [a, b] : before ? [b] : [a]),
          nextCursor: state.paged && !before ? a.group : null };
      },
      async readExact(ref, signal) {
        state.peakExact = Math.max(state.peakExact, ++state.exactInFlight);
        try {
          await at('exact-' + ref.targetId, signal);
          const stored = rows.get(ref.targetId);
          if (!stored) return null;
          const row = { ...stored };
          exact.add(row);
          return row;
        } finally { state.exactInFlight--; }
      },
      async inspectOriginal(row, signal) {
        assert(exact.has(row), 'inspection must receive the fresh exact result');
        await at('inspect-' + row.ref.targetId, signal);
        const original = { kind: 'demo-bundled' as const, objectId: row.ref.targetId, revision: state.revision,
          bytes: state.bytes, contentType: 'image/jpeg' };
        inspected.set(original, row);
        return original;
      },
      async acquireOriginal(row, original, signal) {
        assert.equal(inspected.get(original as AlbumDemoOriginal), row);
        await at('sign-' + row.ref.targetId, signal);
        return { kind: 'demo-bundled', original, asset: 1 } as AlbumAcquisitionTicket;
      },
    };
  }
  const files: AlbumExportFiles = {
    platform,
    async newSink(owner, signal) {
      await at('sink', signal);
      let written = 0;
      return {
        async write(piece) {
          await at('write', signal);
          written += piece.byteLength;
          state.onWrite();
          if (state.writing === 2) state.onLastWrite();
        },
        async finish(expected) {
          assert.equal(expected, written);
          state.zipBytes = written;
          state.onFinish();
          await at('finish', signal);
          const result: AlbumArtifact = {
            bytes: written + state.sizeDelta,
            async handoff(name, guard, onInvoke) {
              // This records actual dispatch inside the port, after its native preflight.
              if (platform === 'native') await at('native-probe');
              owner(); guard();
              if (state.handoffFailure) throw state.handoffFailure;
              onInvoke(); guard(); state.invoked++; state.handoffName = name;
              state.onInvoke();
              if (platform === 'native') await at('share-sheet');
              return platform === 'native' ? 'share-sheet-closed' : 'download-requested';
            },
            async dispose() { state.disposed++; },
          };
          return result;
        },
        async dispose() { state.discarded++; },
      };
    },
    async openBytes(ticket, guard, signal) {
      await at('open-' + ticket.original.objectId, signal);
      state.writing++;
      let remaining = ticket.original.bytes;
      const jpeg = new Uint8Array(Math.min(limits.pieceBytes, remaining));
      jpeg.set([255, 216, 255]);
      const reader: AlbumByteReader = {
        original: ticket.original, expectedBytes: ticket.original.bytes, contentType: 'image/jpeg',
        async read() {
          await at('read-' + ticket.original.objectId, signal); guard();
          if (!remaining) return null;
          const piece = jpeg.subarray(0, remaining);
          remaining -= piece.length;
          return piece;
        },
        abort() { state.aborted++; },
        async close() { state.closed++; await at('close', signal); },
      };
      return reader;
    },
    async canHandoff(guard, signal) { await at('available', signal); guard(); return state.available; },
  };
  const controller = createAlbumExportController({ source, files, clock: time.clock, current: () => state.owner });
  const snap = controller.snapshot;
  async function preview(singlePage = true) {
    state.paged = !singlePage;
    await controller.discover(snap());
    const result = snap();
    assert.equal(result.phase, 'preview');
    return result;
  }
  async function ready() {
    await preview();
    await controller.prepare(snap(), 'full-captured');
    const result = snap(); assert.equal(result.phase, 'ready'); return result;
  }
  return { state, rows, a, b, time, events, signals, pause, controller, snap, preview, ready };
}

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

test('Full requires a terminal eligible capture; selection is explicit, ordered and metadata-only on open', async () => {
  const f = fixture();
  const first = await f.preview(false);
  assert.equal(first.fullCount, 1); assert.equal(first.terminal, false);
  await f.controller.prepare(first, 'full-captured'); assert.equal(f.snap(), first);
  f.controller.choose(first); const choose = f.snap();
  assert.equal(choose.phase, 'preview'); assert.equal(choose.selected.length, 0);
  await f.controller.prepare(choose, 'selected'); assert.equal(f.snap(), choose);
  f.controller.toggle(choose, choose.page[0].key);
  const newer = f.snap(); await f.controller.older(newer); await f.controller.older(newer);
  const older = f.snap(); assert.equal(older.phase, 'preview'); assert.equal(older.terminal, true);
  f.controller.toggle(older, older.page[0].key);
  const both = f.snap(); assert.equal(both.phase, 'preview'); assert.deepEqual(both.selected.map(x => x.caption),
    ['Private caption newest', 'Private caption older']);
  assert.equal(f.events.filter(x => x === 'older-page').length, 1);
  assert.equal(f.state.captures, 1); assert.equal(f.state.writing, 0); assert(!f.events.includes('sink'));
  const progress: [number, number][] = [];
  const unsubscribe = f.controller.subscribe(() => {
    const s = f.snap(); if (s.phase === 'preparing') progress.push([s.completedFiles, s.observedMediaBytes]);
  });
  const packing = f.controller.prepare(both, 'selected'); await f.controller.prepare(both, 'selected'); await packing;
  unsubscribe(); const packed = f.snap();
  assert.equal(packed.phase, 'ready'); assert.equal(packed.scope, 'selected'); assert.equal(packed.count, 2);
  assert.equal(packed.zipBytes, f.state.zipBytes); assert.deepEqual(progress.at(-1), [2, 6]);
  assert(progress.some(([completed, bytes]) => completed === 0 && bytes === 3));
  assert.equal(f.events.filter(x => x === 'sign-newest').length, 1);
  for (const id of ['newest', 'older']) assert.equal(f.events.filter(x => x === 'inspect-' + id).length, 2);
  const transfer = f.controller.handoff(packed); assert.equal(f.state.invoked, 1, 'web dispatch inside the gesture');
  await f.controller.handoff(packed); await transfer;
  assert.equal(f.state.handoffName, 'ride-album-2026-12-02.zip'); assert.equal(f.state.disposed, 1);
  assert.deepEqual(f.snap(), { phase: 'handed-off', result: 'download-requested' });
});

for (const change of ['first missing', 'caption', 'post instant', 'path', 'object revision', 'credit', 'member status',
  'ride date', 'ride title', 'chat mapping'] as const) {
  test('final sweep discards the entire closed artifact after changed ' + change, async () => {
    const f = fixture(); await f.preview();
    f.state.onLastWrite = () => {
      switch (change) {
        case 'first missing': f.rows.set('newest', null); break;
        case 'caption': f.rows.set('newest', { ...f.a, caption: 'changed' }); break;
        case 'post instant': f.rows.set('newest', { ...f.a, group: { ...f.a.group, createdAt: '2026-12-03T21:00:00.123455Z' } }); break;
        case 'path': f.rows.set('newest', { ...f.a, path: 'changed' }); break;
        case 'object revision': f.state.revision = 'changed'; break;
        case 'credit': f.state.credit = 'changed'; break;
        case 'member status': f.state.context = { ...f.state.context, memberStatus: 'nomad' }; break;
        case 'ride date': f.state.context = { ...f.state.context, rideStartsAt: '2026-12-02T14:00:00Z' }; break;
        case 'ride title': f.state.context = { ...f.state.context, rideTitle: 'changed' }; break;
        case 'chat mapping': f.state.context = { ...f.state.context, rideChatId: null }; break;
      }
    };
    await f.controller.prepare(f.snap(), 'full-captured');
    assert.deepEqual(f.snap(), { phase: 'unavailable' }); assert.equal(f.state.invoked, 0);
    assert.equal(f.state.closed, 2); assert.equal(f.state.disposed, 1);
  });
}

for (const boundary of ['newest-page', 'sink', 'sign-newest', 'open-newest', 'read-newest', 'write', 'finish', 'final-exact'] as const) {
  test('cancel releases work at ' + boundary + ' even when the old port settles after a new preview', async () => {
    const f = fixture(); f.state.paged = false;
    const gate = boundary === 'final-exact' ? deferred() : f.pause(boundary);
    let finalGate: ReturnType<typeof f.pause> | undefined;
    if (boundary === 'final-exact') f.state.onFinish = () => { finalGate = f.pause('exact-newest'); gate.release(); };
    if (boundary !== 'newest-page') await f.preview();
    const action = boundary === 'newest-page' ? f.controller.discover(f.snap()) : f.controller.prepare(f.snap(), 'full-captured');
    if ('hit' in gate) await (gate as ReturnType<typeof f.pause>).hit.promise;
    else { await gate.promise; await finalGate!.hit.promise; }
    const signal = f.signals.get(boundary === 'final-exact' ? 'exact-newest' : boundary)!;
    const old = f.snap(); f.controller.cancel(old); f.controller.cancel(old);
    assert.equal(signal.aborted, true);
    const cancelled = f.snap(); assert.equal(cancelled.phase, 'cancelled');
    await f.controller.discover(cancelled);
    const replacement = f.snap(); assert.equal(replacement.phase, 'preview');
    (finalGate ?? gate).release(); await action; await tick();
    assert.equal(f.snap(), replacement); assert.equal(f.state.invoked, 0);
    if (['read-newest', 'write', 'open-newest'].includes(boundary)) assert.equal(f.state.closed, 1);
    if (['finish', 'final-exact'].includes(boundary)) assert.equal(f.state.disposed, 1);
    if (boundary === 'sink') assert.equal(f.state.discarded, 1);
  });
}

test('deadlines use elapsed time even when the timer queue has not run', async () => {
  const f = fixture(); const page = f.pause('newest-page');
  const discovering = f.controller.discover(f.snap()); await page.hit.promise;
  f.time.advance(limits.pageMs, false); page.release(); await discovering;
  assert.equal(f.snap().phase, 'retryable'); assert(!f.events.includes('exact-newest'));
  await f.controller.retry(f.snap()); assert.equal(f.snap().phase, 'preview');
});

test('stalled bytes abort promptly and release a pending reader without publishing late progress', async () => {
  const f = fixture(); await f.preview();
  const read = f.pause('read-newest'), packing = f.controller.prepare(f.snap(), 'full-captured');
  await read.hit.promise; f.time.advance(limits.stalledMs); await tick();
  const failed = f.snap(); assert.equal(failed.phase, 'retryable');
  assert(f.signals.get('read-newest')!.aborted); assert.equal(f.state.closed, 1);
  read.release(); await packing; assert.equal(f.snap(), failed); assert.equal(f.state.invoked, 0);
});

test('first final exact read crossing 90 seconds cannot mint an admission or hand off', async () => {
  const f = fixture(); await f.preview();
  const begun = deferred(); let first!: ReturnType<typeof f.pause>;
  f.state.onFinish = () => { first = f.pause('exact-newest'); begun.release(); };
  const job = f.controller.prepare(f.snap(), 'full-captured'); await begun.promise; await first.hit.promise;
  f.time.advance(limits.sweepMs, false); first.release(); await job;
  assert.equal(f.snap().phase, 'retryable'); assert.equal(f.state.disposed, 1); assert.equal(f.state.invoked, 0);
});

test('recheck mints a separately tapped admission bounded by both ends of the sweep; idle releases it', async () => {
  const f = fixture(); const ready = await f.ready();
  f.time.advance(limits.admissionMs, false); await f.controller.handoff(ready);
  const expired = f.snap(); assert.equal(expired.phase, 'expired'); assert.equal(f.state.invoked, 0);
  const exact = f.pause('exact-newest');
  const checking = f.controller.recheck(expired); await exact.hit.promise;
  f.time.advance(limits.sweepMs - 5, false); exact.release(); await checking;
  const fresh = f.snap(); assert.equal(fresh.phase, 'ready'); await f.controller.handoff(ready);
  assert.equal(f.snap(), fresh); assert.equal(f.state.invoked, 0);
  f.time.advance(5); assert.equal(f.snap().phase, 'expired');
  await f.controller.recheck(expired); assert.equal(f.snap().phase, 'expired');
  await f.controller.recheck(f.snap()); assert.equal(f.snap().phase, 'ready'); assert.equal(f.state.writing, 2);
  f.time.advance(limits.idleMs); await tick(); assert.equal(f.snap().phase, 'idle-expired');
  assert.equal(f.state.disposed, 1);
});

test('an admission guard is independent of the prior preparation timeout', async () => {
  const f = fixture(); const ready = await f.ready();
  for (let i = 0; i < 11; i++) {
    f.time.advance(60_000); const expired = f.snap(); assert.equal(expired.phase, 'expired');
    await f.controller.recheck(expired); assert.equal(f.snap().phase, 'ready');
  }
  await f.controller.handoff(ready); assert.equal(f.state.invoked, 0);
  await f.controller.handoff(f.snap()); assert.equal(f.state.invoked, 1);
});

for (const scope of ['full-captured', 'selected'] as const) {
  test(scope + ' size recovery returns to newest, exact-checks retained older choices and exposes no private failure labels', async () => {
    const f = fixture(); await f.preview(false); f.controller.choose(f.snap());
    await f.controller.older(f.snap()); const older = f.snap(); assert.equal(older.phase, 'preview');
    f.controller.toggle(older, older.page[0].key);
    f.state.bytes = limits.fileBytes + 1; await f.controller.prepare(f.snap(), scope);
    const failed = f.snap(); assert.equal(failed.phase, 'limited'); assert.equal(failed.observedBytes, limits.fileBytes + 1);
    assert.equal(f.events.filter(x => x.startsWith('sign-')).length, 0);
    assert.doesNotMatch(JSON.stringify(failed), /Private|secret\/|older|newest|author|member/);
    const fresh = f.events.length; f.state.bytes = 3; await f.controller.recoverSelection(failed);
    const recovery = f.snap(); assert.equal(recovery.phase, 'preview'); assert.equal(recovery.choosing, true);
    assert.equal(recovery.page[0].caption, 'Private caption newest');
    assert.deepEqual(recovery.selected.map(x => x.caption), scope === 'selected' ? ['Private caption older'] : []);
    assert.equal(f.events.slice(fresh).includes('exact-older'), scope === 'selected');
    if (scope === 'selected') { f.controller.toggle(recovery, recovery.selected[0].key); }
    await f.controller.older(f.snap()); assert.equal(f.state.captures, 2);
    const browsed = f.snap(); assert.equal(browsed.phase, 'preview'); assert.equal(browsed.selected.length, 0);
  });
}

test('retry rebuilds original Full on a fresh source and failure snapshots carry only safe counts', async () => {
  const f = fixture(); await f.preview(false); await f.controller.older(f.snap());
  f.state.sizeDelta = 1;
  await f.controller.prepare(f.snap(), 'full-captured');
  const failed = f.snap(); assert.equal(failed.phase, 'retryable');
  assert.doesNotMatch(JSON.stringify(failed), /Private|secret\/|older|newest|author|member/);
  assert.equal(f.state.disposed, 1); f.state.sizeDelta = 0;
  await f.controller.retry(failed); const ready = f.snap(); assert.equal(ready.phase, 'ready');
  assert.equal(ready.scope, 'full-captured'); assert.equal(ready.count, 2); assert.equal(f.state.captures, 2);
  assert.equal(f.state.writing, 4);
});

for (const failure of [new AlbumDownloadBlocked(), new AlbumHandoffUnavailable(), new AlbumTransferFailure()]) {
  test('classified handoff failure ' + failure.name + ' cleans the artifact', async () => {
    const f = fixture(); const ready = await f.ready(); f.state.handoffFailure = failure;
    await f.controller.handoff(ready);
    assert.equal(f.snap().phase, failure instanceof AlbumDownloadBlocked ? 'download-blocked' :
      failure instanceof AlbumHandoffUnavailable ? 'handoff-unavailable' : 'retryable');
    assert.equal(f.state.disposed, 1); assert.equal(f.state.invoked, 0);
  });
}

test('native availability refusal is established before Ready', async () => {
  const f = fixture('native'); f.state.available = false; await f.preview();
  await f.controller.prepare(f.snap(), 'full-captured');
  assert.equal(f.snap().phase, 'handoff-unavailable'); assert.equal(f.state.invoked, 0); assert.equal(f.state.disposed, 1);
});

for (const incident of ['foreground loss', 'same-ID replacement', 'late expiry'] as const) {
  test('native suspended before invocation fails on ' + incident, async () => {
    const f = fixture('native'), ready = await f.ready(), probe = f.pause('native-probe');
    const sharing = f.controller.handoff(ready); await probe.hit.promise;
    if (incident === 'foreground loss') f.controller.foregroundLost();
    if (incident === 'same-ID replacement') f.state.owner = false;
    if (incident === 'late expiry') f.time.advance(limits.admissionMs, false);
    probe.release(); await sharing; assert.equal(f.state.invoked, 0);
    assert.equal(f.state.disposed, incident === 'late expiry' ? 0 : 1);
    if (incident === 'late expiry') {
      const expired = f.snap(); assert.equal(expired.phase, 'expired'); await f.controller.recheck(expired);
      await f.controller.handoff(f.snap()); assert.equal(f.state.invoked, 1); assert.equal(f.state.writing, 2);
      return;
    }
    assert(!['ready', 'handed-off', 'handing-off'].includes(f.snap().phase));
  });
}

test('expected native share blur is ignored, unconditional retirement suppresses its eventual resolution', async () => {
  const f = fixture('native'); const ready = await f.ready(), sheet = f.pause('share-sheet');
  let expectedNativeBlur: unknown;
  f.state.onInvoke = () => { expectedNativeBlur = f.controller.foregroundLost(); };
  const sharing = f.controller.handoff(ready); await sheet.hit.promise;
  assert.equal(f.snap().phase, 'handing-off'); assert.equal(f.state.invoked, 1);
  assert.equal(expectedNativeBlur, 'native-share');
  f.controller.retire(); const retired = f.snap(); assert.equal(retired.phase, 'cancelled');
  sheet.release(); await sharing; assert.equal(f.snap(), retired); assert.equal(f.state.disposed, 1);
  await f.controller.discover(retired); assert.equal(f.state.captures, 1);
});

test('a stalled reader close cannot pin the busy UI after the preparation deadline', async () => {
  const f = fixture(); await f.preview();
  const closing = f.pause('close'), packing = f.controller.prepare(f.snap(), 'full-captured');
  await closing.hit.promise; f.time.advance(limits.stalledMs); await tick();
  const phaseWhilePending = f.snap().phase; closing.release(); await packing;
  assert.equal(phaseWhilePending, 'retryable'); assert.equal(f.state.writing, 1);
});

test('a transport failure during fresh retry revalidation still preserves the original Full scope', async () => {
  const f = fixture(); await f.preview(); f.state.sizeDelta = 1;
  await f.controller.prepare(f.snap(), 'full-captured'); f.state.sizeDelta = 0;
  f.state.failAt = 'exact-older'; await f.controller.retry(f.snap()); assert.equal(f.snap().phase, 'retryable');
  await f.controller.retry(f.snap()); const result = f.snap();
  assert.equal(result.phase, 'ready'); assert.equal(result.scope, 'full-captured'); assert.equal(result.count, 2);
});

test('failed recovery lookup retains Selected older refs privately until the next successful explicit retry', async () => {
  const f = fixture(); await f.preview(false); f.controller.choose(f.snap()); await f.controller.older(f.snap());
  const older = f.snap(); assert.equal(older.phase, 'preview'); f.controller.toggle(older, older.page[0].key);
  f.state.bytes = limits.fileBytes + 2; await f.controller.prepare(f.snap(), 'selected');
  f.state.bytes = 3; f.state.failAt = 'context'; await f.controller.recoverSelection(f.snap());
  assert.equal(f.snap().phase, 'retryable'); await f.controller.retry(f.snap());
  const recovered = f.snap(); assert.equal(recovered.phase, 'preview'); assert.equal(recovered.choosing, true);
  assert.equal(recovered.page[0].caption, 'Private caption newest');
  assert.deepEqual(recovered.selected.map(row => row.caption), ['Private caption older']);
});

test('selection recovery cannot redisplay after the retained source or screen owner is revoked', async () => {
  for (const reason of ['capture', 'owner'] as const) {
    const f = fixture(); const preview = await f.preview(); f.controller.choose(preview);
    const choosing = f.snap(); assert.equal(choosing.phase, 'preview'); f.controller.toggle(choosing, choosing.page[0].key);
    f.state.bytes = limits.fileBytes + 1; await f.controller.prepare(f.snap(), 'selected');
    const failed = f.snap(); f.state[reason] = false;
    assert.equal(f.controller.isCurrent(), false); f.controller.invalidateIfChanged();
    assert.deepEqual(f.snap(), { phase: 'unavailable' });
    f.state[reason] = true; await f.controller.recoverSelection(failed); assert.equal(f.state.captures, 1);
    await f.controller.discover(f.snap());
    const refreshed = f.snap(); assert.equal(refreshed.phase, 'preview'); assert.equal(refreshed.selected.length, 0);
  }
});

test('a mounted preview can hide a revoked source immediately during render and clear its private rows in layout', async () => {
  const f = fixture(); const preview = await f.preview(); f.state.capture = false;
  let emissions = 0;
  const unsubscribe = f.controller.subscribe(() => { emissions++; });
  assert.equal(f.controller.isCurrent(), false); assert.equal(f.snap(), preview); assert.equal(emissions, 0);
  f.controller.invalidateIfChanged(); assert.deepEqual(f.snap(), { phase: 'unavailable' });
  const invalid = f.snap(); f.controller.invalidateIfChanged(); assert.equal(f.snap(), invalid);
  assert.equal(emissions, 1); assert.equal(f.state.captures, 1); unsubscribe();
});

test('progress cannot extend the total preparation deadline', async () => {
  const f = fixture();
  f.state.pageRows = Array.from({ length: 12 }, (_, i) => media('file-' + i, '2026-12-01T00:00:00Z'));
  for (const row of f.state.pageRows) f.rows.set(row.ref.targetId, row);
  await f.preview();
  f.state.onWrite = () => f.time.advance(limits.stalledMs - 1, false);
  await f.controller.prepare(f.snap(), 'full-captured');
  assert.equal(f.snap().phase, 'retryable'); assert.equal(f.state.invoked, 0);
});

test('discovery concurrency is bounded and exact-null contributes no row or Full count', async () => {
  const f = fixture();
  const rows = Array.from({ length: 12 }, (_, i) => media('gallery-' + i, '2026-12-03T21:00:00Z'));
  for (const row of rows.slice(0, 11)) f.rows.set(row.ref.targetId, row);
  f.state.pageRows = rows;
  const preview = await f.preview();
  assert.equal(preview.fullCount, 11); assert.equal(preview.page.length, 11);
  assert(f.state.peakExact >= 1 && f.state.peakExact <= 4);
});

test('remaining media size is admitted before the third item can be signed or transferred', async () => {
  const f = fixture(), c = media('oldest', '2026-11-01T00:00:00Z');
  f.rows.set('oldest', c); f.state.pageRows = [f.a, f.b, c];
  f.state.bytes = 49 * 1024 * 1024;
  await f.preview(); await f.controller.prepare(f.snap(), 'full-captured');
  const limited = f.snap(); assert.equal(limited.phase, 'limited');
  assert.equal(limited.kind, 'media'); assert.equal(limited.observedMediaBytes, 98 * 1024 * 1024);
  assert.equal(limited.observedBytes, 147 * 1024 * 1024); assert.equal(f.state.writing, 2);
  assert(!f.events.includes('sign-oldest')); assert.equal(f.state.discarded, 1); assert.equal(f.state.disposed, 0);
});

test('the last explicit recheck tap starts the two-minute inactivity budget even if its sweep is slow', async () => {
  const f = fixture(); await f.ready(); f.time.advance(limits.admissionMs);
  const first = f.pause('exact-newest');
  const checking = f.controller.recheck(f.snap()); await first.hit.promise;
  f.time.advance(80_000, false); first.release(); await checking; assert.equal(f.snap().phase, 'ready');
  f.time.advance(40_000); await tick();
  assert.equal(f.snap().phase, 'idle-expired'); assert.equal(f.state.disposed, 1);
});

test('a capture-bound Refresh between render and layout cannot silently replace a revoked source', async () => {
  const f = fixture(); const preview = await f.preview(); f.state.capture = false;
  assert.equal(f.controller.isCurrent(), false); await f.controller.discover(preview);
  assert.equal(f.state.captures, 1); assert.deepEqual(f.snap(), { phase: 'unavailable' });
  f.state.capture = true; await f.controller.discover(preview); assert.equal(f.state.captures, 1);
  await f.controller.discover(f.snap()); assert.equal(f.state.captures, 2); assert.equal(f.snap().phase, 'preview');
});

test('expiry during a synchronous handoff notification preserves the same ZIP for another admitted gesture', async () => {
  const f = fixture(), ready = await f.ready();
  const stop = f.controller.subscribe(() => {
    if (f.snap().phase === 'handing-off') f.time.advance(limits.admissionMs, false);
  });
  await f.controller.handoff(ready); stop();
  const expired = f.snap(); assert.equal(expired.phase, 'expired');
  assert.equal(f.state.disposed, 0); assert.equal(f.state.invoked, 0);
  await f.controller.recheck(expired); assert.equal(f.state.invoked, 0);
  await f.controller.handoff(f.snap()); assert.equal(f.state.invoked, 1); assert.equal(f.state.writing, 2);
});

// The controller, source capture, accepted-directory observer and ZIP writer all run their production paths.
function pagedCredits(sizes: readonly number[]) {
  const seed = buildDemoData(new Date('2026-12-04T00:00:00Z'));
  const ride = { ...seed.rides[0], id: 'ride', title: 'Ride', startsAt: '2026-12-01T00:00:00Z' };
  const members = Array.from({ length: sizes.reduce((sum, size) => sum + size, 0) }, (_, i) => ({
    ...seed.members[0], id: 'author-' + i, approval: 'approved' as const, roadName: 'Credit ' + i,
  }));
  let currentMembers = members;
  const observer = createAlbumExportLocalContent({ rides: [ride], members });
  const raw = members.map((member, i) => {
    const id = 'file-' + i, created_at = new Date(Date.parse('2026-12-04T00:00:00Z') - i * 1000).toISOString();
    return { gallery: true, id, created_at, cursor: { id, created_at, gallery: true }, ride_id: ride.id,
      author_id: member.id, caption: 'Caption ' + i, message_id: null, conversation_id: null,
      position: 0, kind: 'photo', path: 'fixture/' + id };
  });
  let offset = 0;
  const pages = sizes.map(size => { const rows = raw.slice(offset, offset + size); offset += size; return rows; });
  const unavailable = new Set<string>(), lookups: number[] = [];
  const state = { pages: 0, transfers: 0, tooBig: false, duringDirectoryRead: () => {} };
  const controller = createAlbumExportController({ current: () => true, clock: fakeClock().clock, source() {
    const facts = observer.capture(ride.id);
    return captureAlbumSource({ mode: 'demo', ownerId: 'member', rideId: ride.id, guard: facts.guard, localCredits: facts,
      async context(ids) {
        lookups.push(ids.length);
        state.duringDirectoryRead();
        return { context: { mode: 'demo', ownerId: 'member', approval: 'approved', memberStatus: 'full',
          rideId: ride.id, rideTitle: ride.title, rideStartsAt: ride.startsAt, rideChatId: null },
          credits: new Map(currentMembers.filter(member => ids.includes(member.id)).map(member => [member.id, albumDisplayCredit(member)])) };
      },
      async page(_ctx, before) {
        state.pages++;
        const index = before ? pages.findIndex(page => page.at(-1)?.id === before.id) + 1 : 0;
        const items = pages[index]; return { items, total: null, next_cursor: index < pages.length - 1 ? items.at(-1)!.cursor : null };
      },
      async exact(_ctx, ref) { return unavailable.has(ref.targetId) ? null : raw.find(row => row.id === ref.targetId); },
      async inspect(row) {
        return { kind: 'demo-bundled', objectId: row.ref.targetId, revision: '1', bytes: state.tooBig ? limits.fileBytes + 1 : 3,
          contentType: 'image/jpeg' };
      },
      async acquire(_row, original) {
        return { kind: 'demo-bundled', asset: 1, original } as AlbumAcquisitionTicket;
      },
    });
  }, files: { platform: 'web', async canHandoff() { return true; },
    async newSink() { return { async write() {}, async dispose() {}, async finish(bytes) {
      return { bytes, async dispose() {}, async handoff() { return 'download-requested'; } };
    } }; },
    async openBytes(ticket) {
      state.transfers++; let read = false;
      return { original: ticket.original, contentType: 'image/jpeg', expectedBytes: 3, abort() {}, async close() {},
        async read() { if (read) return null; read = true; return Uint8Array.of(255, 216, 255); } };
    },
  } });
  const snap = controller.snapshot;
  function preview() { const view = snap(); assert.equal(view.phase, 'preview'); return view; }
  function rename(index: number, roadName: string) {
    currentMembers = currentMembers.map((member, i) => i === index ? { ...member, roadName } : member);
    observer.publish({ rides: [ride], members: currentMembers });
  }
  return { controller, snap, preview, state, lookups, rename, unavailable };
}

for (const change of ['rename', 'restoration', 'retained Full', 'ineligible page'] as const) {
  test('accepted off-page credit ' + change + ' retires the real controller and source capture', async () => {
    const f = pagedCredits([1, 1]);
    if (change === 'ineligible page') f.unavailable.add('file-1');
    await f.controller.discover(f.snap());
    if (change !== 'retained Full') {
      f.controller.choose(f.snap()); const first = f.preview(); f.controller.toggle(first, first.page[0].key);
    }
    await f.controller.older(f.snap()); const older = f.preview();
    if (change === 'ineligible page') assert.equal(older.page.length, 0);
    if (change !== 'retained Full') assert.equal(older.selected[0].credit, 'Credit 0');
    f.rename(0, 'Changed');
    if (change === 'restoration') f.rename(0, 'Credit 0');
    assert.equal(f.controller.isCurrent(), false);
    await f.controller.prepare(older, change === 'retained Full' ? 'full-captured' : 'selected');
    assert.deepEqual(f.snap(), { phase: 'unavailable' }); assert.equal(f.state.transfers, 0);
  });
}

test('Selected size recovery guards the revalidated older credit while displaying the newest page', async () => {
  const f = pagedCredits([1, 1]); await f.controller.discover(f.snap()); f.controller.choose(f.snap());
  await f.controller.older(f.snap()); const older = f.preview(); f.controller.toggle(older, older.page[0].key);
  f.state.tooBig = true; await f.controller.prepare(f.snap(), 'selected'); assert.equal(f.snap().phase, 'limited');
  await f.controller.recoverSelection(f.snap()); const recovered = f.preview();
  assert.equal(recovered.selected[0].credit, 'Credit 1'); assert.equal(recovered.page[0].credit, 'Credit 0');
  f.rename(1, 'Changed'); f.rename(1, 'Credit 1');
  assert.equal(f.controller.isCurrent(), false); f.controller.invalidateIfChanged();
  assert.deepEqual(f.snap(), { phase: 'unavailable' }); assert.equal(f.state.transfers, 0);
});

test('an off-page selection stays guarded during the next directory lookup and after Full overflows', async () => {
  for (const duringLookup of [true, false]) {
    const f = pagedCredits([60, 60, 60]); await f.controller.discover(f.snap()); f.controller.choose(f.snap());
    const first = f.preview(); f.controller.toggle(first, first.page[0].key); await f.controller.older(f.snap());
    const changeAndRestore = () => { f.rename(0, 'Changed while paging'); f.rename(0, 'Credit 0'); };
    if (duringLookup) f.state.duringDirectoryRead = changeAndRestore;
    await f.controller.older(f.snap());
    if (!duringLookup) {
      assert.equal(f.preview().fullCount, null); changeAndRestore();
      assert.equal(f.controller.isCurrent(), false); f.controller.invalidateIfChanged();
    }
    assert.deepEqual(f.snap(), { phase: 'unavailable' }); assert.equal(f.state.transfers, 0);
  }
});

test('overflow drops old unselected watches, removal releases the last retained credit, and older pages still prepare', async () => {
  const f = pagedCredits([60, 60, 60, 60, 60, 60, 60]);
  await f.controller.discover(f.snap()); f.controller.choose(f.snap());
  const first = f.preview(); f.controller.toggle(first, first.page[0].key);
  await f.controller.older(f.snap()); await f.controller.older(f.snap());
  const over = f.preview(); assert.equal(over.fullCount, null); assert.equal(over.selected.length, 1);
  f.rename(1, 'Dropped credit'); assert.equal(f.controller.isCurrent(), true);
  f.controller.toggle(over, over.selected[0].key); f.rename(0, 'Removed credit'); assert.equal(f.controller.isCurrent(), true);
  for (let page = 3; page < 7; page++) {
    await f.controller.older(f.snap()); assert.equal(f.state.pages, page + 1);
    f.rename((page - 1) * 60, 'Previously visible'); assert.equal(f.controller.isCurrent(), true);
  }
  const last = f.preview(); assert.equal(last.terminal, true); f.controller.toggle(last, last.page[0].key);
  await f.controller.prepare(f.snap(), 'selected');
  assert.equal(f.snap().phase, 'ready'); assert.equal(f.state.transfers, 1); assert(Math.max(...f.lookups) <= 120);
});

for (const index of [0, 239]) {
  test('recovery protects 120 newer Full credits and 120 disjoint older Selected credits, including author ' + index, async () => {
    const f = pagedCredits([60, 60, 60, 60]); await f.controller.discover(f.snap()); f.controller.choose(f.snap());
    await f.controller.older(f.snap()); await f.controller.older(f.snap());
    for (const row of f.preview().page) f.controller.toggle(f.snap(), row.key);
    await f.controller.older(f.snap());
    for (const row of f.preview().page) f.controller.toggle(f.snap(), row.key);
    f.state.tooBig = true; await f.controller.prepare(f.snap(), 'selected');
    assert.equal(f.snap().phase, 'limited'); await f.controller.recoverSelection(f.snap()); await f.controller.older(f.snap());
    const before = f.preview(); assert.equal(before.selected.length, 120); assert.equal(before.fullCount, 120);
    assert.equal(f.controller.isCurrent(), true); assert.equal(f.state.pages, 6); assert(Math.max(...f.lookups) <= 120);
    f.rename(index, 'Changed credit'); f.rename(index, 'Credit ' + index);
    assert.equal(f.controller.isCurrent(), false); f.controller.invalidateIfChanged();
    assert.deepEqual(f.snap(), { phase: 'unavailable' }); assert.equal(f.state.transfers, 0);
  });
}
