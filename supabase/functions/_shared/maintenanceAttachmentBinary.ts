import { canonicaliseBoundedJpeg } from './boundedJpeg.ts';

export const MAINTENANCE_ATTACHMENT_BINARY_MAX_BYTES = 10 * 1024 * 1024;
export const MAINTENANCE_ATTACHMENT_JPEG_MAX_SIDE = 4096;
export const MAINTENANCE_ATTACHMENT_BINARY_ERROR = 'Choose a JPEG photo or PDF receipt up to 10 MiB.';

export type CanonicalMaintenanceAttachment =
  | { bytes: Uint8Array; contentType: 'image/jpeg'; width: number; height: number }
  | { bytes: Uint8Array; contentType: 'application/pdf' };

const bad = (): never => { throw new Error(MAINTENANCE_ATTACHMENT_BINARY_ERROR); };
const white = (byte: number): boolean => byte === 0 || byte === 9 || byte === 10 || byte === 12 || byte === 13 || byte === 32;
const digit = (byte: number): boolean => byte >= 48 && byte <= 57;
const delimiter = (byte: number): boolean => white(byte) || [40, 41, 60, 62, 91, 93, 123, 125, 47, 37].includes(byte);
const positiveInteger = (value: PdfValue | undefined): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const bytesText = (bytes: Uint8Array, start: number, end: number): string => {
  let value = '';
  for (let at = start; at < end; at++) value += String.fromCharCode(bytes[at]);
  return value;
};

type PdfReference = { object: number; generation: number };
type PdfValue = string | number | PdfReference | PdfValue[] | Map<string, PdfValue>;

/** Only the final cross-reference dictionary is parsed. Content streams are never decoded.
 * Depth/token caps keep hostile dictionary nesting bounded independently of the file cap. */
class PdfMarkers {
  at: number;
  private pending: string[] = [];
  private tokens = 0;

  constructor(readonly bytes: Uint8Array, start: number, readonly end: number) { this.at = start; }

  space(): void {
    while (this.at < this.end) {
      if (white(this.bytes[this.at])) { this.at++; continue; }
      if (this.bytes[this.at] !== 37) break;
      while (this.at < this.end && this.bytes[this.at] !== 10 && this.bytes[this.at] !== 13) this.at++;
    }
  }

  private token(): string {
    this.space();
    if (this.at >= this.end || ++this.tokens > 32768) return bad();
    const first = this.bytes[this.at++];
    if (first === 40) {
      let depth = 1;
      while (this.at < this.end && depth) {
        const byte = this.bytes[this.at++];
        if (byte === 92) this.at++;
        else if (byte === 40) { if (++depth > 32) bad(); }
        else if (byte === 41) depth--;
      }
      if (depth || this.at > this.end) bad();
      return 'string';
    }
    if (first === 60) {
      if (this.bytes[this.at] === 60) { this.at++; return '<<'; }
      while (this.at < this.end && this.bytes[this.at] !== 62) {
        const byte = this.bytes[this.at++];
        if (!white(byte) && !/[0-9a-f]/i.test(String.fromCharCode(byte))) bad();
      }
      if (this.at >= this.end) bad();
      this.at++;
      return 'string';
    }
    if (first === 62) {
      if (this.bytes[this.at++] !== 62) bad();
      return '>>';
    }
    if (first === 91 || first === 93) return String.fromCharCode(first);
    if (first !== 47 && delimiter(first)) return bad();
    const start = this.at - 1;
    while (this.at < this.end && !delimiter(this.bytes[this.at])) this.at++;
    if (this.at - start > 1024) bad();
    const value = bytesText(this.bytes, start, this.at);
    if (first !== 47) return value;
    if (/#(?![0-9a-f]{2})/i.test(value)) bad();
    return value.replace(/#([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  }

  peek(index = 0): string {
    while (this.pending.length <= index) this.pending.push(this.token());
    return this.pending[index];
  }

  take(): string { return this.pending.length ? this.pending.shift()! : this.token(); }

  value(depth = 0): PdfValue {
    if (depth > 32) return bad();
    const token = this.take();
    if (token === '<<') {
      const values = new Map<string, PdfValue>();
      while (this.peek() !== '>>') {
        const key = this.take();
        if (!key.startsWith('/') || values.has(key)) bad();
        values.set(key, this.value(depth + 1));
      }
      this.take();
      return values;
    }
    if (token === '[') {
      const values: PdfValue[] = [];
      while (this.peek() !== ']') values.push(this.value(depth + 1));
      this.take();
      return values;
    }
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token)) {
      const number = Number(token);
      if (!Number.isFinite(number)) bad();
      if (/^\d+$/.test(token) && /^\d+$/.test(this.peek()) && this.peek(1) === 'R') {
        const generation = Number(this.take()); this.take();
        if (!Number.isSafeInteger(number) || !number || !Number.isInteger(generation) || generation > 65535) bad();
        return { object: number, generation };
      }
      return number;
    }
    if (token.startsWith('/') || ['string', 'true', 'false', 'null'].includes(token)) return token;
    return bad();
  }
}

function reference(value: PdfValue | undefined, size: number): boolean {
  return !!value && typeof value === 'object' && 'object' in value && value.object > 0 && value.object < size;
}

function dictionary(reader: PdfMarkers): Map<string, PdfValue> {
  const value = reader.value();
  if (!(value instanceof Map)) return bad();
  const size = value.get('/Size');
  if (!positiveInteger(size) || !reference(value.get('/Root'), size)) bad();
  return value;
}

function pdfLine(bytes: Uint8Array, cursor: { at: number }, end: number): string {
  const start = cursor.at;
  while (cursor.at < end && bytes[cursor.at] !== 10 && bytes[cursor.at] !== 13) cursor.at++;
  if (cursor.at === end || cursor.at - start > 128) return bad();
  const line = bytesText(bytes, start, cursor.at);
  if (bytes[cursor.at++] === 13 && bytes[cursor.at] === 10) cursor.at++;
  return line;
}

function checkPdf(input: Uint8Array): void {
  if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(bytesText(input, 0, Math.min(input.length, 9)))) bad();
  let end = input.length;
  while (end && white(input[end - 1])) end--;
  if (bytesText(input, end - 5, end) !== '%%EOF') bad();
  end -= 5;
  if (!white(input[end - 1])) bad();
  while (end && white(input[end - 1])) end--;
  const numberEnd = end;
  while (end && digit(input[end - 1])) end--;
  if (end === numberEnd || numberEnd - end > 10 || !white(input[end - 1])) bad();
  const offset = Number(bytesText(input, end, numberEnd));
  while (end && white(input[end - 1])) end--;
  const startxref = end - 9;
  if (bytesText(input, startxref, end) !== 'startxref' || !white(input[startxref - 1]) || offset < 9 || offset >= startxref) bad();

  const reader = new PdfMarkers(input, offset, startxref);
  if (bytesText(input, offset, offset + 4) === 'xref') {
    if (!/^xref[ \t]*$/.test(pdfLine(input, reader, startxref))) bad();
    let highestObject = 0, entries = 0;
    while (bytesText(input, reader.at, reader.at + 7) !== 'trailer') {
      const section = /^(\d+) +(\d+)[ \t]*$/.exec(pdfLine(input, reader, startxref));
      if (!section) return bad();
      const first = Number(section[1]), count = Number(section[2]);
      if (!Number.isSafeInteger(first) || !count || count > input.length / 20 || first + count > Number.MAX_SAFE_INTEGER) bad();
      highestObject = Math.max(highestObject, first + count);
      for (let index = 0; index < count; index++) {
        const entry = /^(\d{10}) (\d{5}) ([fn]) ?$/.exec(pdfLine(input, reader, startxref));
        if (!entry || Number(entry[2]) > 65535 || (entry[3] === 'n' && (Number(entry[1]) < 9 || Number(entry[1]) >= offset))) bad();
        entries++;
      }
    }
    if (!entries || reader.take() !== 'trailer') bad();
    const values = dictionary(reader);
    if (Number(values.get('/Size')) < highestObject) bad();
  } else {
    if (!digit(input[offset])) bad();
    const object = reader.take(), generation = reader.take();
    if (!/^\d+$/.test(object) || Number(object) < 1 || !/^\d+$/.test(generation) || Number(generation) > 65535 || reader.take() !== 'obj') bad();
    const values = dictionary(reader);
    const widths = values.get('/W'), length = values.get('/Length');
    if (values.get('/Type') !== '/XRef' || Number(object) >= Number(values.get('/Size')) || !Array.isArray(widths) || widths.length !== 3 ||
      !widths.every(value => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 8) ||
      !widths.some(value => typeof value === 'number' && value > 0) || !positiveInteger(length) || length > input.length) bad();
    if (reader.take() !== 'stream') bad();
    if (input[reader.at] === 13) reader.at++;
    if (input[reader.at++] !== 10) bad();
    reader.at += length as number;
    if (reader.at >= startxref) bad();
    if (input[reader.at] === 13) reader.at++;
    if (input[reader.at] === 10) reader.at++;
    if (bytesText(input, reader.at, reader.at + 9) !== 'endstream' || reader.take() !== 'endstream' || reader.take() !== 'endobj') bad();
  }
  reader.space();
  if (reader.at !== startxref) bad();
}

/** Canonicalize once before capturing the immutable upload size/hash; repeat on the server.
 * Bounds apply to the prepared input and final bytes. JPEG APP/COM metadata is removed;
 * PDFs are copied exactly after bounded format-marker checks, never sanitized. Neither
 * JPEG entropy nor PDF content streams are decoded, and active PDF content is not removed. */
export function canonicaliseMaintenanceAttachment(
  input: Uint8Array,
  contentType: string,
): CanonicalMaintenanceAttachment {
  if (!(input instanceof Uint8Array) || !input.byteLength || input.byteLength > MAINTENANCE_ATTACHMENT_BINARY_MAX_BYTES) return bad();
  if (contentType === 'image/jpeg') {
    return {
      ...canonicaliseBoundedJpeg(input, {
        maxBytes: MAINTENANCE_ATTACHMENT_BINARY_MAX_BYTES,
        maxSide: MAINTENANCE_ATTACHMENT_JPEG_MAX_SIDE,
        error: MAINTENANCE_ATTACHMENT_BINARY_ERROR,
      }),
      contentType,
    };
  }
  if (contentType !== 'application/pdf') return bad();
  checkPdf(input);
  // Uint8Array#slice on a Node Buffer can alias its mutable backing store.
  return { bytes: new Uint8Array(input), contentType };
}
