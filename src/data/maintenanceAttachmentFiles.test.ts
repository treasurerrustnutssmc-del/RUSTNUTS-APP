import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { receiptPhotoDimensions, prepareReceipt, openedReceipt, RECEIPT_SOURCE_MAX_BYTES, RECEIPT_SOURCE_MAX_PIXELS } from './maintenanceAttachmentFiles.shared';
const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/maintenanceAttachments/${name}`, import.meta.url)));
const attachment = (bytes: Uint8Array) => ({ id: '10000000-0000-0000-0000-000000000001', bookId: '20000000-0000-0000-0000-000000000002', entryId: '30000000-0000-0000-0000-000000000003', name: 'Receipt.pdf', contentType: 'application/pdf' as const, byteSize: bytes.length, createdAt: '2026-12-03T12:00:00Z' });

test('photo preflight reads actual JPEG dimensions before any decoder', () => {
  for (const name of ['receipt-baseline.jpg', 'receipt-progressive.jpg']) assert.deepEqual(receiptPhotoDimensions(fixture(name)), { width: 320, height: 180 });
  assert.equal(RECEIPT_SOURCE_MAX_BYTES, 104857600); assert.equal(RECEIPT_SOURCE_MAX_PIXELS, 64000000);
});
test('photo preflight refuses corrupt, unsupported, truncated and over-64MP dimensions', () => {
  const bytes = fixture('receipt-baseline.jpg'), at = Buffer.from(bytes).indexOf(Buffer.from([255, 192]));
  for (const [width, height] of [[0, 180], [8001, 8000], [65535, 65535]]) {
    const changed = new Uint8Array(bytes); changed[at + 5] = height >> 8; changed[at + 6] = height & 255; changed[at + 7] = width >> 8; changed[at + 8] = width & 255;
    assert.throws(() => receiptPhotoDimensions(changed));
  }
  assert.throws(() => receiptPhotoDimensions(fixture('receipt-table.pdf')));
  assert.throws(() => receiptPhotoDimensions(bytes.subarray(0, at + 8)));
});
test('prepared bytes are canonical copied JPEG or original copied PDF with a clean label', () => {
  const jpeg = fixture('receipt-baseline.jpg'), pdf = fixture('receipt-table.pdf');
  const photo = prepareReceipt('../Receipt.jpg', 'image/jpeg', jpeg), document = prepareReceipt('  Receipt.pdf  ', 'application/pdf', pdf);
  assert.equal(photo.name, 'Receipt.jpg'); assert.equal(photo.bytes.length, jpeg.length - 18);
  assert.equal(document.name, 'Receipt.pdf'); assert.deepEqual(document.bytes, pdf); assert.notEqual(document.bytes.buffer, pdf.buffer);
});
test('opened receipt freezes metadata and rejects a changed declared body', () => {
  const bytes = fixture('receipt-table.pdf'), file = attachment(bytes), opened = openedReceipt(file, bytes);
  assert.ok(Object.isFrozen(opened.attachment)); assert.deepEqual(opened.bytes, bytes); assert.notEqual(opened.bytes.buffer, bytes.buffer);
  file.name = 'Changed.pdf'; assert.equal(opened.attachment.name, 'Receipt.pdf');
  assert.throws(() => openedReceipt({ ...file, byteSize: bytes.length + 1 }, bytes));
  assert.throws(() => openedReceipt({ ...file, id: '../private' }, bytes));
});
