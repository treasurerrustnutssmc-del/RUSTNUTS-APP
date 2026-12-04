import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { AlbumContentChanged, type AlbumExportItem } from '../domain/albumExport';
import { ALBUM_EXPORT_LIMITS, AlbumSizeLimit, type AlbumArtifact, type AlbumByteReader,
  type AlbumSink, type AlbumWriteProgress, type AlbumZipPlan, type WriteAlbumZip } from './albumExportPorts';
import { writeAlbumZip } from './albumExportZip';

const postedAt = '2026-11-30T17:24:51.123456+11:00';
const title = 'Crête 🏍\nNorth';
const credit = 'Māra\r\nSecond line';
const caption = 'First 📷\rLine two\u2028Line three';
const chatBait = 'PRIVATE CHAT BODY';
const date = '2026-12-03T14:25:28.000Z';
const noop = () => {};

// A single synthetic red frame encoded with FFmpeg as JPEG, PNG, MPEG-4 Part 2, and QuickTime RGB.
// Inflate these compact literals before giving the stored originals to the writer.
const fixture = (base64: string) => inflateSync(Buffer.from(base64, 'base64'));
const jpeg = fixture('eNpljM0NwjAMRj83JXHSKIolJmARDkiVWnFhog7AUhwYgp8LmxgXLtA+S/bzJ8t60xfq2A89qAHICvrEAdzObD74X0IIzGx9VjOOMX5HSinnriuliGz1iiPIvv3haRn5UJdHkFWiFwijojraoRE4gT6QHdlivscZp2nS+xsiTROV');
const png = fixture('eNrrDPBz5+WS4mJgYOD19HAJAtICIMzBBCQnTMwwA1KcBR6RxUCaEYz9VY9cAzLEPV0cQyrmJP84fcBBSMn364q2QF5nL2aGujN/Gc32t2QAlTB4uvq5rHNKaAIA3J4YhA==');
const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const mp4 = fixture('eNqNUb1Kw1AUPmm1Fn+wYgaHIBE6dKigpeJUEVw6COKggziY5t7Y0Nwm5N4GFMQKCjr4Dj6CIPoEXRxcnHRz07eo56apSa2Kl5ycv+/8A4BmiSPP5i4DSIHkSCXmlZcBIGv5lCLXGDEEgHIHuTFkD7mD7YvMS/HsDSA9wVw3QIzDgjpBDu+rG6eS0PeBagEUkF/8BpRhfR3+fCn89oRvNFDeF42wZjqu+ZWtMBT5n7q5iADylAguZ6cOF4mIQhyrPDNiGyjojHyfvRS2utMJ0Yt14vj9OoFNaLLuLupu1WgSh0qMcsLspoWCGrAwabLNPOn5NOJTK9HUZMt39J6sVLioOSi/csFJAvOIRw1+WYUcOgdV5NU+YnzTCEydefSw/PMh5rpd/G9RTuSaIN1ut9cw8QjyJX0mNE3hTqdvRtEyjxlvZXf3V7O98ooOnetLeILzlGpmEKKkZBuewb2oQUlqTfi97UfJZGEuwstAjJOhoOHA5qA9zoO+48inxjbTTeCLSJUWEfKiK4yGXL6F5PXw4r7heU5yE1nb4eIT1pp0Dg==');
const mov = fixture('eNrtVLFOwzAQvSQMFRQpQ4YOGTJkyEAXFlYkUJUBpE5MLCZO1Kh2E2KTCpbyKwz8GRL8BCpnJ01cihA7te7kd+e7d+eLHADwMvlY3ssgALCh2WGwzGkK4Aw4JfITYC97+beC7+KFF0WNgPF6RpXn/exipRTfyAeaEVigpF9bxq59Dr8uG2UsKzJHfCvnuqbT1+zYop3Mv9R1WwUIUyoF7n7KhDQyoj7XeuU0JwgCTr/f/VS3ulrr6PGMskoBPmNVrf8f/RreoKOIyYKyFIOsKc8XGfq9mmtSs82TDRFFooeKBSbR0SWRpOOBkDY8Pq3SzLjAsM1T+E3IO4b7s5CCGjFlRZaBOabJ5HramAdqQC7ECONNxPEVqZMAc9Tdih8+2mitBnGY5SnTdG5JRNlyKx0JqYcNvc9W2Me+km1/px6ePTVHDvS+pDDiwy/aSFph');
// Replace the optional first atom with equal-size padding so historical sample offsets stay valid.
const legacyMov = Buffer.from(mov);
legacyMov.write('free', 4);
legacyMov.fill(0, 8, legacyMov.readUInt32BE(0));
const samples = [
  { data: jpeg, type: 'image/jpeg', file: 'media/001.jpg' },
  { data: png, type: 'image/png', file: 'media/002.png' },
  { data: webp, type: 'image/webp', file: 'media/003.webp' },
  { data: mp4, type: 'video/mp4', file: 'media/004.mp4' },
  { data: mov, type: 'video/quicktime', file: 'media/005.mov' },
  { data: legacyMov, type: 'video/quicktime', file: 'media/006.mov' },
];

function paddedLegacyMovie() {
  const padding = Buffer.alloc(4104);
  padding.writeUInt32BE(padding.length);
  padding.write('free', 4);
  const adjusted = Buffer.from(legacyMov);
  const offsets = adjusted.indexOf('stco');
  assert.ok(offsets >= 4);
  assert.equal(adjusted.readUInt32BE(offsets + 8), 1);
  adjusted.writeUInt32BE(adjusted.readUInt32BE(offsets + 12) + padding.length, offsets + 12);
  return Buffer.concat([padding, adjusted]);
}

test('fragmented padded legacy MOV is extracted intact after a legal 4104-byte free atom', async t => {
  const original = paddedLegacyMovie();
  const r = reader(original, 'video/quicktime', 3);
  const memory = collectingSink();
  await writeAlbumZip(plan([item(0, true)]), async () => r, memory.sink, noop, noop);
  const { rows } = inspectZip(memory.chunks);
  assert.equal(rows[0].name, 'media/001.mov');
  assert.equal(rows[0].method, 0);
  assert.equal(rows[0].size, 5581);
  assert.equal(rows[0].sha, createHash('sha256').update(original).digest('hex'));
  assert.equal(r.closes, 1);
  t.diagnostic('Python extracted ' + rows[0].size + ' legacy MOV bytes, SHA-256 ' + rows[0].sha);
});

test('fragmented mdat with an invalid tail or missing moov discards all provisional output', async () => {
  const mdat = Buffer.alloc(4104);
  mdat.writeUInt32BE(mdat.length);
  mdat.write('mdat', 4);
  // A complete movie header inside opaque payload cannot prove a top-level movie.
  const embeddedMovie = legacyMov.subarray(legacyMov.indexOf('moov') - 4);
  embeddedMovie.copy(mdat, 100);
  const free = Buffer.from([0, 0, 0, 8, 102, 114, 101, 101]);
  for (const tail of [Buffer.from('JUNKTAIL'), free]) {
    const r = reader(Buffer.concat([mdat, tail]), 'video/quicktime', 7);
    const memory = collectingSink();
    await assert.rejects(writeAlbumZip(plan([item(0, true)]), async () => r, memory.sink, noop, noop), AlbumContentChanged);
    assert.equal(memory.sink.disposals, 1);
    assert.equal(memory.sink.finishes, 0);
    assert.equal(r.closes, 1);
  }
});

test('fragmented branded video with an invalid final atom after its playable movie is discarded', async () => {
  for (const badTail of [Buffer.from([0, 0, 0]), Buffer.from('JUNKTAIL'), Buffer.from([0, 0, 0, 1, 102, 114, 101, 101])]) {
    const r = reader(Buffer.concat([mp4, badTail]), 'video/mp4', 3);
    const memory = collectingSink();
    await assert.rejects(writeAlbumZip(plan([item(0, true)]), async () => r, memory.sink, noop, noop), AlbumContentChanged);
    assert.equal(memory.sink.disposals, 1);
    assert.equal(memory.sink.finishes, 0);
    assert.equal(r.closes, 1);
  }
});


test('fragmented extended-size padding and a terminal size-zero movie preserve the complete stored original', async () => {
  const source = paddedLegacyMovie();
  source.writeUInt32BE(1, 0);
  source.writeBigUInt64BE(4104n, 8);
  const movie = source.indexOf('moov') - 4;
  assert.equal(movie + source.readUInt32BE(movie), source.length);
  source.writeUInt32BE(0, movie);
  const memory = collectingSink();
  await writeAlbumZip(plan([item(0, true)]), async () => reader(source, 'video/quicktime', 1), memory.sink, noop, noop);
  assert.equal(inspectZip(memory.chunks).rows[0].sha, createHash('sha256').update(source).digest('hex'));
});

test('positive QuickTime metadata cannot admit a later incompatible file-type atom', async () => {
  const padding = paddedLegacyMovie().subarray(0, 4104);
  const r = reader(Buffer.concat([padding, mp4]), 'video/quicktime', 5);
  const memory = collectingSink();
  await assert.rejects(writeAlbumZip(plan([item(0, true)]), async () => r, memory.sink, noop, noop), AlbumContentChanged);
  assert.ok(memory.chunks.some(b => b.length === 4096));
  assert.equal(memory.sink.finishes, 0);
  assert.equal(memory.sink.disposals, 1);
  assert.equal(r.closes, 1);
});

function item(index = 0, video = false): AlbumExportItem {
  const gallery = index % 2 === 0;
  const kind = video ? 'video' : 'photo';
  const bait = { filename: '../same.jpg', signedUrl: 'https://private.invalid/ticket', body: chatBait };
  return { evidence: { ...bait, kind, path: 'private-path/../same.jpg', rideId: 'private-ride', authorId: 'private-author',
    position: 0, ref: { kind: gallery ? 'gallery_media' : 'chat_media', targetId: 'private-item-' + index },
    group: { createdAt: postedAt, gallery, id: 'private-group' }, conversationId: gallery ? null : 'private-chat',
    messageId: gallery ? null : 'private-message', caption: gallery ? caption : null },
    presentation: { ...bait, kind, source: gallery ? 'album-upload' : 'ride-chat', postedAt,
      caption: gallery ? caption : null, credit: gallery ? credit : null } };
}
function plan(items: AlbumExportItem[] = [item()]): AlbumZipPlan {
  return { context: { mode: 'demo', ownerId: 'private-owner', approval: 'approved', memberStatus: 'full',
    rideId: 'private-ride', rideTitle: title, rideStartsAt: '2026-12-02T14:12:00Z', rideChatId: 'private-chat' },
    preparedAt: date, scope: 'selected', items };
}
function reader(data: Uint8Array = jpeg, contentType: string | null = 'image/jpeg', chunk = data.length) {
  let offset = 0;
  return { original: { kind: 'demo-file', objectId: 'private-object', revision: 'private-revision', bytes: data.length, contentType },
    contentType, expectedBytes: data.length, aborts: 0, closes: 0, reads: 0,
    async read() {
      this.reads++;
      if (offset === data.length) return null;
      const part = data.subarray(offset, offset + chunk);
      offset += part.length;
      return part;
    },
    abort() { this.aborts++; },
    async close() { this.closes++; },
  } satisfies AlbumByteReader & { aborts: number; closes: number; reads: number };
}
function collectingSink() {
  const chunks: Uint8Array[] = [];
  const archive = { bytes: 0, disposals: 0, async dispose() { this.disposals++; },
    async handoff() { return 'download-requested' as const; } } satisfies AlbumArtifact & { disposals: number };
  const sink = { finishes: 0, disposals: 0, async write(piece: Uint8Array) { chunks.push(piece.slice()); },
    async finish(bytes: number) {
      this.finishes++;
      archive.bytes = chunks.reduce((n, chunk) => n + chunk.length, 0);
      assert.equal(bytes, archive.bytes);
      return archive;
    },
    async dispose() { this.disposals++; },
  } satisfies AlbumSink & { finishes: number; disposals: number };
  return { chunks, archive, sink };
}
function gate() {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  return { pending, release };
}

function inspectZip(chunks: Uint8Array[]) {
  const dir = mkdtempSync(join(tmpdir(), 'rustnuts-zip-test-'));
  try {
    const path = join(dir, 'synthetic.zip');
    writeFileSync(path, Buffer.concat(chunks));
    const python = [
      'import hashlib, json, sys, zipfile, zlib',
      'with zipfile.ZipFile(sys.argv[1]) as z:',
      ' assert z.testzip() is None',
      ' rows = []',
      ' for info in z.infolist():',
      '  b = z.read(info)',
      '  assert info.CRC == (zlib.crc32(b) & 0xffffffff)',
      '  rows.append(dict(name=info.filename, size=info.file_size, method=info.compress_type, stamp=info.date_time, sha=hashlib.sha256(b).hexdigest()))',
      ' print(json.dumps(dict(rows=rows, manifest=json.loads(z.read("manifest.json")), text=z.read("Captions and credits.txt").decode("utf-8"))))',
    ].join('\n');
    return JSON.parse(execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', python, path], { encoding: 'utf8' })) as {
      rows: { name: string; size: number; method: number; stamp: number[]; sha: string }[];
      manifest: Record<string, unknown>; text: string;
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('an independent ZIP reader verifies stored originals, CRCs, safe names, private-field exclusions and both sidecars', async t => {
  const items = samples.map((s, i) => item(i, s.type.startsWith('video/')));
  const readers = samples.map(s => reader(s.data, s.type, 7));
  const { sink, archive, chunks } = collectingSink();
  const updates: AlbumWriteProgress[] = [];
  let index = 0;
  let remaining = ALBUM_EXPORT_LIMITS.mediaBytes;
  const writer: WriteAlbumZip = writeAlbumZip;
  const result = await writer(plan(items), async (wanted, room) => {
    assert.equal(wanted, items[index]);
    if (index) assert.equal(readers[index - 1].closes, 1);
    assert.equal(room, remaining);
    remaining -= samples[index].data.length;
    return readers[index++];
  }, sink, noop, x => updates.push({ ...x }));
  assert.equal(result, archive);
  assert.equal(sink.finishes, 1);
  assert.equal(sink.disposals, 0);
  assert.equal(archive.disposals, 0);
  assert.ok(readers.every(r => r.closes === 1));
  const { rows, manifest, text } = inspectZip(chunks);
  assert.deepEqual(rows.map(r => r.name), [...samples.map(s => s.file), 'manifest.json', 'Captions and credits.txt']);
  assert.ok(rows.every(r => r.method === 0));
  const stamp = new Date(date);
  assert.ok(rows.every(r => r.stamp.join() === [stamp.getFullYear(), stamp.getMonth() + 1, stamp.getDate(),
    stamp.getHours(), stamp.getMinutes(), stamp.getSeconds()].join()));
  for (const [i, { data }] of samples.entries()) {
    assert.equal(rows[i].sha, createHash('sha256').update(data).digest('hex'));
    assert.equal(rows[i].size, data.length);
  }
  assert.deepEqual(manifest, { schemaVersion: 1, albumTitle: title, rideDate: '2026-12-03', preparedAt: date,
    scope: 'selected', fileCount: 6, files: samples.map((s, i) => ({ file: s.file, bytes: s.data.length,
      kind: i < 3 ? 'photo' : 'video', source: i % 2 === 0 ? 'album-upload' : 'ride-chat', postedAt,
      credit: i % 2 === 0 ? credit : null, caption: i % 2 === 0 ? caption : null })) });
  const sidecars = JSON.stringify(manifest) + text;
  for (const forbidden of ['private-', '../same.jpg', 'private.invalid', chatBait]) assert.ok(!sidecars.includes(forbidden));
  assert.match(text, /Selected files/);
  assert.match(text, /2026-12-03|03\/12\/2026/);
  for (const s of samples) assert.ok(text.includes(s.file));
  assert.match(text, /Crête 🏍\n[ \t]+North/);
  assert.match(text, /Uploaded by[\s\S]*?Māra\n[ \t]+Second line/);
  assert.match(text, /Posted by[\s\S]*?Name unavailable/);
  assert.match(text, /First 📷\n[ \t]+Line two\n[ \t]+Line three/);
  assert.equal((text.match(/Caption\b/g) ?? []).length, 3);
  assert.ok(text.includes(postedAt));
  const size = samples.reduce((n, s) => n + s.data.length, 0);
  t.diagnostic('Python zipfile verified ' + rows.length + ' stored entries and their CRCs; ' + size
    + ' original media bytes, ' + archive.bytes + ' ZIP bytes.');
  assert.ok(updates.some(x => x.observedMediaBytes > 0 && x.completedFiles === 0));
  assert.deepEqual(updates.at(-1), { completedFiles: samples.length, observedMediaBytes: size, writtenZipBytes: archive.bytes });
  await result.dispose();
  assert.equal(archive.disposals, 1);
});

test('accepts 120 media plus two sidecars, and rejects empty or 121-item plans before opening a source', async () => {
  const items = Array.from({ length: 120 }, (_, i) => item(i));
  const pack = collectingSink();
  await writeAlbumZip({ ...plan(items), scope: 'full-captured' }, async () => reader(), pack.sink, noop, noop);
  const parsed = inspectZip(pack.chunks);
  assert.equal(parsed.rows.length, 122);
  assert.equal(parsed.rows[119].name, 'media/120.jpg');
  assert.equal(parsed.manifest.scope, 'full-captured');
  assert.match(parsed.text, /Full captured album/);
  for (const count of [0, 121]) {
    const { sink } = collectingSink();
    let opens = 0;
    await assert.rejects(writeAlbumZip(plan(Array.from({ length: count }, () => item())), async () => { opens++; return reader(); },
      sink, noop, noop));
    assert.equal(opens, 0);
    assert.equal(sink.disposals, 1);
    assert.equal(sink.finishes, 0);
  }
});

test('media limits allow equality, charge observed excess before writing, and pass remaining admission to open', async () => {
  const size = jpeg.length;
  for (const kind of ['file', 'media'] as const) {
    const count = kind === 'file' ? 1 : 2;
    const items = Array.from({ length: count }, (_, i) => item(i));
    const cap = { fileBytes: size, mediaBytes: size * count };
    const good = collectingSink();
    await writeAlbumZip(plan(items), async () => reader(), good.sink, noop, noop, cap);
    assert.equal(good.sink.finishes, 1);
    const bad = collectingSink();
    const extra = reader(Buffer.concat([jpeg, Buffer.from([0x71])]), 'image/jpeg', size);
    extra.expectedBytes = extra.original.bytes = size; // Unexpected trailing byte despite an admitted length.
    const rooms: number[] = [];
    await assert.rejects(writeAlbumZip(plan(items), async (_item, room) => {
      rooms.push(room);
      return rooms.length === count ? extra : reader();
    }, bad.sink, noop, noop, { ...cap, fileBytes: kind === 'media' ? size + 1 : size }),
    err => err instanceof AlbumSizeLimit && err.kind === kind && err.observedBytes === size * count + 1 && err.limitBytes === size * count);
    assert.deepEqual(rooms, count === 1 ? [size] : [2 * size, size]);
    assert.ok(!bad.chunks.some(piece => piece.length === 1 && piece[0] === 0x71));
    assert.equal(bad.sink.finishes, 0);
    assert.equal(bad.sink.disposals, 1);
    assert.equal(extra.closes, 1);
  }
});

test('the overhead ceiling charges UTF-8 sidecars, headers, descriptors and the final central directory up to equality', async () => {
  const write = (budget: number | undefined, sink: AlbumSink) =>
    writeAlbumZip(plan(), async () => reader(), sink, noop, noop, { overheadBytes: budget });
  const baseline = collectingSink();
  const overhead = (await write(undefined, baseline.sink)).bytes - jpeg.length;
  const exact = collectingSink();
  assert.equal((await write(overhead, exact.sink)).bytes, overhead + jpeg.length);
  const bad = collectingSink();
  await assert.rejects(write(overhead - 1, bad.sink), err => err instanceof AlbumSizeLimit && err.kind === 'overhead'
    && err.observedBytes === overhead && err.limitBytes === overhead - 1);
  assert.ok(bad.chunks.reduce((n, b) => n + b.length, 0) <= jpeg.length + overhead - 1);
  assert.equal(bad.sink.finishes, 0);
  assert.equal(bad.sink.disposals, 1);
});

test('malformed byte streams, evidence mismatches and contradictory MIME/container claims close and discard', async () => {
  const empty = reader(Buffer.alloc(0));
  const truncated = reader(jpeg);
  truncated.expectedBytes = truncated.original.bytes = jpeg.length + 1;
  const excess = reader(jpeg);
  excess.expectedBytes = excess.original.bytes = jpeg.length - 1;
  const changedSize = reader(jpeg);
  changedSize.original.bytes++;
  const badChunk = reader(jpeg);
  badChunk.read = async () => new Uint8Array();
  const wrongChunk = reader(jpeg);
  wrongChunk.read = async () => 'bad' as unknown as Uint8Array;
  const wrongInspected = reader(jpeg);
  wrongInspected.original.contentType = 'image/png';
  const invalidAtom = Buffer.from(mp4);
  invalidAtom.writeUInt32BE(mp4.length + 4, 0);
  const alienBrand = Buffer.from(mp4);
  alienBrand.write('avif', 8);
  const fakeWebp = Buffer.from(webp);
  fakeWebp.write('JUNK', 12);
  for (const [r, video] of [[empty, false], [truncated, false], [excess, false], [changedSize, false], [badChunk, false],
    [wrongChunk, false], [wrongInspected, false], [reader(png, 'image/jpeg'), false], [reader(webp, 'image/webp'), true],
    [reader(mp4, 'video/quicktime'), true], [reader(legacyMov, 'video/mp4'), true], [reader(invalidAtom, 'video/mp4'), true],
    [reader(alienBrand, 'video/mp4'), true], [reader(fakeWebp, 'image/webp'), false],
    [reader(Buffer.from('junk JPEG or movie data'), 'video/quicktime'), true]] as const) {
    const { sink } = collectingSink();
    await assert.rejects(writeAlbumZip(plan([item(0, video)]), async () => r, sink, noop, noop), AlbumContentChanged);
    assert.equal(r.closes, 1);
    assert.equal(sink.disposals, 1);
    assert.equal(sink.finishes, 0);
  }
});

test('signature inspection handles fragmented prefixes and generic types without trusting a filename', async () => {
  const { chunks, sink } = collectingSink();
  await writeAlbumZip(plan([item(0, true), item(1)]), async wanted => wanted.evidence.kind === 'video'
    ? reader(mov, null, 1) : reader(png, 'application/octet-stream', 1), sink, noop, noop);
  assert.deepEqual(inspectZip(chunks).rows.slice(0, 2).map(r => r.name), ['media/001.mov', 'media/002.png']);
});

test('a slow sink bounds source read-ahead, piece sizes and concurrent writes across large and tiny chunks', async () => {
  const opened = gate(), drain = gate();
  const big = Buffer.alloc(3 * 256 * 1024 + 45);
  jpeg.copy(big);
  const first = reader(big, 'image/jpeg', big.length);
  const tiny = reader(big.subarray(0, 13021), 'image/jpeg', 1);
  const memory = collectingSink();
  let active = 0, maxActive = 0, largest = 0, sourceCount = 0;
  const sink = { ...memory.sink, async write(b: Uint8Array) {
    maxActive = Math.max(++active, maxActive);
    largest = Math.max(largest, b.length);
    if (b.length === 256 * 1024) { opened.release(); await drain.pending; }
    await memory.sink.write(b);
    active--;
  } };
  const work = writeAlbumZip(plan([item(), item(1)]), async () => {
    if (sourceCount++ === 0) return first;
    assert.equal(first.closes, 1);
    return tiny;
  }, sink, noop, noop);
  await opened.pending;
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(first.reads, 1);
  assert.equal(tiny.reads, 0);
  assert.equal(sourceCount, 1);
  drain.release();
  await work;
  assert.equal(maxActive, 1);
  assert.equal(largest, 256 * 1024);
  assert.equal(tiny.reads, 13022);
  assert.equal(tiny.closes, 1);
  const rows = inspectZip(memory.chunks).rows;
  assert.equal(rows[0].sha, createHash('sha256').update(big).digest('hex'));
  assert.equal(rows[1].sha, createHash('sha256').update(big.subarray(0, 13021)).digest('hex'));
});

test('long member text remains exact in JSON and every multiline value is indented even across encoding blocks', async () => {
  const long = 'x'.repeat(8191) + '📷' + '"\\\u0000' + '\r\nNorth\n' + 'y'.repeat(8200) + '\u2029South';
  const upload = item(), chat = item(1);
  const p = plan([{ ...upload, presentation: { ...upload.presentation, caption: long } },
    { ...chat, presentation: { ...chat.presentation, caption: chatBait } }]);
  const memory = collectingSink();
  await writeAlbumZip(p, async () => reader(), memory.sink, noop, noop);
  const { manifest, text } = inspectZip(memory.chunks);
  const rows = manifest.files as { caption: string | null }[];
  assert.equal(rows[0].caption, long);
  assert.equal(rows[1].caption, null);
  assert.match(text, /📷"\\\u0000\n[ \t]+North\n[ \t]+y/);
  assert.match(text, /y\n[ \t]+South/);
  assert.ok(!text.includes(chatBait));
});

test('late exact rejection when opening the last item disposes all earlier writes', async () => {
  const memory = collectingSink();
  const first = reader();
  let opens = 0;
  await assert.rejects(writeAlbumZip(plan([item(), item(1)]), async () => {
    if (opens++) {
      assert.equal(first.closes, 1);
      assert.ok(memory.chunks.length);
      throw new AlbumContentChanged();
    }
    return first;
  }, memory.sink, noop, noop), AlbumContentChanged);
  assert.equal(memory.sink.disposals, 1);
  assert.equal(memory.sink.finishes, 0);
});

test('a last-source read, entry descriptor, reader close, central-directory write or finish error discards the package', async () => {
  for (const fault of ['read', 'descriptor', 'close', 'directory', 'finish']) {
    const memory = collectingSink();
    const first = reader(), last = reader();
    let opens = 0;
    let completed = 0;
    const fail = () => { throw new Error('synthetic ' + fault); };
    if (fault === 'read') last.read = async () => fail();
    if (fault === 'close') last.close = async () => { last.closes++; fail(); };
    const sink = { ...memory.sink, async write(b: Uint8Array) {
      const signature = b.length >= 4 ? Buffer.from(b.subarray(0, 4)).toString('hex') : '';
      if ((fault === 'directory' && signature === '504b0102') || (fault === 'descriptor' && opens === 2 && signature === '504b0708')) fail();
      await memory.sink.write(b);
    }, async finish(n: number) {
      if (fault === 'finish') { this.finishes++; fail(); }
      return memory.sink.finish(n);
    } };
    await assert.rejects(writeAlbumZip(plan([item(), item(1)]), async () => ++opens === 1 ? first : last, sink, noop,
      state => { completed = state.completedFiles; }), /synthetic/);
    assert.equal(first.closes, 1);
    assert.equal(last.closes, 1);
    assert.equal(sink.disposals, 1);
    assert.equal(sink.finishes, fault === 'finish' ? 1 : 0);
    assert.equal(completed, fault === 'directory' || fault === 'finish' ? 2 : 1);
  }
});

test('guard retirement at pending open, read, drain or finish cleans the late resource and suppresses subsequent progress', async () => {
  for (const when of ['open', 'read', 'write', 'finish']) {
    const entered = gate(), resume = gate();
    const pause = async (stage: string) => { if (stage === when) { entered.release(); await resume.pending; } };
    let retired = false, reports = 0;
    const guard = () => { if (retired) throw new Error('retired'); };
    const r = reader();
    const read = r.read.bind(r);
    r.read = async () => { await pause('read'); return read(); };
    const memory = collectingSink();
    const sink = { ...memory.sink, async write(b: Uint8Array) { await pause('write'); await memory.sink.write(b); },
      async finish(n: number) { await pause('finish'); return memory.sink.finish(n); } };
    const work = writeAlbumZip(plan(), async () => { await pause('open'); return r; }, sink, guard, () => reports++);
    await entered.pending;
    const before = reports;
    retired = true;
    resume.release();
    await assert.rejects(work, /retired/);
    assert.equal(reports, before);
    assert.equal(r.closes, 1);
    assert.equal(memory.sink.finishes, when === 'finish' ? 1 : 0);
    assert.equal(sink.disposals, when === 'finish' ? 0 : 1);
    assert.equal(memory.archive.disposals, when === 'finish' ? 1 : 0);
  }
});

test('a measured-length mismatch disposes the finished artifact and prevents ownership transfer', async () => {
  const memory = collectingSink();
  const sink = { ...memory.sink, async finish(n: number) {
    const a = await memory.sink.finish(n);
    a.bytes++;
    return a;
  } };
  await assert.rejects(writeAlbumZip(plan(), async () => reader(), sink, noop, noop));
  assert.equal(memory.sink.finishes, 1);
  assert.equal(sink.disposals, 0);
  assert.equal(memory.archive.disposals, 1);
});

test('an explicit MP4-compatible brand identifies a video with an unrecognised major brand; padding plus lone mdat is not a legacy movie', async () => {
  const compatible = Buffer.from(mp4);
  compatible.write('xyzz', 8); // The file-type atom still explicitly declares mp41 compatibility.
  const good = collectingSink();
  await writeAlbumZip(plan([item(0, true)]), async () => reader(compatible, 'video/mp4'), good.sink, noop, noop);
  assert.equal(inspectZip(good.chunks).rows[0].name, 'media/001.mp4');
  const mdatOffset = legacyMov.indexOf(Buffer.from('mdat')) - 4;
  const onlyData = legacyMov.subarray(0, mdatOffset + legacyMov.readUInt32BE(mdatOffset));
  const bad = collectingSink();
  await assert.rejects(writeAlbumZip(plan([item(0, true)]), async () => reader(onlyData, 'video/quicktime'),
    bad.sink, noop, noop), AlbumContentChanged);
  assert.equal(bad.sink.disposals, 1);
});

test('production limits accept 50 MiB per file and 128 MiB total, gate one-byte-over declarations, and enforce the 1 MiB overhead allowance', async t => {
  const MiB = 1024 * 1024;
  const sizes = [50 * MiB, 50 * MiB, 28 * MiB];
  const reusable = Buffer.alloc(256 * 1024);
  jpeg.copy(reusable);
  let opened = 0, closed = 0, counted = 0;
  const result = await writeAlbumZip(plan(sizes.map((_, i) => item(i))), async (_item, available) => {
    const size = sizes[opened++];
    assert.equal(closed, opened - 1);
    assert.equal(available, 128 * MiB - sizes.slice(0, closed).reduce((n, v) => n + v, 0));
    let left = size;
    const stream = reader();
    stream.expectedBytes = stream.original.bytes = size;
    stream.read = async () => {
      if (!left) return null;
      const bytes = reusable.subarray(0, Math.min(left, reusable.length));
      left -= bytes.length;
      return bytes;
    };
    stream.close = async () => { closed++; };
    return stream;
  }, { async write(bytes) { assert.ok(bytes.length <= 256 * 1024); counted += bytes.length; },
    async finish(expected) {
      assert.equal(expected, counted);
      return { bytes: counted, async dispose() {}, async handoff() { throw new Error('unused'); } };
    }, async dispose() {} }, noop, noop);
  assert.equal(closed, 3);
  assert.ok(result.bytes > 128 * MiB && result.bytes <= 129 * MiB);
  t.diagnostic('Counting sink drained ' + result.bytes + ' ZIP bytes for exactly ' + (128 * MiB) + ' media bytes.');
  const excessive = reader();
  excessive.expectedBytes = excessive.original.bytes = 50 * MiB + 1;
  const bad = collectingSink();
  await assert.rejects(writeAlbumZip(plan(), async () => excessive, bad.sink, noop, noop, { fileBytes: 51 * MiB }),
    e => e instanceof AlbumSizeLimit && e.kind === 'file' && e.limitBytes === 50 * MiB);
  assert.equal(excessive.reads, 0);
  assert.equal(excessive.closes, 1);
  const largeCaption = item();
  const oversizedText = { ...largeCaption, presentation: { ...largeCaption.presentation, caption: '📷'.repeat(MiB / 4) } };
  const meta = collectingSink();
  await assert.rejects(writeAlbumZip(plan([oversizedText]), async () => reader(), meta.sink, noop, noop, { overheadBytes: 2 * MiB }),
    e => e instanceof AlbumSizeLimit && e.kind === 'overhead' && e.limitBytes === MiB);
  assert.ok(meta.chunks.reduce((n, b) => n + b.length, 0) - jpeg.length <= MiB);
  assert.equal(meta.sink.disposals, 1);
});

test('one-byte source fragments stop being pulled while an output write awaits its drain', async () => {
  const data = Buffer.alloc(18000);
  jpeg.copy(data);
  const r = reader(data, 'image/jpeg', 1);
  const entered = gate(), resume = gate();
  let first = true;
  const memory = collectingSink();
  const sink = { ...memory.sink, async write(b: Uint8Array) {
    if (first) { first = false; entered.release(); await resume.pending; }
    await memory.sink.write(b);
  } };
  const packing = writeAlbumZip(plan(), async () => r, sink, noop, noop);
  await entered.pending;
  const readsAtDrain = r.reads;
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(r.reads, readsAtDrain);
  assert.ok(readsAtDrain < data.length);
  resume.release();
  await packing;
  assert.equal(r.closes, 1);
});
