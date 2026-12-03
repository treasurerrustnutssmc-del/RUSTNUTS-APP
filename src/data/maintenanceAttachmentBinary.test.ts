import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import test from 'node:test';
import {
  canonicaliseMaintenanceAttachment as canonicalise,
  MAINTENANCE_ATTACHMENT_BINARY_ERROR as INVALID,
  MAINTENANCE_ATTACHMENT_BINARY_MAX_BYTES as MAX_BYTES,
  MAINTENANCE_ATTACHMENT_JPEG_MAX_SIDE as MAX_SIDE,
} from '../../supabase/functions/_shared/maintenanceAttachmentBinary';
import { sanitiseRecognitionJpeg } from '../../supabase/functions/_shared/guestRecognitionJpeg';

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`./fixtures/maintenanceAttachments/${name}`, import.meta.url)));
const join = (...parts: Uint8Array[]): Uint8Array => new Uint8Array(Buffer.concat(parts));
const ascii = (value: string): Uint8Array => new Uint8Array(Buffer.from(value, 'latin1'));
const text = (value: Uint8Array): string => Buffer.from(value).toString('latin1');
const digest = (value: Uint8Array): string => createHash('sha256').update(value).digest('hex');
const rejected = (bytes: Uint8Array, contentType = 'image/jpeg') => assert.throws(() => canonicalise(bytes, contentType), { message: INVALID });
const jpegClean = (name: string): Uint8Array => {
  const source = fixture(name);
  // The fixture generator writes exactly one known 18-byte JFIF APP0 segment.
  assert.deepEqual([...source.subarray(2, 6)], [255, 224, 0, 16]);
  return join(source.subarray(0, 2), source.subarray(20));
};
const segment = (marker: number, body: Uint8Array): Uint8Array => join(new Uint8Array([255, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body);
const change = (bytes: Uint8Array, from: string, to: string): Uint8Array => {
  const source = text(bytes);
  assert.ok(source.includes(from), `fixture contains ${from}`);
  return ascii(source.replace(from, to));
};
const withFrame = (mutate: (bytes: Uint8Array, offset: number) => void): Uint8Array => {
  const bytes = fixture('receipt-baseline.jpg');
  const at = Buffer.from(bytes).indexOf(Buffer.from([255, 192]));
  assert.ok(at > 0);
  mutate(bytes, at);
  return bytes;
};
const paddedJpeg = (length: number): Uint8Array => {
  const source = fixture('receipt-baseline.jpg');
  let remaining = length - source.length;
  const metadata: Uint8Array[] = [];
  while (remaining > 0) {
    let size = Math.min(remaining, 65537);
    if (remaining > size && remaining - size < 4) size -= 4 - (remaining - size);
    assert.ok(size >= 4);
    metadata.push(segment(0xe1, new Uint8Array(size - 4)));
    remaining -= size;
  }
  return join(source.subarray(0, 2), ...metadata, source.subarray(2));
};
const paddedPdf = (length: number): Uint8Array => {
  const source = text(fixture('receipt-table.pdf'));
  const at = source.indexOf('xref\n');
  const suffix = source.slice(at);
  let padding = length - source.length;
  let result = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    result = source.slice(0, at) + ' '.repeat(padding) + suffix.replace(/startxref\n\d+/, `startxref\n${at + padding}`);
    if (result.length === length) return ascii(result);
    padding += length - result.length;
  }
  throw new Error('could not pad fixture');
};

test('attachment bounds are measured bytes and a 4096-pixel longest side', () => {
  assert.equal(MAX_BYTES, 10_485_760);
  assert.equal(MAX_SIDE, 4096);
});

test('a capped JPEG with many tiny legal markers canonicalises within a bounded worker heap', { timeout: 15000 }, async () => {
  const photo = fixture('receipt-baseline.jpg'), count = Math.floor((MAX_BYTES - photo.length) / 6);
  const bytes = new Uint8Array(photo.length + count * 6), marker = new Uint8Array([255, 221, 0, 4, 0, 0]);
  bytes.set(photo.subarray(0, 2));
  for (let i = 0; i < count; i++) bytes.set(marker, 2 + i * 6);
  bytes.set(photo.subarray(2), 2 + count * 6);
  const expected = join(bytes.subarray(0, 2 + count * 6), photo.subarray(20));
  const module = fileURLToPath(new URL('../../supabase/functions/_shared/maintenanceAttachmentBinary.ts', import.meta.url));
  const worker = new Worker(`
    require('tsx/cjs');
    const { parentPort, workerData } = require('node:worker_threads');
    const { createHash } = require('node:crypto');
    const { canonicaliseMaintenanceAttachment } = require(workerData.module);
    const result = canonicaliseMaintenanceAttachment(new Uint8Array(workerData.bytes), 'image/jpeg');
    parentPort.postMessage({ size: result.bytes.length, hash: createHash('sha256').update(result.bytes).digest('hex') });
  `, { eval: true, resourceLimits: { maxOldGenerationSizeMb: 64 }, workerData: { bytes: bytes.buffer, module }, transferList: [bytes.buffer] });
  try {
    const result = await new Promise<{ size: number; hash: string }>((resolve, reject) => {
      worker.once('message', resolve); worker.once('error', reject);
      worker.once('exit', code => { if (code) reject(new Error(`Canonicalisation worker exited ${code}`)); });
    });
    assert.deepEqual(result, { size: expected.length, hash: digest(expected) });
  } finally { await worker.terminate(); }
});

for (const [name, expectedHash] of [
  ['receipt-baseline.jpg', 'fad21560548bf509239433bf98c90465c354afe1ea31557254acc51c773f16e3'],
  ['receipt-progressive.jpg', 'c0adc724ba02e1368725a98071b603086eb9c2ca235897b800780fdf99e23e7f'],
]) {
  test(`canonicalises real ${name} without changing image markers or entropy`, () => {
    const source = fixture(name);
    const result = canonicalise(source, 'image/jpeg');
    assert.equal(result.contentType, 'image/jpeg');
    assert.ok('width' in result);
    assert.equal(result.width, 320);
    assert.equal(result.height, 180);
    assert.deepEqual(result.bytes, jpegClean(name));
    assert.equal(digest(result.bytes), expectedHash);
    assert.notEqual(digest(source), expectedHash);
    assert.deepEqual(result.bytes, sanitiseRecognitionJpeg(source).bytes);
  });
}

test('accepts a real 4096-wide JPEG while recognition keeps its existing 2048 bound', () => {
  const result = canonicalise(fixture('boundary-4096.jpg'), 'image/jpeg');
  assert.ok('width' in result);
  assert.equal(result.width, 4096);
  assert.equal(result.height, 2);
  assert.equal(digest(result.bytes), '56c091740461067d284627b4f5f650c500adf2eaaba2258ea0d6d0a3bf18d3e1');
  assert.throws(() => sanitiseRecognitionJpeg(fixture('boundary-4096.jpg')), /2048/);
});

test('strips every APP and comment segment, including segments following image entropy', () => {
  const source = fixture('receipt-progressive.jpg');
  const privateText = ascii('PRIVATE EXIF GPS XMP COMMENT');
  const metadata = join(...Array.from({ length: 16 }, (_, index) => segment(0xe0 + index, privateText)), segment(0xfe, privateText));
  const decorated = join(source.subarray(0, 2), metadata, source.subarray(2, -2), metadata, source.subarray(-2));
  const result = canonicalise(decorated, 'image/jpeg');
  assert.deepEqual(result.bytes, jpegClean('receipt-progressive.jpg'));
  assert.equal(text(result.bytes).includes('PRIVATE'), false);
});

test('rejects over-bound and zero JPEG dimensions, unsupported frames and non-8-bit samples', () => {
  for (const source of [
    withFrame((bytes, at) => { bytes[at + 7] = 16; bytes[at + 8] = 1; }),
    withFrame((bytes, at) => { bytes[at + 5] = 16; bytes[at + 6] = 1; }),
    withFrame((bytes, at) => { bytes[at + 7] = 0; bytes[at + 8] = 0; }),
    withFrame((bytes, at) => { bytes[at + 5] = 0; bytes[at + 6] = 0; }),
    withFrame((bytes, at) => { bytes[at + 1] = 0xc1; }),
    withFrame((bytes, at) => { bytes[at + 4] = 12; }),
  ]) rejected(source);
});

test('rejects every truncated prefix of a real JPEG and payload after its EOI', () => {
  const source = fixture('boundary-4096.jpg');
  for (let length = 0; length < source.length; length++) rejected(source.subarray(0, length));
  rejected(join(source, ascii('extra')));
  rejected(join(source, new Uint8Array([0])));
  rejected(join(source.subarray(0, 2), new Uint8Array([255, 225, 0, 1]), source.subarray(2)));
});

test('accepts the exact prepared JPEG byte cap and rejects larger input before metadata stripping', () => {
  const exact = paddedJpeg(MAX_BYTES);
  assert.equal(exact.byteLength, MAX_BYTES);
  assert.deepEqual(canonicalise(exact, 'image/jpeg').bytes, jpegClean('receipt-baseline.jpg'));
  rejected(paddedJpeg(MAX_BYTES + 1));
});

test('rejects empty bodies, unsupported or non-exact MIME and MIME/header mismatches', () => {
  for (const mime of ['image/jpeg', 'application/pdf', 'image/png', 'image/jpg', '', 'IMAGE/JPEG', 'application/pdf; charset=utf-8']) rejected(new Uint8Array(), mime);
  for (const mime of ['image/png', 'image/jpg', '', 'IMAGE/JPEG', 'image/jpeg; charset=utf-8']) rejected(fixture('receipt-baseline.jpg'), mime);
  assert.throws(() => canonicalise(fixture('receipt-baseline.jpg'), undefined as unknown as string), { message: INVALID });
  rejected(fixture('receipt-table.pdf'));
  rejected(fixture('receipt-baseline.jpg'), 'application/pdf');
});

for (const [name, expectedHash] of [
  ['receipt-table.pdf', '3c5a0a49d07f200390775de9feeb9ffa04b417a7536b597f6b7bbc452b4217e7'],
  ['receipt-stream.pdf', '006d79a93f03210d5b3ff14e526276fa7a9293645ac6eeddd9abee8db99f2d02'],
]) {
  test(`retains all original bytes of real ${name}`, () => {
    const source = fixture(name);
    const result = canonicalise(source, 'application/pdf');
    assert.equal(result.contentType, 'application/pdf');
    assert.equal('width' in result, false);
    assert.equal('height' in result, false);
    assert.deepEqual(result.bytes, source);
    assert.equal(digest(result.bytes), expectedHash);
  });
}

test('accepts PDF header versions 1.0 through 1.7 and 2.0 plus terminal PDF whitespace', () => {
  const source = fixture('receipt-table.pdf');
  for (const version of ['1.0', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '2.0']) {
    const bytes = join(change(source, '%PDF-1.7', `%PDF-${version}`), new Uint8Array([0, 9, 10, 12, 13, 32]));
    assert.deepEqual(canonicalise(bytes, 'application/pdf').bytes, bytes);
  }
});

test('rejects invalid PDF headers, incomplete files and non-whitespace following the final EOF', () => {
  const source = fixture('receipt-table.pdf');
  for (const bytes of [
    change(source, '%PDF-', '%BAD-'), change(source, '1.7', '1.8'), change(source, '1.7', '2.1'),
    change(source, '%PDF-1.7\n', '%PDF-1.7x'), join(ascii('prefix'), source),
    join(source, ascii('payload')), join(source, new Uint8Array([255])),
  ]) rejected(bytes, 'application/pdf');
  for (let length = 0; length < source.length - 1; length++) rejected(source.subarray(0, length), 'application/pdf');
});

test('requires the terminal startxref to identify a bounded cross-reference section', () => {
  const source = fixture('receipt-table.pdf');
  const offset = /startxref\n(\d+)/.exec(text(source))![1];
  for (const bytes of [
    change(source, 'startxref', 'wrongxref'), change(source, `startxref\n${offset}`, 'startxref\n0'),
    change(source, `startxref\n${offset}`, 'startxref\n9999999999999999999999999999999'),
    change(source, `startxref\n${offset}`, `startxref\n-${offset}`),
    change(source, `startxref\n${offset}`, `startxref\n${Number(offset) + 1}`),
    change(source, 'xref\n0 6', 'xxxx\n0 6'), change(source, '%%EOF', '%EOF'),
  ]) rejected(bytes, 'application/pdf');
});

test('requires bounded classic xref entries and actual trailer Size and Root markers', () => {
  const source = fixture('receipt-table.pdf');
  for (const bytes of [
    change(source, '0 6\n', '0 7\n'), change(source, '0000000000 65535 f', '0000000000 65535 x'),
    change(source, '0000000015 00000 n', '9999999999 00000 n'),
    change(source, 'trailer', 'missing'), change(source, '/Size 6', '/Size 0'),
    change(source, '/Root 1 0 R', '/Root 1 0 X'), change(source, '/Root 1 0 R', '/Note (/Root 1 0 R)'),
    change(source, '/Root 1 0 R', '% /Root 1 0 R\n'),
    change(source, '/Size 6', '/Size 6 /Size 0'),
  ]) rejected(bytes, 'application/pdf');
});

test('requires xref stream dictionary, bounded Length, W and end markers without decoding content', () => {
  const source = fixture('receipt-stream.pdf');
  const offset = Number(/startxref\n(\d+)/.exec(text(source))![1]);
  for (const bytes of [
    change(source, '/Type /XRef', '/Type /Other'), change(source, '/Type /XRef', '/Note (/Type /XRef)'),
    change(source, '/W [1 4 2]', '/W [1 4]'), change(source, '/W [1 4 2]', '/W [0 0 0]'),
    change(source, '/Size 7', '/Size 0'), change(source, '/Length 49', '/Length 48'),
    change(source, '/Length 49', '/Length 9999999999'),
    change(source, 'endstream\nendobj\nstartxref', 'badstream\nendobj\nstartxref'), change(source, 'endobj\nstartxref', 'badobj\nstartxref'),
    change(source, '6 0 obj', '6 0 xxx'),
    change(source, `startxref\n${offset}`, `startxref\n${offset - 1}`),
  ]) rejected(bytes, 'application/pdf');
});

test('permits ordinary PDF comments and nested trailer values without confusing structural keys', () => {
  const source = fixture('receipt-table.pdf');
  const bytes = change(source, '/Size 6 /Root 1 0 R', '/Size 6 % a synthetic note\n/Root 1 0 R /ID [<abcd> <1234>] /Custom << /Size 0 /Note (a \\(literal\\) /Root 9 0 R) >>');
  assert.deepEqual(canonicalise(bytes, 'application/pdf').bytes, bytes);
});

test('accepts the exact PDF byte cap and rejects one byte over', () => {
  const exact = paddedPdf(MAX_BYTES);
  assert.equal(exact.byteLength, MAX_BYTES);
  assert.deepEqual(canonicalise(exact, 'application/pdf').bytes, exact);
  rejected(paddedPdf(MAX_BYTES + 1), 'application/pdf');
});

for (const [name, mime] of [
  ['receipt-baseline.jpg', 'image/jpeg'], ['receipt-progressive.jpg', 'image/jpeg'], ['receipt-table.pdf', 'application/pdf'], ['receipt-stream.pdf', 'application/pdf'],
]) {
  test(`${name} returns independent ordinary Uint8Array bytes and an idempotent digest input`, () => {
    const source = fixture(name);
    const parentBuffer = Buffer.concat([Buffer.from([99]), source, Buffer.from([98])]);
    const input = parentBuffer.subarray(1, -1);
    const once = canonicalise(input, mime);
    const twice = canonicalise(once.bytes, once.contentType);
    assert.equal(Buffer.isBuffer(once.bytes), false);
    assert.notEqual(once.bytes.buffer, input.buffer);
    assert.notEqual(twice.bytes.buffer, once.bytes.buffer);
    assert.deepEqual(twice, once);
    assert.equal(digest(twice.bytes), digest(once.bytes));
    const first = once.bytes[0];
    input[0] ^= 255;
    assert.equal(once.bytes[0], first);
    once.bytes[0] ^= 255;
    assert.equal(twice.bytes[0], first);
    assert.equal(parentBuffer[0], 99);
    assert.equal(parentBuffer[parentBuffer.length - 1], 98);
  });
}
