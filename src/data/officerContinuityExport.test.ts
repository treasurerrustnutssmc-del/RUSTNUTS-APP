import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createMaintenanceExportBrowserTransport } from './maintenanceExportBrowserTransport';
import { createMaintenanceExportNativeTransport, type MaintenanceExportNativeIO } from './maintenanceExportNativeTransport';
import { createDemoOfficerContinuityReader, createOfficerContinuityReader } from './officerContinuitySource';
import { buildDemoData } from './demoData';
import { createDemoGuestPassSource } from './demoGuestPassSource';
import { createDemoHomeSafeLifetime } from './homeSafeLifetime';
import { MAINTENANCE_EXPORT_CLEANUP } from '../domain/maintenanceExport';
import type { MaintenanceExportTransport } from './maintenanceExportController';
import type { ContinuityAllowed } from '../domain/officerContinuity';
import type { Position } from '../domain/types';

const stamp = '2026-12-04T02:00:00Z';
const folder = { chapterId: 'w', role: 'secretary' } as const;
const digest = async (s: string) => createHash('sha256').update(s).digest('base64');
const assets = { logoSrc: null, fontSrc: null };
const pause = () => {
  let resolve!: () => void;
  const waiting = new Promise<void>(done => { resolve = done; });
  return { waiting, resolve };
};

function harness(ports: Partial<MaintenanceExportNativeIO> = {}, beforeOpen?: () => Promise<void>) {
  const handoffs: string[] = [], removed: string[] = [], html: string[] = [];
  const listeners = new Set<() => void>();
  let member = { id: 'actor', chapterId: 'w', approval: 'approved' as const, status: 'full' as const };
  const positions: Position[] = [{ id: 'seat', chapterId: 'w', role: 'secretary', memberId: 'actor', startedOn: '2025-01-01', endedOn: null }];
  let fileName = 'Private prior file.pdf', failFiles = false, uncertainRoles = false, lost = false;
  const signal = () => listeners.forEach(fn => fn());
  const source = createOfficerContinuityReader({
    dataset: 'demo', now: () => stamp, digest,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    open: async () => {
      await beforeOpen?.();
      return {
        authority: async () => ({
          member: lost ? null : member, chapter: { id: 'w', name: 'West' },
          positions: uncertainRoles ? [...positions, {
            ...positions[0], id: 'unconfirmed', chapterId: 'other', actingUntil: '2026-12-04',
          }] : positions, day: {},
        }),
        files: async () => {
          if (failFiles) throw new Error('https://private.example/SECRET');
          return [{ ...folder, id: 'private-file-id', name: fileName, addedAt: stamp }];
        },
        actions: async () => [],
        names: async ids => new Map(ids.map(id => [id, { fullName: 'Private holder', roadName: null }])),
      };
    },
  });
  const transport = createMaintenanceExportNativeTransport({
    assets: async () => assets, available: async () => true,
    print: async value => { html.push(value); return 'generated'; },
    rename: async (_uri, name) => { assert.equal(name, 'Officer-handover-index.pdf'); return 'renamed'; },
    share: async uri => { handoffs.push(uri); },
    remove: uri => removed.push(uri),
    ...ports,
  });
  return {
    source, transport, handoffs, removed, html, signal,
    rename: (name: string) => { fileName = name; },
    lose: (value: boolean) => { lost = value; },
    fail: (value: boolean) => { failFiles = value; },
    uncertain: () => { uncertainRoles = true; member = { ...member }; },
  };
}

async function opened(h: ReturnType<typeof harness>, transport: MaintenanceExportTransport = h.transport) {
  const { createOfficerContinuityExport } = await import('./officerContinuityExport');
  const controller = createOfficerContinuityExport({ source: h.source, folder, transport, current: () => true });
  controller.connect();
  await controller.setActive(true);
  const read = controller.snapshot().read;
  assert.equal(read?.kind, 'allowed');
  assert.equal(controller.snapshot().index, null);
  controller.preview(read);
  const index = controller.snapshot().index;
  assert.ok(index);
  return { controller, index, read };
}

test('one deliberate export emits one handoff despite simultaneous taps and never confirms a save', async () => {
  const h = harness();
  const { controller, index } = await opened(h);
  await Promise.all([controller.export(index), controller.export(index)]);
  assert.deepEqual(h.handoffs, ['renamed']);
  assert.deepEqual(h.removed, ['generated', 'renamed']);
  assert.equal(h.html.length, 1);
  assert.doesNotMatch(h.html[0], /Private|private-file-id/);
  assert.equal(controller.snapshot().message, 'Check the destination you chose for your copy.');
});

for (const stage of ['assets', 'print', 'rename', 'available'] as const) {
  test('same-timestamp content or scope changes at ' + stage + ' retire the preview and dispose each created artifact', async () => {
    const entered = pause(), release = pause();
    const wait = async () => { entered.resolve(); await release.waiting; };
    let availability = 0;
    const h = harness(stage === 'assets' ? { assets: async () => { await wait(); return assets; } }
      : stage === 'print' ? { print: async () => { await wait(); return 'generated'; } }
      : stage === 'rename' ? { rename: async () => { await wait(); return 'renamed'; } }
      : { available: async () => { if (++availability === 2) await wait(); return true; } });
    const { controller, index, read } = await opened(h);
    const attempt = controller.export(index);
    await entered.waiting;
    if (stage === 'available') h.lose(true);
    else h.rename('Private altered file.pdf');
    release.resolve();
    await attempt;
    assert.deepEqual(h.handoffs, []);
    assert.equal(controller.snapshot().index, null);
    assert.equal(controller.snapshot().read, null);
    controller.preview(read);
    assert.equal(controller.snapshot().index, null);
    const expected = stage === 'assets' ? [] : ['generated', 'renamed'];
    assert.deepEqual(h.removed, expected);
  });
}

test('a previously qualified capture cannot revive after a partial source failure then recovery', async () => {
  const h = harness();
  const { controller, index } = await opened(h);
  h.fail(true);
  const partial = await h.source.read(folder, () => {});
  assert.equal((partial as ContinuityAllowed).files.kind, 'unavailable');
  h.fail(false);
  await controller.export(index);
  assert.deepEqual(h.handoffs, []);
  assert.equal(controller.snapshot().read, null);
});

test('four checked/allowed results cannot substitute for uncertain effective viewer roles', async () => {
  const h = harness();
  h.uncertain();
  const { createOfficerContinuityExport } = await import('./officerContinuityExport');
  const controller = createOfficerContinuityExport({ source: h.source, folder, transport: h.transport, current: () => true });
  controller.connect();
  await controller.setActive(true);
  const read = controller.snapshot().read as ContinuityAllowed;
  assert.equal(read.duties.kind, 'checked');
  assert.equal(read.files.kind, 'checked');
  assert.equal(read.actions.kind, 'checked');
  controller.preview(read);
  assert.equal(controller.snapshot().index, null);
  assert.deepEqual(h.handoffs, []);
});

test('browser readiness delayed across identity ABA clears the old preview and removes one frame', async () => {
  const h = harness();
  const ready = pause(), appended = pause();
  let prints = 0, removals = 0;
  const browser = createMaintenanceExportBrowserTransport({
    assets: async () => assets,
    frame: () => {
      appended.resolve();
      return { ready: ready.waiting, print: async () => { prints++; }, remove: () => { removals++; } };
    },
  });
  const { controller, index } = await opened(h, browser);
  const attempt = controller.export(index);
  await appended.waiting;
  h.lose(true);
  h.signal();
  h.lose(false);
  h.signal();
  ready.resolve();
  await attempt;
  assert.equal(prints, 0);
  assert.equal(removals, 1);
  assert.equal(controller.snapshot().index, null);
  await controller.export(index);
  assert.equal(prints, 0);
});

test('invalidation just after the last completed source check prevents platform handoff', async () => {
  const h = harness();
  const actual = h.transport;
  let controller: Awaited<ReturnType<typeof opened>>['controller'];
  const intercepted: MaintenanceExportTransport = {
    ...actual,
    async prepare(...args) {
      const file = await actual.prepare(...args);
      return {
        dispose: file.dispose,
        share: (guard, authorize, handoff) => file.share(guard, async () => {
          await authorize();
          await controller.setActive(false);
        }, handoff),
      };
    },
  };
  const result = await opened(h, intercepted);
  controller = result.controller;
  await controller.export(result.index);
  assert.deepEqual(h.handoffs, []);
  assert.deepEqual(h.removed, ['generated', 'renamed']);
  assert.equal(controller.snapshot().read, null);
});

test('a handed-off file remains available while the phone is backgrounded and the private capture clears', async () => {
  const handedOff = pause(), returned = pause();
  const h = harness({ share: async () => { handedOff.resolve(); await returned.waiting; } });
  const { controller, index } = await opened(h);
  const attempt = controller.export(index);
  await handedOff.waiting;
  await controller.setActive(false);
  assert.equal(controller.snapshot().read, null);
  assert.deepEqual(h.removed, []);
  returned.resolve();
  await attempt;
  assert.deepEqual(h.removed, ['generated', 'renamed']);
  await controller.setActive(true);
  assert.equal(controller.snapshot().read?.kind, 'allowed');
  assert.equal(controller.snapshot().index, null);
  assert.match(controller.snapshot().message ?? '', /Check the destination/);
});

test('a platform error scrubs transport details and a new checked preview can retry', async () => {
  let calls = 0;
  const h = harness({ share: async () => { if (++calls === 1) throw new Error('cache://SECRET'); } });
  const { controller, index } = await opened(h);
  await controller.export(index);
  assert.doesNotMatch(JSON.stringify(controller.snapshot()), /SECRET|cache:|Private/);
  assert.match(controller.snapshot().error ?? '', /couldn’t open/i);
  await controller.refresh();
  const next = controller.snapshot().read;
  controller.preview(next);
  const retry = controller.snapshot().index;
  assert.ok(retry);
  await controller.export(retry);
  assert.equal(calls, 2);
  assert.deepEqual(h.removed, ['generated', 'renamed', 'generated', 'renamed']);
});

test('foreground loss disposes a prepared native PDF before the final availability promise settles', async () => {
  const entered = pause(), remaining = pause();
  let calls = 0;
  const h = harness({ available: async () => {
    if (++calls === 2) { entered.resolve(); await remaining.waiting; }
    return true;
  } });
  const { controller, index } = await opened(h);
  const attempt = controller.export(index);
  await entered.waiting;
  try {
    await controller.setActive(false);
    assert.deepEqual(h.removed, ['generated', 'renamed'], 'retirement must remove both paths while availability is still pending');
    assert.equal(controller.snapshot().read, null);
  } finally {
    remaining.resolve();
    await attempt;
  }
  assert.deepEqual(h.removed, ['generated', 'renamed']);
  assert.deepEqual(h.handoffs, []);
});

for (const [reject, cleanupFails, replaced] of [
  [false, true, false], [true, true, false], [true, false, false], [true, true, true],
] as const) {
  test('after background, share ' + (reject ? 'rejection' : 'return') +
    ' with ' + (cleanupFails ? 'failed cleanup' : 'successful cleanup') +
    ' preserves only the current session’s fixed status (' + (replaced ? 'replacement' : 'same session') + ')', async () => {
    const handedOff = pause(), returned = pause();
    const removed: string[] = [];
    const h = harness({
      share: async () => { handedOff.resolve(); await returned.waiting; if (reject) throw new Error('secret OS input'); },
      remove: path => { removed.push(path); if (cleanupFails && path === 'renamed') throw new Error('secret cache path'); },
    });
    const { controller, index } = await opened(h);
    const attempt = controller.export(index);
    await handedOff.waiting;
    await controller.setActive(false);
    assert.equal(controller.snapshot().read, null);
    assert.deepEqual(removed, [], 'the share sheet still owns the prepared artifact');
    if (replaced) h.signal();
    returned.resolve();
    await attempt;
    await controller.setActive(true);
    assert.equal(controller.snapshot().read?.kind, 'allowed');
    assert.equal(controller.snapshot().index, null);
    assert.equal(controller.snapshot().message, null);
    assert.deepEqual(removed, ['generated', 'renamed']);
    const status = controller.snapshot().error;
    if (replaced) assert.equal(status, null);
    else if (cleanupFails) assert.match(status ?? '', /temporary.*could not be removed|copy.*cache/i);
    else assert.match(status ?? '', /couldn’t open/i);
    assert.doesNotMatch(status ?? '', /secret/i);
  });
}

test('an accepted data refresh keeps the fixed cleanup warning for the same live session', async () => {
  const handedOff = pause(), returned = pause();
  const { createOfficerContinuityExport } = await import('./officerContinuityExport');
  const h = harness({
    share: async () => { handedOff.resolve(); await returned.waiting; },
    remove: path => { if (path === 'renamed') throw new Error('private cache path'); },
  });
  const changes = new Set<() => void>();
  const controller = createOfficerContinuityExport({
    source: h.source, folder, transport: h.transport, current: () => true,
    subscribeChanges: listener => { changes.add(listener); return () => changes.delete(listener); },
  });
  controller.connect();
  await controller.setActive(true);
  controller.preview(controller.snapshot().read);
  const index = controller.snapshot().index;
  assert.ok(index);
  const attempt = controller.export(index);
  await handedOff.waiting;
  await controller.setActive(false);
  h.rename('Fresh checked name.pdf');
  changes.forEach(listener => listener());
  returned.resolve();
  await attempt;
  await controller.setActive(true);
  const state = controller.snapshot();
  assert.match(state.error ?? '', /copy.*cache/i);
  assert.equal(state.message, null);
  assert.equal(state.index, null);
  assert.equal(state.read?.kind, 'allowed');
  assert.doesNotMatch(state.error ?? '', /private cache path/);
});

for (const recovery of ['inactive', 'loading', 'ready', 'replacement'] as const) {
  test('a late PDF cleanup result is safe during ' + recovery + ' foreground recovery', async () => {
    const started = pause(), finished = pause(), loading = pause(), ready = pause();
    const files = new Set<string>(), deletions: string[] = [];
    let delayRead = false;
    const h = harness({
      print: async () => { started.resolve(); await finished.waiting; files.add('late-private-path'); return 'late-private-path'; },
      remove: path => { deletions.push(path); throw new Error('private deletion detail'); },
    }, async () => {
      if (delayRead) { loading.resolve(); await ready.waiting; }
    });
    const { controller, index } = await opened(h);
    const attempt = controller.export(index);
    await started.waiting;
    await controller.setActive(false);
    h.rename('Updated checked filename.pdf');
    let foreground: Promise<void> | undefined;
    let recovered: ReturnType<typeof controller.snapshot> | undefined;
    if (recovery === 'loading') {
      delayRead = true;
      foreground = controller.setActive(true);
      await loading.waiting;
    }
    if (recovery === 'ready') {
      await controller.setActive(true);
      controller.preview(controller.snapshot().read);
      recovered = controller.snapshot();
      assert.ok(recovered.index);
    }
    if (recovery === 'replacement') h.signal();

    finished.resolve();
    await attempt;
    ready.resolve();
    if (recovery === 'inactive' || recovery === 'replacement') await controller.setActive(true);
    await foreground;
    const state = controller.snapshot();
    assert.equal(state.read?.kind, 'allowed');
    if (recovered) {
      assert.ok(state.read === recovered.read);
      assert.ok(state.index === recovered.index);
    } else assert.equal(state.index, null);
    assert.equal(state.error, recovery === 'replacement' ? null : MAINTENANCE_EXPORT_CLEANUP);
    assert.deepEqual(deletions, ['late-private-path']);
    assert.deepEqual([...files], ['late-private-path']);
    assert.deepEqual(h.handoffs, []);
  });
}
for (const transition of ['ordinary snapshot', 'persona ABA', 'erasure'] as const) {
  test('demo ' + transition + ' while sharing delivers fixed cleanup status only to the same current persona', async () => {
    const { createOfficerContinuityExport } = await import('./officerContinuityExport');
    const sample = buildDemoData(new Date(stamp));
    const officer = sample.members.find(row => row.id === 'm-torque')!;
    const accepted = createDemoGuestPassSource(sample);
    const lifetime = createDemoHomeSafeLifetime(officer, sample.members);
    const source = createDemoOfficerContinuityReader({ source: accepted, lifetime, digest, now: () => stamp });
    const handedOff = pause(), returned = pause();
    const transport = createMaintenanceExportNativeTransport({
      assets: async () => assets, available: async () => true,
      print: async () => 'demo-generated', rename: async () => 'demo-renamed',
      share: async () => { handedOff.resolve(); await returned.waiting; },
      remove: path => { if (path === 'demo-renamed') throw new Error('private demo cache path'); },
    });
    const controller = createOfficerContinuityExport({
      source, folder: { chapterId: officer.chapterId, role: 'secretary' }, transport, current: () => true,
      captureNoticeIdentity: lifetime.captureIdentity,
    });
    controller.connect();
    await controller.setActive(true);
    const checked = controller.snapshot().read;
    assert.equal(checked?.kind, 'allowed');
    controller.preview(checked);
    const index = controller.snapshot().index;
    assert.ok(index);
    const attempt = controller.export(index);
    await handedOff.waiting;
    await controller.setActive(false);
    accepted.publish({ ...sample });
    if (transition === 'persona ABA') {
      lifetime.select('m-spanner');
      lifetime.select(officer.id);
    }
    if (transition === 'erasure') lifetime.erase(officer.id);
    returned.resolve();
    await attempt;
    await controller.setActive(true);
    const state = controller.snapshot();
    assert.equal(state.index, null);
    assert.equal(state.message, null);
    assert.equal(state.error, transition === 'ordinary snapshot' ? MAINTENANCE_EXPORT_CLEANUP : null);
    if (transition === 'erasure') assert.notEqual(state.read?.kind, 'allowed');
    else assert.equal(state.read?.kind, 'allowed');
  });
}

test('an older foreground read completing after the queued read cannot replace its checked view or recovery notice', async () => {
  const { createOfficerContinuityExport } = await import('./officerContinuityExport');
  const handedOff = pause(), returned = pause(), firstOpen = pause(), releaseFirst = pause();
  let recovery = false, recoveryOpens = 0;
  const h = harness({
    share: async () => { handedOff.resolve(); await returned.waiting; },
  }, async () => {
    if (recovery && ++recoveryOpens === 1) { firstOpen.resolve(); await releaseFirst.waiting; }
  });
  const changes = new Set<() => void>();
  const controller = createOfficerContinuityExport({
    source: h.source, folder, transport: h.transport, current: () => true,
    subscribeChanges: listener => { changes.add(listener); return () => changes.delete(listener); },
  });
  controller.connect();
  await controller.setActive(true);
  controller.preview(controller.snapshot().read);
  const index = controller.snapshot().index;
  assert.ok(index);
  const attempt = controller.export(index);
  await handedOff.waiting;
  await controller.setActive(false);
  returned.resolve();
  await attempt;

  recovery = true;
  h.rename('Current paperwork.pdf');
  changes.forEach(listener => listener());
  const foreground = controller.setActive(true);
  await firstOpen.waiting;
  for (let n = 0; n < 3; n++) await new Promise(resolve => setImmediate(resolve));
  try {
    const current = controller.snapshot();
    assert.equal(current.read?.kind, 'allowed');
    assert.match(current.message ?? '', /Check the destination/);
    releaseFirst.resolve();
    await foreground;
    assert.ok(controller.snapshot().read === current.read, 'only the latest read can publish');
    assert.equal(controller.snapshot().message, current.message);
  } finally {
    releaseFirst.resolve();
    await foreground;
  }
});

for (const scenario of ['same-owner success', 'same-owner rejection', 'persona ABA', 'unmount'] as const) {
  test('overlapping retry recovery preserves an older cleanup failure for ' + scenario, async () => {
    const { createOfficerContinuityExport } = await import('./officerContinuityExport');
    const sample = buildDemoData(new Date(stamp));
    const officer = sample.members.find(row => row.id === 'm-torque')!;
    const selected = { chapterId: officer.chapterId, role: 'secretary' } as const;
    const file = {
      ...selected, id: 'fictional-overlap-file', name: 'Earlier paperwork.pdf',
      addedAt: stamp, path: 'synthetic/paperwork', addedBy: officer.id, sizeBytes: 48,
    };
    const accepted = createDemoGuestPassSource({ ...sample, boardFiles: [file] });
    const lifetime = createDemoHomeSafeLifetime(officer, sample.members);
    const source = createDemoOfficerContinuityReader({ source: accepted, lifetime, digest, now: () => stamp });
    const printing = pause(), releasePrint = pause(), sharing = pause(), releaseShare = pause();
    const files = new Set<string>(), removals: string[] = [], handoffs: string[] = [];
    let prints = 0;
    const transport = createMaintenanceExportNativeTransport({
      assets: async () => assets, available: async () => true,
      async print() {
        if (++prints === 1) {
          printing.resolve();
          await releasePrint.waiting;
          files.add('retired-pdf');
          return 'retired-pdf';
        }
        files.add('retry-generated');
        return 'retry-generated';
      },
      rename: async () => { files.delete('retry-generated'); files.add('retry-named'); return 'retry-named'; },
      async share(uri) {
        assert.ok(files.has(uri));
        handoffs.push(uri);
        sharing.resolve();
        await releaseShare.waiting;
        if (scenario === 'same-owner rejection') throw new Error('private platform text');
      },
      remove(uri) {
        removals.push(uri);
        if (uri === 'retired-pdf') throw new Error('private cleanup text');
        files.delete(uri);
      },
    });
    const controller = createOfficerContinuityExport({
      source, folder: selected, transport, current: () => true, captureNoticeIdentity: lifetime.captureIdentity,
    });
    controller.connect();
    await controller.setActive(true);
    controller.preview(controller.snapshot().read);
    const original = controller.snapshot().index;
    assert.ok(original);
    const first = controller.export(original);
    await printing.waiting;
    await controller.setActive(false);

    accepted.publish({ ...sample, boardFiles: [{ ...file, name: 'Current paperwork.pdf' }] });
    await Promise.resolve(); // Let the queued refresh observe that the app is still hidden.
    await controller.setActive(true);
    controller.preview(controller.snapshot().read);
    const fresh = controller.snapshot().index;
    assert.ok(fresh && fresh !== original);
    const retry = controller.export(fresh);
    await sharing.waiting;
    await controller.setActive(false);
    releasePrint.resolve();
    await first;
    assert.deepEqual(removals, ['retired-pdf'], 'the OS still owns the retry file');

    if (scenario === 'persona ABA') {
      lifetime.select('m-spanner');
      lifetime.select(officer.id);
    }
    if (scenario === 'unmount') controller.disconnect();

    releaseShare.resolve();
    await retry;
    if (scenario === 'unmount') controller.connect();
    await controller.setActive(true);

    assert.deepEqual(handoffs, ['retry-named']);
    assert.deepEqual(removals, ['retired-pdf', 'retry-generated', 'retry-named']);
    assert.deepEqual([...files], ['retired-pdf']);
    const result = controller.snapshot();
    assert.equal(result.read?.kind, 'allowed');
    assert.equal(result.read.files.kind, 'checked');
    assert.deepEqual(result.read.files.rows.map(row => row.name), ['Current paperwork.pdf']);
    assert.equal(result.index, null);
    assert.equal(result.error, scenario.startsWith('same-owner') ? MAINTENANCE_EXPORT_CLEANUP : null);
    assert.equal(result.message, null);
  });
}
