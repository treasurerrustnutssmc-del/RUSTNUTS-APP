import { strToU8, Zip, ZipPassThrough } from 'fflate';
import { ALBUM_MAX_FILES, AlbumContentChanged, isAlbumInstant, type AlbumExportItem } from '../domain/albumExport';
import { melbourneDate } from '../domain/rides';
import { ALBUM_EXPORT_LIMITS, AlbumSizeLimit, type AlbumArtifact, type AlbumGuard,
  type AlbumSink, type AlbumWriteProgress, type AlbumZipPlan, type OpenAlbumItem } from './albumExportPorts';

const EMPTY = new Uint8Array(0);
const SIGNATURE_BYTES = 4096;
const TEXT_BLOCK = 8192;
const mime = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime' } as const;
type Format = keyof typeof mime;
type Budget = Partial<Record<'fileBytes' | 'mediaBytes' | 'overheadBytes', number>>;

function content(ok: unknown): asserts ok {
  if (!ok) throw new AlbumContentChanged();
}
function checkSize(kind: AlbumSizeLimit['kind'], observed: number, limit: number) {
  if (observed > limit) throw new AlbumSizeLimit(kind, observed, limit);
}
function fourCC(b: Uint8Array, offset: number): string {
  return String.fromCharCode(...b.subarray(offset, offset + 4));
}
function typeClaim(value: string | null) {
  if (value === null) return null;
  const type = value.split(';', 1)[0].trim().toLowerCase();
  return type === 'application/octet-stream' ? null : type;
}

type VideoFormat = 'mov' | 'mp4';
// Each request reads an absolute offset and at most eight bytes. Opaque payloads pass straight through.
type HeaderReads<T> = Generator<readonly [offset: number, bytes: 4 | 8], T, Uint8Array>;

function uint32(bytes: Uint8Array, at = 0) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(at);
}
function* atomHeader(start: number, limit: number): HeaderReads<{ type: string; body: number; end: number }> {
  content(start + 8 <= limit);
  const header = yield [start, 8];
  const type = fourCC(header, 4);
  let size = uint32(header);
  let body = start + 8;
  if (size === 1) {
    content(body + 8 <= limit);
    const extended = yield [body, 8];
    content(uint32(extended) === 0); // Every admitted file is below 2^32 bytes.
    size = uint32(extended, 4);
    body += 8;
  } else if (size === 0) {
    size = limit - start;
  }
  const end = start + size;
  content(end >= body && end <= limit);
  return { type, body, end };
}

function* fileType(body: number, end: number, claim: VideoFormat | null): HeaderReads<VideoFormat> {
  content(end - body >= 8 && (end - body) % 4 === 0);
  const major = fourCC(yield [body, 8], 0);
  // Image, audio and other related ISO containers also have an ftyp box.
  content(!/^(?:avi[fs]|hei[cfsmx]|hev[csx]|mif1|msf1|jp2 |jpx |M4A |M4B |3g..)$/.test(major));
  if (major === 'qt  ') return 'mov';
  let mp4 = /^(?:isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash)$/.test(major);
  let qt = false;
  for (let at = body + 8; at < end; at += 4) {
    if (mp4 && claim !== 'mov') return 'mp4';
    const brand = fourCC(yield [at, 4], 0);
    if (brand === 'qt  ') {
      qt = true;
      if (claim === 'mov') return 'mov';
    }
    if (brand === 'mp41' || brand === 'mp42') mp4 = true;
  }
  if (qt && !mp4) return 'mov';
  content(mp4);
  return 'mp4';
}

function* movieHeaders(total: number, claim: VideoFormat | null, identify: (kind: VideoFormat) => void): HeaderReads<void> {
  let branded = false, movie = false, mediaData = false;
  for (let start = 0; start < total;) {
    const atom = yield* atomHeader(start, total);
    if (atom.type === 'ftyp') {
      content(!branded && !movie && !mediaData);
      identify(yield* fileType(atom.body, atom.end, claim));
      branded = true;
    } else if (atom.type === 'moov') {
      let hasMovieChild = false;
      for (let at = atom.body; at < atom.end;) {
        const child = yield* atomHeader(at, atom.end);
        if (['mvhd', 'cmov', 'trak', 'rmra'].includes(child.type) && child.body < child.end) hasMovieChild = true;
        at = child.end;
      }
      content(hasMovieChild);
      movie = true;
    } else if (atom.type === 'mdat') {
      mediaData = true;
    }
    start = atom.end;
  }
  content(movie);
  if (!branded) {
    // Historical QuickTime lacks ftyp. Its other atom names are shared with ISO containers.
    content(claim === 'mov');
    identify('mov');
  }
}

function videoInspection(expected: number, claims: (string | null)[]) {
  let claim: VideoFormat | null = null;
  for (const type of claims) {
    if (type === null) continue;
    content(type === mime.mov || type === mime.mp4);
    const kind = type === mime.mov ? 'mov' : 'mp4';
    content(claim === null || claim === kind);
    claim = kind;
  }
  let format = claim;
  const scan = movieHeaders(expected, claim, kind => {
    content(claim === null || claim === kind);
    format = kind;
  });
  let request = scan.next();
  const header = new Uint8Array(8);
  let received = 0, filled = 0;
  return {
    accept(bytes: Uint8Array) {
      const end = received + bytes.length;
      while (!request.done) {
        const [offset, length] = request.value;
        const at = offset + filled;
        if (at >= end) break;
        const count = Math.min(length - filled, end - at);
        header.set(bytes.subarray(at - received, at - received + count), filled);
        filled += count;
        if (filled === length) {
          filled = 0;
          request = scan.next(header);
        }
      }
      received = end;
    },
    entryFormat() {
      // A positive MIME can name private provisional output. EOF verification still gates completion.
      content(format !== null);
      return format;
    },
    finish() { content(received === expected && request.done); },
  };
}

function photoFormat(prefix: Uint8Array, expected: number, claims: (string | null)[]): Format {
  let format: Format;
  if (prefix[0] === 0xff && prefix[1] === 0xd8 && prefix[2] === 0xff) {
    format = 'jpg';
  } else if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => v === prefix[i])) {
    format = 'png';
  } else {
    content(prefix.length >= 20 && fourCC(prefix, 0) === 'RIFF' && fourCC(prefix, 8) === 'WEBP'
      && ['VP8 ', 'VP8L', 'VP8X'].includes(fourCC(prefix, 12)));
    const view = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength);
    content(view.getUint32(4, true) + 8 === expected && view.getUint32(16, true) <= expected - 20);
    format = 'webp';
  }
  content(claims.every(type => type === null || type === mime[format]));
  return format;
}

type FileRow = AlbumExportItem['presentation'] & { file: string; bytes: number };
function fileRow(item: AlbumExportItem, file: string, bytes: number): FileRow {
  const { source, kind, postedAt, credit, caption } = item.presentation;
  return { file, kind, bytes, source, postedAt, credit, caption: source === 'album-upload' ? caption : null };
}
function manifestFor(plan: AlbumZipPlan, files: FileRow[]) {
  return { schemaVersion: 1, albumTitle: plan.context.rideTitle, rideDate: melbourneDate(plan.context.rideStartsAt),
    preparedAt: plan.preparedAt, scope: plan.scope, fileCount: files.length, files };
}
type Manifest = ReturnType<typeof manifestFor>;

// Encode member text incrementally, including JSON escapes and indentation. Never split a surrogate pair or CRLF.
function* textBlocks(value: string) {
  for (let start = 0; start < value.length;) {
    let end = Math.min(start + TEXT_BLOCK, value.length);
    const last = value.charCodeAt(end - 1);
    if (end < value.length && ((last >= 0xd800 && last <= 0xdbff) || last === 13)) end--;
    yield value.slice(start, end);
    start = end;
  }
}
function* jsonFields(fields: Record<string, string | number | null>) {
  let separator = '';
  for (const [key, value] of Object.entries(fields)) {
    yield separator + JSON.stringify(key) + ':';
    separator = ',';
    if (typeof value === 'string') {
      yield '"';
      for (const block of textBlocks(value)) yield JSON.stringify(block).slice(1, -1);
      yield '"';
    } else yield JSON.stringify(value);
  }
}
function* manifestText(model: Manifest) {
  const { files, ...album } = model;
  yield '{';
  yield* jsonFields(album);
  yield ',"files":[';
  for (const [i, file] of files.entries()) {
    yield i === 0 ? '{' : ',{';
    yield* jsonFields(file);
    yield '}';
  }
  yield ']}\n';
}
function* memberField(label: string, value: string) {
  yield label + '\n  ';
  for (const block of textBlocks(value)) yield block.replace(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/g, '\n  ');
  yield '\n';
}
function* readableText(model: Manifest) {
  yield* memberField('Ride title', model.albumTitle);
  yield 'Ride date: ' + model.rideDate + '\n' + (model.scope === 'selected' ? 'Selected files' : 'Full captured album') + '\n';
  for (const row of model.files) {
    yield '\n' + row.file + '\nPosted at: ' + row.postedAt + '\n';
    yield* memberField(row.source === 'album-upload' ? 'Uploaded by' : 'Posted by', row.credit ?? 'Name unavailable');
    if (row.caption !== null) yield* memberField('Caption', row.caption);
  }
}
function* encodedText(parts: Iterable<string>) {
  let pending = '';
  for (const part of parts) {
    pending += part;
    if (pending.length >= TEXT_BLOCK) {
      yield strToU8(pending);
      pending = '';
    }
  }
  if (pending) yield strToU8(pending);
}

/** The optional ceilings can only lower the production caps. Every resource belongs to this invocation. */
export async function writeAlbumZip(plan: AlbumZipPlan, open: OpenAlbumItem, sink: AlbumSink, guard: AlbumGuard,
  progress: (value: AlbumWriteProgress) => void, ceilings: Budget = {}): Promise<AlbumArtifact> {
  const { pieceBytes } = ALBUM_EXPORT_LIMITS;
  const limit = (key: keyof Budget) => {
    const supplied = ceilings[key] ?? ALBUM_EXPORT_LIMITS[key];
    content(Number.isSafeInteger(supplied) && supplied >= 0);
    return Math.min(supplied, ALBUM_EXPORT_LIMITS[key]);
  };
  let observed = 0, written = 0, overhead = 0, completed = 0;
  let artifact: AlbumArtifact | undefined;
  const queue: Uint8Array[] = [];
  const files: FileRow[] = [];
  const zip = new Zip((error, data) => {
    if (error) throw error;
    if (data.length) queue.push(data);
  });
  const report = () => {
    guard();
    progress({ completedFiles: completed, observedMediaBytes: observed, writtenZipBytes: written });
  };

  try {
    guard();
    content(plan.items.length > 0 && plan.items.length <= ALBUM_MAX_FILES && isAlbumInstant(plan.preparedAt)
      && plan.preparedAt.endsWith('Z') && isAlbumInstant(plan.context.rideStartsAt));
    const fileCap = limit('fileBytes'), mediaCap = limit('mediaBytes'), overheadCap = limit('overheadBytes');
    // fflate emits synchronously. Flush the header separately so only method-0 payload is charged as media.
    async function drain(media = false) {
      for (const part of queue) {
        guard();
        if (!media) {
          checkSize('overhead', overhead + part.length, overheadCap);
          overhead += part.length;
        }
        await sink.write(part);
        guard();
        written += part.length;
      }
      queue.length = 0;
    }
    async function startEntry(name: string) {
      guard();
      const entry = new ZipPassThrough(name);
      entry.mtime = plan.preparedAt;
      zip.add(entry);
      entry.push(EMPTY);
      await drain();
      guard();
      return entry;
    }
    async function push(entry: ZipPassThrough, data: Uint8Array, media: boolean) {
      for (let start = 0; start < data.length; start += pieceBytes) {
        guard();
        entry.push(data.subarray(start, start + pieceBytes));
        await drain(media);
        guard();
      }
    }
    async function finishEntry(entry: ZipPassThrough) {
      guard();
      entry.push(EMPTY, true);
      await drain();
      guard();
    }

    for (const item of plan.items) {
      guard();
      const { presentation, evidence } = item;
      content(evidence.kind === presentation.kind && isAlbumInstant(presentation.postedAt)
        && evidence.group.createdAt === presentation.postedAt
        && presentation.source === (evidence.ref.kind === 'gallery_media' ? 'album-upload' : 'ride-chat'));
      const reader = await open(item, mediaCap - observed);
      try {
        guard();
        const expected = reader.expectedBytes;
        content(Number.isSafeInteger(expected) && expected > 0 && reader.original.bytes === expected);
        checkSize('file', expected, fileCap);
        checkSize('media', observed + expected, mediaCap);
        const claims = [typeClaim(reader.original.contentType), typeClaim(reader.contentType)];
        const video = evidence.kind === 'video' ? videoInspection(expected, claims) : null;
        const prefix = new Uint8Array(Math.min(expected, SIGNATURE_BYTES));
        let buffered = 0, bytes = 0;
        let entry: ZipPassThrough | undefined;
        while (true) {
          guard();
          const chunk = await reader.read();
          guard();
          if (chunk === null) break;
          content(chunk instanceof Uint8Array && chunk.length > 0);
          bytes += chunk.length;
          observed += chunk.length;
          checkSize('file', bytes, fileCap);
          checkSize('media', observed, mediaCap);
          content(bytes <= expected);
          report();
          let offset = 0;
          if (!entry) {
            offset = Math.min(chunk.length, prefix.length - buffered);
            video?.accept(chunk.subarray(0, offset));
            prefix.set(chunk.subarray(0, offset), buffered);
            buffered += offset;
            if (buffered < prefix.length) continue;
            const format = video ? video.entryFormat() : photoFormat(prefix, expected, claims);
            const name = 'media/' + String(completed + 1).padStart(3, '0') + '.' + format;
            entry = await startEntry(name);
            await push(entry, prefix, true);
          }
          const rest = chunk.subarray(offset);
          video?.accept(rest);
          await push(entry, rest, true);
        }
        content(bytes === expected && entry);
        video?.finish();
        await finishEntry(entry);
        guard();
        files.push(fileRow(item, entry.filename, bytes));
      } catch (error) {
        reader.abort();
        throw error;
      } finally {
        await reader.close();
      }
      guard();
      completed++;
      report();
    }

    const model = manifestFor(plan, files);
    const sidecars = [['manifest.json', manifestText(model)], ['Captions and credits.txt', readableText(model)]] as const;
    for (const [name, text] of sidecars) {
      const entry = await startEntry(name);
      guard();
      for (const bytes of encodedText(text)) await push(entry, bytes, false);
      await finishEntry(entry);
    }
    guard();
    zip.end();
    await drain();
    report();
    guard();
    artifact = await sink.finish(written);
    guard();
    if (artifact.bytes !== written) throw new Error('The prepared ZIP length could not be verified.');
    return artifact;
  } catch (error) {
    zip.terminate();
    if (artifact) await artifact.dispose();
    else await sink.dispose();
    throw error;
  }
}
