import * as Crypto from 'expo-crypto';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';
import { createVideoPlayer } from 'expo-video';
import type { GalleryGuard } from '../domain/gallerySubmission';
import { GALLERY_UPLOAD_LIMITS as limits } from '../domain/galleryUploadJournal';
import { createGalleryUploadLocalAdapters } from './galleryUploadJournal';
import type { GalleryPreparedImage, GalleryUploadDisk, GalleryUploadPreparation } from './galleryUploadFiles';

const ROOT = 'gallery-upload-v1';
const SIDE = 2048;
const CHUNK = 256 * 1024;
const parts = (path: string) => {
  const values = path.split('/');
  if (values.some(p => !/^[a-z0-9][a-z0-9.-]*$/.test(p) || p === '..')) throw Error('Unconfined local upload path.');
  return values;
};
const localSource = (uri: string) => {
  if (!/^(file|content):\/\//.test(uri)) throw Error('Choose readable local media.'); return new File(uri);
};
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');

/** Expo58 platform leaf. There is deliberately no auth listener, transport or automatic work. */
export function createNativeGalleryUploadAdapters(): ReturnType<typeof createGalleryUploadLocalAdapters> {
  const root = new Directory(Paths.document, ROOT);
  const owned = (path: string) => new File(root, ...parts(path));
  // Listing the existing parent distinguishes an absent child from a directory that cannot be
  // read. File.exists/size alone report inaccessible files as absent/zero in Expo.
  const lookup = (path: string): File | Directory | null => {
    let current: Directory | File = Paths.document;
    for (const name of [ROOT, ...parts(path)]) {
      if (!(current instanceof Directory)) throw Error('Unexpected file in upload directory.');
      const next: File | Directory | undefined = current.list().find(entry => entry.name === name);
      if (!next) return null;
      current = next;
    }
    return current;
  };
  const fileAt = (path: string): File | null => {
    const entry = lookup(path); if (entry instanceof Directory) throw Error('Expected a regular upload file.'); return entry;
  };
  const readBounded = async (file: File, maxBytes: number) => {
    const handle = file.open(FileMode.ReadOnly);
    try {
      const size = handle.size;
      if (size === null || !Number.isSafeInteger(size) || size < 1 || size > maxBytes) throw Error('Saved upload file is missing or too large.');
      const bytes = await handle.readBytes(size + 1);
      if (bytes.byteLength !== size || handle.size !== size) throw Error('Saved file changed during reading.');
      return bytes;
    } finally { handle.close(); }
  };
  const disk: GalleryUploadDisk = {
    key: root.uri,
    uuid: () => Crypto.randomUUID(),
    digestText: text => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text),
    digestBytes: async bytes => hex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes)),
    async mkdir(path) { new Directory(root, ...parts(path)).create({ intermediates: true, idempotent: true }); },
    async list(path) { const entry = lookup(path); if (!entry) return []; if (!(entry instanceof Directory)) throw Error('Cannot read upload directory.'); return entry.list().map(item => ({ name: item.name, directory: item instanceof Directory })); },
    async size(path) { const file = fileAt(path); if (!file) return null; const info = file.info(); if (!info.exists || !Number.isSafeInteger(info.size)) throw Error('Cannot measure saved upload.'); return info.size!; },
    async readText(path, maxBytes) { const file = fileAt(path); if (!file) throw Error('Missing journal record.'); return new TextDecoder('utf-8', { fatal: true }).decode(await readBounded(file, maxBytes)); },
    async writeNew(path, text) { const file = owned(path); file.create({ overwrite: false }); await file.write(text); },
    async moveNew(from, to) { await owned(from).move(owned(to), { overwrite: false }); },
    async remove(path) { fileAt(path)?.delete(); },
    async hash(path) { const file = fileAt(path); if (!file) throw Error('Missing upload body.'); return file.digest('SHA-256'); },
    async read(path, maxBytes) { const file = fileAt(path); if (!file) throw Error('Missing upload body.'); const bytes = await readBounded(file, maxBytes); return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); },
    async sourceSize(uri) { const info = localSource(uri).info(); if (!info.exists || !Number.isSafeInteger(info.size)) throw Error('Cannot measure the selected file.'); return info.size!; },
    async copySource(uri, destination, maxBytes, guard) {
      guard(); const source = localSource(uri).open(FileMode.ReadOnly);
      let target: ReturnType<File['open']> | undefined;
      try {
        if (source.size === null || source.size < 1 || source.size > maxBytes) throw Error('Selected file is too large or unreadable.');
        guard(); const output = owned(destination); output.create({ overwrite: false }); target = output.open(FileMode.WriteOnly);
        let total = 0;
        while (true) {
          guard(); const bytes = await source.readBytes(Math.min(CHUNK, maxBytes - total + 1)); guard();
          if (bytes.length === 0) break;
          total += bytes.length; if (total > maxBytes) throw Error('Selected file grew while copying.');
          await target.writeBytes(bytes); guard();
        }
        if (total < 1 || source.size !== total) throw Error('Selected file changed while copying.');
      } finally { target?.close(); source.close(); }
    },
    uri: path => owned(path).uri,
    async capacity() {
      let count = 0;
      const walk = (directory: Directory, depth: number): number => {
        if (depth > 5) throw Error('Unexpected retained upload directory.');
        let bytes = 0;
        for (const entry of directory.list()) {
          if (++count > 12_000) throw Error('Too many retained phone files.');
          if (entry instanceof Directory) bytes += walk(entry, depth + 1);
          else { const info = entry.info(); if (!info.exists || !Number.isSafeInteger(info.size)) throw Error('Cannot measure retained upload files.'); bytes += info.size!; }
        }
        return bytes;
      };
      const documents = Paths.document.list().find(entry => entry.name === ROOT);
      if (documents && !(documents instanceof Directory)) throw Error('Unexpected upload root.');
      // saveAsync temporarily uses this SDK-owned cache directory. Count all of it
      // conservatively, including leftovers after process death and ordinary chat images.
      const images = Paths.cache.list().find(entry => entry.name === 'ImageManipulator');
      if (images && !(images instanceof Directory)) throw Error('Unexpected image cache.');
      return { usedBytes: (documents ? walk(documents, 0) : 0) + (images ? walk(images, 0) : 0), freeBytes: Paths.availableDiskSpace };
    },
  };
  const jpeg = async (source: Parameters<typeof ImageManipulator.manipulate>[0], reserve: () => Promise<void>, guard: GalleryGuard, ownedSource: string): Promise<GalleryPreparedImage> => {
    const ownedPrefix = `${root.uri.replace(/\/+$/, '')}/`;
    if (!ownedSource.startsWith(ownedPrefix)) throw Error('Image preparation needs an owned source copy.');
    parts(ownedSource.slice(ownedPrefix.length));
    guard(); const context = ImageManipulator.manipulate(source, { maxWidth: SIDE, maxHeight: SIDE });
    let image: ImageRef | undefined, generated: string | undefined;
    const removeOutput = async () => {
      if (generated) { const file = new File(generated); if (file.exists) file.delete(); }
    };
    try {
      image = await context.renderAsync(); guard();
      if (image.width < 1 || image.height < 1 || image.width > SIDE || image.height > SIDE) throw Error('Prepared image dimensions are invalid.');
      await reserve(); guard();
      const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 }); generated = result.uri;
      const cachePrefix = `${new Directory(Paths.cache, 'ImageManipulator').uri.replace(/\/+$/, '')}/`;
      if (!generated.startsWith(cachePrefix) || generated.slice(cachePrefix.length).includes('/')) { generated = undefined; throw Error('Unexpected image preparation output.'); }
      guard();
      const target = new File(new File(ownedSource).parentDirectory, `tmp-${Crypto.randomUUID()}.part`);
      const output = new File(generated); await output.move(target, { overwrite: false }); generated = target.uri;
      guard(); return { uri: generated, width: result.width, height: result.height, dispose: removeOutput };
    } catch (error) { await removeOutput().catch(() => {}); throw error; }
    finally { image?.release(); context.release(); }
  };
  const preparation: GalleryUploadPreparation = {
    photo: (uri, reserve, guard) => jpeg(uri, reserve, guard, uri),
    async video(uri, reserve, guard) {
      guard(); const player = createVideoPlayer(null);
      let thumbnail: Awaited<ReturnType<typeof player.generateThumbnailsAsync>>[number] | undefined;
      let poster: GalleryPreparedImage | undefined;
      try {
        await player.replaceAsync(uri); guard();
        const thumbnails = await player.generateThumbnailsAsync(0, { maxWidth: SIDE, maxHeight: SIDE });
        thumbnail = thumbnails[0]; guard();
        const durationMs = Math.round(player.duration * 1000), size = player.videoTrack?.size;
        if (!size || !Number.isSafeInteger(durationMs) || durationMs < 1 || durationMs > limits.videoMs) throw Error('Choose a readable video of at most 60 seconds.');
        if (thumbnail) poster = await jpeg(thumbnail, reserve, guard, uri);
        guard(); return { width: size.width, height: size.height, durationMs, poster: poster ?? null };
      } catch (error) { await poster?.dispose().catch(() => {}); throw error; }
      finally { thumbnail?.release(); player.release(); }
    },
  };
  return createGalleryUploadLocalAdapters(disk, preparation);
}
