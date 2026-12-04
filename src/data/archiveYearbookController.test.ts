import { createDemoArchiveStore } from './archiveRepositoryDemo';
import type { ClubData } from '../domain/types';
import type { ChatData } from './chat/demoChatActions';
import { yearbookEdition, yearbookSelectionDigest, type YearbookRequest } from '../domain/archiveYearbook';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createArchiveYearbookController } from './archiveYearbookController';
import { beginArchiveSession, type ArchiveBackend } from './archiveRepository';
import { captureArchivePhotos, type ExactPhoto } from './chat/privatePhotoOriginal';
import { randomUUID } from 'node:crypto';
import { member } from '../domain/stage4.testkit';
import { createClubYearReportDemoSource } from './clubYearReportDemoSource';
import type { ClubYearReportSource, YearbookReportSource } from './clubYearReportSource';
import { archiveObjectKey, type ArchiveInput, type ArchiveSelectionRef } from '../domain/archiveMaterial';
import type { ClubYearReport } from '../domain/clubYearReport';
import type { YearbookTransport } from './archiveYearbookTransport';
import type { AlbumExportFiles } from './albumExportPorts';

const plain = new Uint8Array(
  readFileSync(new URL('./fixtures/maintenanceAttachments/receipt-baseline.jpg', import.meta.url)),
);
const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
function padded(length: number) {
  const result = new Uint8Array(length);
  result.set(plain.subarray(0, 2));
  let offset = 2,
    left = length - plain.length;
  while (left) {
    let size = Math.min(65537, left);
    if (left - size > 0 && left - size < 4) size -= 4;
    result.set([255, 254, (size - 2) >> 8, (size - 2) & 255], offset);
    offset += size;
    left -= size;
  }
  result.set(plain.subarray(2), offset);
  return result;
}
/** A constant-grey baseline JPEG. Each 8×8 block has zero DC difference and an end-of-block symbol. */
function greyJpeg(width: number, height: number) {
  const bytes = [255, 216];
  const segment = (marker: number, data: number[]) => {
    const n = data.length + 2;
    bytes.push(255, marker, n >> 8, n & 255, ...data);
  };
  const u16 = (n: number) => [n >> 8, n & 255];
  segment(219, [0, ...Array(64).fill(1)]);
  segment(192, [8, ...u16(height), ...u16(width), 1, 1, 17, 0]);
  for (const table of [0, 16]) segment(196, [table, 1, ...Array(15).fill(0), 0]);
  segment(218, [1, 1, 0, 0, 63, 0]);
  const bits = 2 * Math.ceil(width / 8) * Math.ceil(height / 8);
  for (let i = 0; i < bits; i += 8) bytes.push(i + 8 <= bits ? 0 : (1 << (8 - (bits - i))) - 1);
  bytes.push(255, 217);
  return Uint8Array.from(bytes);
}
function fixture(
  lengths: number[] = [plain.length, plain.length],
  options: {
    images?: Uint8Array[];
    mime?: string;
    cleanupFailure?: boolean;
    source?: ClubYearReportSource & Partial<YearbookReportSource>;
  } = {},
) {
  const report: ClubYearReport = {
    year: 2021,
    preparedOn: '2026-12-04',
    entries: [{ id: 'entry', date: 'March 2021', story: 'History', title: 'Autumn', recordedBy: 'Scribe' }],
    honours: [],
  };
  const supplied = options.source ?? { read: async () => structuredClone(report) };
  const strict: YearbookReportSource = {
    read: supplied.read,
    readEdition: async (...args) => {
      if ('readEdition' in supplied && supplied.readEdition) return supplied.readEdition(...args);
      const value = await supplied.read(...args);
      return yearbookEdition(
        value,
        value.entries.map((e) => ({
          id: e.id,
          happenedOn: '2021-03-01',
          precision: 'month',
          archivedAt: null,
        })),
      );
    },
  };
  let afterInspect = () => {},
    afterAssets = () => {};
  const refs = lengths.map((_, i) => ({
    galleryId: 'photo' + i,
    historyId: 'entry',
    ownerVersion: uuid(10 + i),
    placementVersion: uuid(30 + i),
  }));
  let grant = true,
    network = true,
    current = true,
    revision = 'one',
    opens = 0,
    active = 0,
    peak = 0,
    eofs = 0,
    prints = 0,
    shares = 0,
    disposed = 0;
  let bound: ArchiveBackend | undefined,
    printedHtml = '';
  let beforeShare = async () => {},
    beforeOpen = () => {},
    afterNative = async () => {};
  const stored = options.images ?? lengths.map(padded);
  const photo = (i: number): ExactPhoto => ({
    ref: { kind: 'gallery_media', targetId: refs[i].galleryId },
    path: 'demo/' + i + '.jpg',
    conversationId: null,
    kind: 'photo',
    authorId: 'owner',
    rideId: null,
    rideTitle: null,
    caption: 'Caption ' + i,
    postedAt: '2021-03-01T00:00:00Z',
  });
  const original = (i: number) => ({
    kind: 'demo-bundled' as const,
    objectId: 'asset' + i,
    contentType: options.mime ?? 'image/jpeg',
    bytes: lengths[i],
    revision,
  });
  const detail = refs.map((ref, i) => ({
    ...ref,
    scope: 'entry',
    caption: 'Caption ' + i,
    date: null,
    time: null,
    photoCredit: null,
    source: 'Album',
    accountKind: null,
    account: null,
    narrator: null,
    objectKey: archiveObjectKey(original(i)),
  }));
  const backend: ArchiveBackend = {
    async call(name, args, signal) {
      if (bound) return bound.call(name, args, signal);
      if (!network) throw Error('Offline');
      if (name === 'archive_yearbook_check') {
        const r = args.p_request as YearbookRequest;
        const fresh = await strict.readEdition(r.year, report.preparedOn, () => {});
        const rows = r.pairs.map((p) => detail.find((d) => d.galleryId === p.galleryId)!);
        const digest = yearbookSelectionDigest(
          r.year,
          rows as import('../domain/archiveMaterial').ArchiveEntryDetail[],
        );
        return grant && r.edition === fresh.digest && r.selection === digest
          ? { v: 1, year: r.year, edition: r.edition, selection: r.selection }
          : null;
      }
      if (name === 'archive_check')
        return grant
          ? (args.p_pairs as ArchiveSelectionRef[]).map((r) =>
              detail.find((d) => d.galleryId === r.galleryId),
            )
          : null;
      if (name === 'archive_page')
        return {
          rows: refs.map((ref) => ({
            ref: { ...ref, scope: 'entry' },
            key: ['2021-03-01', 'entry', ref.galleryId],
          })),
          next: null,
        };
      if (name === 'archive_detail')
        return detail.find((d) => d.galleryId === (args.p_ref as ArchiveSelectionRef).galleryId);
      throw Error(name);
    },
  };
  const photos = captureArchivePhotos({
    mode: 'demo',
    guard() {},
    async read(r) {
      const at = refs.findIndex((x) => x.galleryId === r);
      return grant ? photo(at) : null;
    },
    async inspect(item) {
      afterInspect();
      return original(refs.findIndex((r) => r.galleryId === item.ref.targetId));
    },
    async acquire(_item, o, op) {
      await op.beforeSign?.();
      return { kind: 'demo-bundled', original: o as ReturnType<typeof original>, asset: 1 };
    },
  });
  const open: AlbumExportFiles['openBytes'] = async (t) => {
    beforeOpen();
    const at = refs.findIndex((_, i) => original(i).objectId === t.original.objectId);
    let offset = 0;
    opens++;
    peak = Math.max(peak, ++active);
    return {
      original: t.original,
      contentType: 'image/jpeg',
      expectedBytes: lengths[at],
      async read() {
        if (offset >= stored[at].length) {
          eofs++;
          return null;
        }
        const chunk = stored[at].subarray(offset, offset + 256 * 1024);
        offset += chunk.length;
        return chunk;
      },
      abort() {},
      async close() {
        active--;
      },
    };
  };
  const archive = beginArchiveSession({
    mode: 'demo',
    owner: 'keeper',
    today: report.preparedOn,
    guard() {
      if (!current) throw Error('Retired');
    },
    changed() {},
    backend,
    photos,
    open,
  });
  const transport: YearbookTransport = {
    assets: async () => {
      afterAssets();
      return { logoSrc: null, fontSrc: null };
    },
    async prepareIssue(_issue, _name, guard, authorize) {
      guard();
      await authorize();
      guard();
      prints++;
      printedHtml = _issue.html;
      return {
        dispose() {
          disposed++;
          if (options.cleanupFailure) throw new Error('OS remove failed');
        },
        async share(check, last, hand) {
          await beforeShare();
          await last();
          check();
          hand?.();
          check();
          shares++;
          await afterNative();
        },
      };
    },
  };
  const c = createArchiveYearbookController({
    archive,
    strictReportSource: strict,
    guard: () => archive.guard(),
    yearbookTransport: transport,
    today: () => report.preparedOn,
  });
  return {
    c,
    refs,
    report,
    stored,
    photo,
    original,
    archive,
    printed: () => printedHtml,
    bind: (b: ArchiveBackend) => {
      bound = b;
    },
    choose: async () => {
      await c.load(2021);
      for (const ref of refs) c.setSelected(ref, true);
    },
    counts: () => ({ opens, peak, eofs, prints, shares, disposed }),
    revoke: () => {
      grant = false;
    },
    offline: () => {
      network = false;
    },
    retire: () => {
      current = false;
    },
    replace: () => {
      revision = 'replaced';
    },
    afterAssets: (fn: () => void) => {
      afterAssets = fn;
    },
    afterInspect: (fn: () => void) => {
      afterInspect = fn;
    },
    beforeShare: (fn: typeof beforeShare) => {
      beforeShare = fn;
    },
    beforeOpen: (fn: typeof beforeOpen) => {
      beforeOpen = fn;
    },
    afterNative: (fn: typeof afterNative) => {
      afterNative = fn;
    },
  };
}
function decode(f: ReturnType<typeof fixture>) {
  const preview = f.c.snapshot().preview;
  assert.ok(preview, f.c.snapshot().error ?? 'No preview');
  for (const fig of preview.figures) f.c.imageDecoded(preview.epoch, fig.slot, fig.width, fig.height);
  return preview;
}
for (const extra of [0, 1])
  test(
    'four metadata-padded original JPEGs at 6 MiB + ' + extra + ' are admitted together before a byte opens',
    async () => {
      const n = 1572864;
      const f = fixture([n, n, n, n + extra]);
      await f.choose();
      await f.c.prepare();
      if (extra) {
        assert.equal(f.counts().opens, 0);
        assert.equal(f.c.snapshot().preview, null);
        assert.equal(f.c.snapshot().selected.length, 4);
        f.c.setSelected(f.refs[1], false);
        await f.c.prepare();
        decode(f);
        assert.equal(f.c.snapshot().selected.length, 3);
      } else {
        const preview = decode(f);
        assert.ok(preview.figures.every((p) => p.src.length < plain.length * 2));
        assert.deepEqual(f.counts(), { opens: 4, peak: 1, eofs: 4, prints: 0, shares: 0, disposed: 0 });
      }
    },
  );
test('retired success/failure cannot affect a same-dimension edition and all valid slots are required', async () => {
  const f = fixture();
  await f.choose();
  await f.c.prepare();
  const a = decode(f);
  await f.c.prepare();
  const b = f.c.snapshot().preview!;
  assert.notEqual(a.epoch, b.epoch);
  f.c.imageFailed(a.epoch, 1);
  for (const p of a.figures) f.c.imageDecoded(a.epoch, p.slot, p.width, p.height);
  await f.c.handoff(f.c.snapshot().preview?.epoch);
  assert.equal(f.counts().prints, 0);
  const first = b.figures[0];
  f.c.imageDecoded(b.epoch, 1, first.width, first.height);
  await f.c.handoff(f.c.snapshot().preview?.epoch);
  assert.equal(f.counts().prints, 0);
  f.c.imageDecoded(b.epoch, 2, first.width + 1, first.height);
  assert.equal(f.c.snapshot().preview, null);
  await f.c.handoff(f.c.snapshot().preview?.epoch);
  assert.equal(f.counts().shares, 0);
});
test('the edition identity preserves the null and empty printable-story distinction', () => {
  const report = fixture().report;
  const raw = report.entries.map((e) => ({
    id: e.id,
    happenedOn: '2021-03-17',
    precision: 'month' as const,
    archivedAt: null,
  }));
  report.entries[0].story = null;
  const missing = yearbookEdition(report, raw).digest;
  report.entries[0].story = '';
  assert.notEqual(yearbookEdition(report, raw).digest, missing);
});
test('local annual-only size result cannot page, retain choices, open bytes or invoke a handoff', async () => {
  const f = fixture();
  f.report.entries[0].story = 'A'.repeat(2 * 1024 * 1024);
  await f.c.load(2021);
  await f.c.prepare();
  await f.c.handoff(f.c.snapshot().preview?.epoch);
  const state = f.c.snapshot();
  assert.equal(state.report, null);
  assert.deepEqual(state.candidates, []);
  assert.deepEqual(state.selected, []);
  assert.equal(state.preview, null);
  assert.match(state.error ?? '', /2 MiB.*text report/);
  assert.deepEqual(f.counts(), { opens: 0, peak: 0, eofs: 0, prints: 0, shares: 0, disposed: 0 });
  f.report.entries[0].story = '&'.repeat(430000);
  await f.c.load(2021);
  assert.equal(f.c.snapshot().report, null);
  assert.match(f.c.snapshot().error ?? '', /2 MiB/);
});
test('full escaped figure markup allows exact limit and retains selections at one byte over only after joint authorization', async () => {
  const baseline = fixture();
  await baseline.choose();
  await baseline.c.prepare();
  const figures = decode(baseline).figures;
  await baseline.c.handoff(baseline.c.snapshot().preview?.epoch);
  const payloadBytes = figures.reduce((n, f) => n + f.src.split(',')[1].length, 0);
  const overhead = Buffer.byteLength(baseline.printed()) - payloadBytes - Buffer.byteLength('History');
  for (const [extra, revoke] of [
    [0, false],
    [1, false],
    [1, true],
  ] as const) {
    const f = fixture();
    const prefix = 'é&';
    f.report.entries[0].story = prefix + 'x'.repeat(2097152 - overhead - Buffer.byteLength('é&amp;') + extra);
    await f.choose();
    if (revoke) f.afterAssets(f.revoke);
    await f.c.prepare();
    const state = f.c.snapshot();
    if (!extra) {
      decode(f);
      await f.c.handoff(f.c.snapshot().preview?.epoch);
      assert.equal(Buffer.byteLength(f.printed()) - payloadBytes, 2097152);
      assert.equal(f.counts().shares, 1);
    } else {
      assert.equal(state.preview, null);
      assert.equal(state.selected.length, revoke ? 0 : 2);
      assert.equal(state.candidates.length, revoke ? 0 : 2);
      assert.equal(state.phase, revoke ? 'idle' : 'choosing');
      if (!revoke) assert.match(state.error ?? '', /2 MiB/);
      await f.c.handoff(f.c.snapshot().preview?.epoch);
      assert.equal(f.counts().shares, 0);
      assert.equal(f.counts().prints, 0);
    }
  }
});
test('a local strict read finding growth at the final callback disposes of the viewed issue', async () => {
  const f = fixture();
  await f.choose();
  await f.c.prepare();
  decode(f);
  f.beforeShare(async () => {
    f.report.entries[0].story = 'A'.repeat(2097153);
  });
  await f.c.handoff(f.c.snapshot().preview?.epoch);
  assert.equal(f.c.snapshot().preview, null);
  assert.equal(f.c.snapshot().report, null);
  assert.deepEqual(f.c.snapshot().selected, []);
  assert.equal(f.counts().prints, 1);
  assert.equal(f.counts().disposed, 1);
  assert.equal(f.counts().shares, 0);
  assert.doesNotMatch(f.c.snapshot().error ?? '', /2 MiB/);
  await f.c.load(2021);
  assert.match(f.c.snapshot().error ?? '', /2 MiB/);
});
test('joint RPC requires the frozen edition, exact envelope, selected private evidence and bounded refs', async () => {
  const f = fixture();
  const sig = new AbortController().signal;
  const digest = '0'.repeat(64);
  for (const bad of [undefined, null, {}, 'A'.repeat(64)]) {
    await assert.rejects(f.archive.checkYearbookEdition(2021, bad as string, [], sig));
  }
  for (const override of [
    { v: 2 },
    { year: 2022 },
    { edition: 'f'.repeat(64) },
    { selection: 'a'.repeat(64) },
    { extra: true },
  ]) {
    f.bind({
      async call(name, args) {
        if (name === 'archive_check') return [];
        if (name === 'archive_yearbook_check') {
          const { v, year, edition, selection } = args.p_request as YearbookRequest;
          return { v, year, edition, selection, ...override };
        }
        throw Error('unexpected route');
      },
    });
    await assert.rejects(f.archive.checkYearbookEdition(2021, digest, [], sig));
  }
});
test('a mismatched preliminary entry or physical object cannot reach the joint decision', async () => {
  for (const change of ['ref', 'object']) {
    const f = fixture([plain.length]);
    const row = {
      ...f.refs[0],
      scope: 'entry',
      caption: 'Caption 0',
      date: null,
      time: null,
      photoCredit: null,
      source: 'Album',
      account: null,
      accountKind: null,
      narrator: null,
      objectKey: archiveObjectKey(f.original(0)),
    };
    if (change === 'ref') row.galleryId = 'other';
    else row.objectKey = row.objectKey.replace('asset0', 'asset1');
    let joints = 0;
    f.bind({
      async call(name) {
        if (name === 'archive_check') return [row];
        if (name === 'archive_yearbook_check') joints++;
        throw Error('Unexpected request');
      },
    });
    const result = await f.archive
      .checkYearbookEdition(2021, 'a'.repeat(64), f.refs, new AbortController().signal)
      .catch(() => null);
    assert.equal(result, null);
    assert.equal(joints, 0);
    assert.equal(f.counts().opens, 0);
  }
});
for (const change of [
  'credit',
  'revoke',
  'replacement',
  'offline',
  'expired',
  'missing target',
  'duplicate target',
])
  test('fresh final callback rejects ' + change + ' and disposes the prepared file', async () => {
    const f = fixture();
    await f.choose();
    await f.c.prepare();
    decode(f);
    f.beforeShare(async () => {
      switch (change) {
        case 'credit':
          f.report.entries[0].recordedBy = 'Changed';
          break;
        case 'revoke':
          f.revoke();
          break;
        case 'replacement':
          f.replace();
          break;
        case 'offline':
          f.offline();
          break;
        case 'expired':
          f.retire();
          break;
        case 'missing target':
          f.report.entries = [];
          break;
        default:
          f.report.entries.push(f.report.entries[0]);
      }
    });
    await f.c.handoff(f.c.snapshot().preview?.epoch);
    assert.equal(f.counts().shares, 0);
    assert.equal(f.counts().disposed, 1);
    assert.equal(f.c.snapshot().preview, null);
    assert.equal(f.c.snapshot().selected.length, 0);
  });
test('double handoff opens the OS once and cancellation waits for an invoked sheet to return before disposal', async () => {
  const f = fixture();
  await f.choose();
  await f.c.prepare();
  decode(f);
  let close = () => {},
    entered = () => {};
  const invoked = new Promise<void>((r) => {
    entered = r;
  });
  f.afterNative(async () => {
    entered();
    await new Promise<void>((r) => {
      close = r;
    });
  });
  const one = f.c.handoff(f.c.snapshot().preview?.epoch),
    two = f.c.handoff(f.c.snapshot().preview?.epoch);
  await invoked;
  f.c.cancel();
  assert.equal(f.counts().disposed, 0);
  assert.equal(f.c.snapshot().preview, null);
  close();
  await Promise.all([one, two]);
  assert.equal(f.counts().shares, 1);
  assert.equal(f.counts().disposed, 1);
});
test('actual per-original 2 MiB inclusive, one byte over rejected before any opens and each selected item removable', async () => {
  for (const length of [2097152, 2097153]) {
    const f = fixture([length, plain.length]);
    await f.choose();
    await f.c.prepare();
    assert.equal(f.counts().opens, length === 2097152 ? 2 : 0);
    for (const ref of f.refs) {
      f.c.setSelected(ref, false);
      assert.ok(!f.c.snapshot().selected.some((d) => d.galleryId === ref.galleryId));
    }
  }
});
test('ninth choice is refused while retaining eight, changed object after admission prevents handoff', async () => {
  const f = fixture(Array(9).fill(plain.length));
  await f.choose();
  assert.equal(f.c.snapshot().selected.length, 8);
  f.beforeOpen(f.replace);
  await f.c.prepare();
  assert.equal(f.c.snapshot().preview, null);
  assert.equal(f.counts().prints, 0);
});
test('projected pixels use real JPEG dimensions across the whole edition before any renderer sees it', async () => {
  for (const extra of [false, true]) {
    const images = [greyJpeg(2000, 2000), greyJpeg(2000, 2000), greyJpeg(2000, 2000)];
    if (extra) images.push(greyJpeg(1, 1));
    const f = fixture(
      images.map((img) => img.length),
      { images },
    );
    await f.choose();
    await f.c.prepare();
    assert.equal(f.counts().prints, 0);
    if (extra) {
      assert.equal(f.c.snapshot().preview, null);
      assert.match(f.c.snapshot().error ?? '', /12 million/);
      assert.equal(f.c.snapshot().selected.length, 4);
    } else assert.equal(decode(f).figures.length, 3);
  }
});
for (const [width, height] of [
  [2048, 2048],
  [2049, 10],
  [10, 2049],
])
  test('actual JPEG dimension ' + width + '×' + height, async () => {
    const image = greyJpeg(width, height);
    const f = fixture([image.length], { images: [image] });
    await f.choose();
    await f.c.prepare();
    assert.equal(!!f.c.snapshot().preview, width <= 2048 && height <= 2048);
    assert.equal(f.counts().prints, 0);
  });
test('JPEG claims, checked EOF, corrupt markers and renderer decode failure prevent platform work', async () => {
  for (const kind of ['mime', 'short', 'truncated', 'corrupt', 'decode']) {
    const image = plain.slice(),
      f = fixture([image.length], { images: [image], mime: kind === 'mime' ? 'image/png' : 'image/jpeg' });
    await f.choose();
    if (kind === 'short') f.stored[0] = image.subarray(0, -1);
    if (kind === 'truncated') image.fill(0, image.length - 2);
    if (kind === 'corrupt') image[0] = 0;
    await f.c.prepare();
    if (kind === 'decode') {
      const preview = f.c.snapshot().preview;
      assert.ok(preview);
      f.c.imageFailed(preview.epoch, 1);
    }
    assert.equal(f.c.snapshot().preview, null, kind);
    await f.c.handoff(f.c.snapshot().preview?.epoch);
    assert.equal(f.counts().prints, 0, kind);
  }
});
test('failed cleanup has a distinct recovery message after the OS handoff', async () => {
  const f = fixture([plain.length], { cleanupFailure: true });
  await f.choose();
  await f.c.prepare();
  decode(f);
  await f.c.handoff(f.c.snapshot().preview?.epoch);
  assert.equal(f.counts().shares, 1);
  assert.match(f.c.snapshot().error ?? '', /temporary/i);
});
test('an identical preview after cancel ignores late events captured by the first screen image', async () => {
  const f = fixture();
  await f.choose();
  await f.c.prepare();
  const a = decode(f);
  f.c.cancel();
  await f.choose();
  await f.c.prepare();
  f.c.imageFailed(a.epoch, 1);
  for (const img of a.figures) f.c.imageDecoded(a.epoch, img.slot, img.width, img.height);
  assert.ok(f.c.snapshot().preview);
  assert.equal(f.c.snapshot().decoded, false);
  await f.c.handoff(f.c.snapshot().preview?.epoch);
  assert.equal(f.counts().shares, 0);
});
for (const revokeAtHandoff of [false, true])
  test('complete 2021 issue with remote PDF withdrawal ' + revokeAtHandoff, async () => {
    const keeper = member('keeper', { roadName: 'Scribe "<K>"' }),
      day = '2026-12-04';
    const history = ['March ride', 'Anniversary'].map((title, i) => ({
      id: 'entry' + i,
      happenedOn: i ? '2021-09-05' : '2021-03-08',
      precision: 'month' as const,
      title,
      story: 'Story ' + i,
      addedBy: keeper.id,
      archivedAt: null,
    }));
    const annual = () => ({
      ready: true,
      me: keeper,
      positions: [
        {
          id: 'seat',
          memberId: keeper.id,
          chapterId: 'west',
          role: 'secretary' as const,
          startedOn: '2019-01-01',
          endedOn: null,
        },
      ],
      members: [keeper, member('extra-member', { fullName: 'Private directory name' })],
      history,
      honours: [
        {
          id: 'award-id',
          honour: 'Club service',
          name: 'Guest "<G>"',
          memberId: null,
          year: 2021,
          note: 'A recorded honour',
          addedBy: '',
          archivedAt: null,
        },
      ],
    });
    const source = createClubYearReportDemoSource(keeper.id, annual, { validation: 'yearbook' });
    const f = fixture([plain.length + 200, plain.length + 200, plain.length + 200], { source });
    const owner = member('owner'),
      sig = new AbortController().signal;
    const gallery = f.refs.map((ref, i) => ({
      ...f.photo(i),
      id: ref.galleryId,
      galleryId: ref.galleryId,
      uploadedBy: owner.id,
      createdAt: f.photo(i).postedAt,
    }));
    const club = {
      members: [...annual().members, owner],
      positions: annual().positions,
      rides: [],
    } as unknown as ClubData;
    const chat = { gallery, blocks: [] } as unknown as ChatData;
    const store = createDemoArchiveStore(randomUUID);
    const bind = (actor: typeof owner) =>
      store.bind(
        () => [chat, club, actor],
        () => history,
        () => day,
        annual,
      );
    const keeperBackend = bind(keeper),
      ownerBackend = bind(owner);
    const versions: string[] = [];
    for (const [i, photo] of gallery.entries()) {
      const input: ArchiveInput = {
        historyOffer: true,
        pdfAllowed: i !== 2,
        rideVisible: false,
        order: null,
        stop: null,
        date: i === 0 ? { on: '1965-01-01', precision: 'year' } : null,
        time: null,
        photoCredit: i === 0 ? 'A & B' : null,
        source: 'Family album',
        accountKind: 'document',
        account: 'Archive story ' + i,
        narrator: null,
      };
      const { galleryId, uploadedBy, kind, path, postedAt, rideId, rideTitle, caption } = photo;
      const witness = {
        galleryId,
        uploadedBy,
        kind,
        path,
        postedAt,
        rideId,
        rideTitle,
        caption,
        objectKey: archiveObjectKey(f.original(i)),
        stop: null,
      };
      const v = await ownerBackend.call(
        'archive_save',
        {
          p_gallery: galleryId,
          p_expected: null,
          p_change: randomUUID(),
          p_command: { op: 'write', input, witness, affirmed: i === 2 ? ['history'] : ['history', 'pdf'] },
        },
        sig,
      );
      assert.equal(typeof v, 'string');
      versions.push(v as string);
      await keeperBackend.call(
        'archive_place',
        {
          p_gallery: galleryId,
          p_owner_version: v,
          p_expected: null,
          p_change: randomUUID(),
          p_history: history[i % 2].id,
        },
        sig,
      );
    }
    let final = false,
      reduced = false;
    let externalCalls = () => f.counts().shares;
    f.bind({
      async call(name, args, signal) {
        if (final && name === 'archive_yearbook_check' && !reduced) {
          assert.equal(externalCalls(), 0);
          await ownerBackend.call(
            'archive_save',
            {
              p_gallery: gallery[0].id,
              p_expected: versions[0],
              p_change: randomUUID(),
              p_command: { op: 'reduce', remove: ['pdf'] },
            },
            sig,
          );
          const own = (await ownerBackend.call(
            'archive_detail',
            { p_ref: { scope: 'own', galleryId: gallery[0].id } },
            sig,
          )) as { controls: { historyOffer: boolean; pdfAllowed: boolean } };
          assert.equal(own.controls.historyOffer, true);
          assert.equal(own.controls.pdfAllowed, false);
          const req = args.p_request as YearbookRequest;
          assert.equal(
            await keeperBackend.call('archive_check', { p_year: 2021, p_pairs: req.pairs }, sig),
            null,
          );
          reduced = true;
        }
        return keeperBackend.call(name, args, signal);
      },
    });
    await f.c.load(2021);
    const candidates = f.c.snapshot().candidates;
    assert.equal(candidates.length, 2);
    for (const row of candidates) f.c.setSelected(row, true);
    await f.c.prepare();
    const { figures } = decode(f);
    f.beforeShare(async () => {
      final = revokeAtHandoff;
    });
    await f.c.handoff(f.c.snapshot().preview?.epoch);
    if (revokeAtHandoff) {
      assert.equal(reduced, true);
      assert.equal(f.counts().shares, 0);
      assert.equal(f.counts().disposed, 1);
      return;
    }
    const html = f.printed();
    assert.equal(f.counts().shares, 1);
    assert.match(
      html,
      /March 2021[\s\S]*March ride[\s\S]*1965[\s\S]*A &amp; B[\s\S]*Anniversary[\s\S]*Capture date unknown[\s\S]*Photographer unrecorded[\s\S]*Guest &quot;&lt;G&gt;&quot;/,
    );
    for (const fig of figures) {
      assert.ok(html.includes(fig.src));
      const buf = Buffer.from(fig.src.split(',')[1], 'base64');
      assert.ok(buf.length < plain.length);
      assert.equal(buf.indexOf(Buffer.from([255, 254])), -1);
    }
    // The owner binding never publishes this PDF-only reduction to the keeper screen.
    for (const withdraw of [false, true]) {
      const screen = await createRequire(import.meta.url)('../screens/archiveYearbook.testkit.cjs').mount(
        'android',
        false,
        {
          mode: 'demo',
          me: keeper,
          annual: annual(),
          positions: annual().positions,
          archive: {
            revision: 'keeper',
            begin: (guard: () => void) => {
              guard();
              return f.archive;
            },
          },
        },
      );
      externalCalls = () => screen.counts().shares;
      try {
        await screen.press('Illustrated yearbook');
        await screen.press('Select Caption 0');
        await screen.press('Select Caption 1');
        await screen.press('Prepare yearbook');
        await screen.decodeAll();
        screen.before(async (step: string) => {
          if (step === 'share') final = withdraw;
        });
        await screen.press('Share PDF');
        assert.equal(screen.counts().shares, withdraw ? 0 : 1);
        assert.equal(screen.counts().disposed, 1);
        assert.equal(reduced, withdraw);
      } finally {
        screen.close();
      }
    }
    for (const secret of [
      'photo0',
      'entry0',
      'award-id',
      'demo/',
      'objectKey',
      'Private moderation note',
      'Private directory name',
      'Caption 2',
      'Archive story 2',
      'EXIF',
    ])
      assert.ok(!html.includes(secret), secret);
  });
test('all eight individually selected and checked figures can enter one handoff', async () => {
  const f = fixture(Array(8).fill(plain.length));
  await f.choose();
  await f.c.prepare();
  assert.equal(decode(f).figures.length, 8);
  await f.c.handoff(f.c.snapshot().preview?.epoch);
  assert.equal(f.counts().shares, 1);
});
test('a source that mutates the previously returned report cannot substitute new text for the viewed edition', async () => {
  const report: ClubYearReport = {
    year: 2021,
    preparedOn: '2026-12-04',
    entries: [{ id: 'entry', date: 'March 2021', title: 'Viewed title', story: 'Story', recordedBy: null }],
    honours: [],
  };
  const f = fixture([plain.length], { source: { read: async () => report } });
  await f.choose();
  await f.c.prepare();
  decode(f);
  f.beforeShare(async () => {
    report.entries[0].title = 'Changed elsewhere';
  });
  await f.c.handoff(f.c.snapshot().preview?.epoch);
  assert.equal(f.counts().shares, 0);
  assert.equal(f.counts().disposed, 1);
});
test('unexpected network diagnostics cannot expose object paths or private query data in screen errors', async () => {
  const f = fixture();
  await f.choose();
  await f.c.prepare();
  decode(f);
  f.beforeShare(async () => {
    throw Error('Network error at https://private.invalid/object-key?token=secret');
  });
  await f.c.handoff(f.c.snapshot().preview?.epoch);
  assert.equal(f.counts().shares, 0);
  assert.doesNotMatch(f.c.snapshot().error ?? '', /private.invalid|object-key|token=secret/);
  assert.equal(f.counts().disposed, 1);
});

for (const boundary of ['admission', 'final physical check'] as const)
  test('remote annual change at ' + boundary + ' is seen before the next external operation', async () => {
    const keeper = member('keeper');
    const entry = {
      id: 'entry',
      happenedOn: '2021-03-17',
      precision: 'month' as const,
      title: 'Autumn',
      story: 'Old story',
      addedBy: 'keeper',
      archivedAt: null,
    };
    const source = createClubYearReportDemoSource(
      keeper.id,
      () => ({
        ready: true,
        me: keeper,
        members: [keeper],
        positions: [
          {
            id: 'seat',
            role: 'secretary',
            memberId: keeper.id,
            chapterId: 'west',
            startedOn: '2020-01-01',
            endedOn: null,
          },
        ],
        history: [entry],
        honours: [],
      }),
      { validation: 'yearbook' },
    );
    const f = fixture(undefined, { source });
    await f.choose();
    let revised = false;
    function reviseStory() {
      entry.story = 'Revised story';
      revised = true;
    }
    if (boundary === 'admission') {
      const open = f.archive.openFigure.bind(f.archive);
      f.archive.openFigure = async (...args) => {
        const proof = await open(...args);
        if (proof && !revised) reviseStory();
        return proof;
      };
      await f.c.prepare();
      assert.equal(f.counts().opens, 0, 'No original may open after admission observes a different report');
      assert.equal(f.counts().prints, 0);
    } else {
      await f.c.prepare();
      decode(f);
      f.beforeShare(async () => {
        f.afterInspect(() => {
          if (!revised) reviseStory();
        });
      });
      await f.c.handoff(f.c.snapshot().preview?.epoch);
      assert.equal(f.counts().prints, 1, 'One provisional PDF existed at the final share callback');
      assert.equal(f.counts().disposed, 1);
    }
    assert.ok(revised);
    assert.equal(f.counts().shares, 0);
    assert.equal(f.c.snapshot().preview, null);
    assert.match(f.c.snapshot().error ?? '', /changed/);
  });

test('canonical JPEG referencing a missing Huffman table fails full decode and cannot unlock handoff', async () => {
  const jimp: { read(buffer: Buffer): Promise<{ bitmap: { width: number; height: number } }> } =
    createRequire(import.meta.url)('jimp-compact');
  for (const invalid of [false, true]) {
    const bytes = greyJpeg(320, 180);
    const sos = Buffer.from(bytes).indexOf(Buffer.from([0xff, 0xda]));
    assert.ok(sos > 0);
    if (invalid) bytes[sos + 6] = 0x11;
    const f = fixture([bytes.length], { images: [bytes] });
    await f.choose();
    await f.c.prepare();
    const preview = f.c.snapshot().preview;
    assert.ok(preview);
    const fig = preview.figures[0];
    const decoding = jimp.read(Buffer.from(fig.src.split(',')[1], 'base64'));
    if (invalid) {
      await assert.rejects(decoding);
      f.c.imageFailed(preview.epoch, fig.slot);
    } else {
      const { bitmap } = await decoding;
      assert.deepEqual([bitmap.width, bitmap.height], [320, 180]);
      f.c.imageDecoded(preview.epoch, fig.slot, bitmap.width, bitmap.height);
    }
    await f.c.handoff(f.c.snapshot().preview?.epoch);
    assert.equal(f.counts().eofs, 1);
    assert.equal(f.counts().shares, invalid ? 0 : 1);
  }
});
