import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { GalleryUploadDisk, GalleryUploadPreparation } from './galleryUploadFiles';

export const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
export const guard = () => {};
export const digest = async (value: string) => createHash('sha256').update(value).digest('hex');
export async function diskFixture(existingRoot?: string) {
  const root = existingRoot ?? await fs.mkdtemp(path.join(os.tmpdir(), 'rustnuts-gallery-'));
  const owned = path.join(root, 'owned'); await fs.mkdir(owned, { recursive: true });
  const calls: string[] = [];
  let before: ((operation: string, name: string) => void | Promise<void>) | undefined;
  let freeBytes = 2 ** 40, extraBytes = 0;
  const resolve = (name: string) => {
    if (name.split('/').some(p => !/^[a-zA-Z0-9.-]+$/.test(p) || p === '.' || p === '..')) throw Error('Unconfined test path');
    const target = path.resolve(owned, name), relative = path.relative(owned, target);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw Error('Unconfined test path');
    return target;
  };
  const hit = async (operation: string, name: string) => { calls.push(`${operation}:${name}`); await before?.(operation, name); };
  const size = async (target: string): Promise<number | null> => {
    try { const stat = await fs.lstat(target); if (!stat.isFile() || stat.isSymbolicLink()) throw Error('Not a regular file'); return stat.size; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
  };
  const usage = async (directory: string): Promise<number> => {
    let total = 0;
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw Error('Unexpected symlink');
      total += entry.isDirectory() ? await usage(path.join(directory, entry.name)) : (await fs.stat(path.join(directory, entry.name))).size;
    }
    return total;
  };
  const disk: GalleryUploadDisk = {
    key: owned, uuid: randomUUID, digestText: digest,
    async mkdir(name) { await hit('mkdir', name); await fs.mkdir(resolve(name), { recursive: true }); },
    async list(name) { await hit('list', name); try { return (await fs.readdir(resolve(name), { withFileTypes: true })).map(e => ({ name: e.name, directory: e.isDirectory() })); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []; throw e; } },
    async size(name) { await hit('size', name); return size(resolve(name)); },
    async readText(name, limit) { await hit('readText', name); const bytes = await size(resolve(name)); if (bytes === null || bytes > limit) throw Error('Oversized or missing'); return fs.readFile(resolve(name), 'utf8'); },
    async writeNew(name, text) { await hit('writeNew', name); await fs.writeFile(resolve(name), text, { flag: 'wx' }); },
    async moveNew(from, to) { await hit('moveNew', to); await fs.link(resolve(from), resolve(to)); await fs.unlink(resolve(from)); },
    async remove(name) { await hit('remove', name); await fs.rm(resolve(name), { force: true }); },
    async hash(name) { await hit('hash', name); return createHash('sha256').update(await fs.readFile(resolve(name))).digest('hex'); },
    async read(name, limit) { await hit('read', name); const bytes = await size(resolve(name)); if (bytes === null || bytes > limit) throw Error('Oversized or missing'); const data = await fs.readFile(resolve(name)); return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength); },
    async digestBytes(bytes) { return createHash('sha256').update(new Uint8Array(bytes)).digest('hex'); },
    async sourceSize(uri) { await hit('sourceSize', uri); const n = await size(fileURLToPath(uri)); if (n === null) throw Error('Missing source'); return n; },
    async copySource(uri, destination, limit, check) { await hit('copySource', destination); check(); const source = fileURLToPath(uri); const bytes = await size(source); if (bytes === null || bytes > limit) throw Error('Oversized source'); await fs.copyFile(source, resolve(destination), constants.COPYFILE_EXCL); check(); },
    uri: name => pathToFileURL(resolve(name)).href,
    async capacity() { await hit('capacity', ''); return { usedBytes: await usage(owned) + extraBytes, freeBytes }; },
  };
  const preparation: GalleryUploadPreparation = {
    async photo(uri, _reserve, check) { check(); await hit('photo', uri); const source = fileURLToPath(uri); const target = path.join(root, `${randomUUID()}.jpg`); await fs.copyFile(source, target); check(); return { uri: pathToFileURL(target).href, width: 20, height: 10, dispose: async () => { await fs.rm(target, { force: true }); } }; },
    async video(uri, reserve, check) { const poster = await this.photo(uri, reserve, check); return { width: 20, height: 10, durationMs: 1000, poster }; },
  };
  return {
    root, owned, disk, preparation, calls, resolve,
    fault(callback?: typeof before) { before = callback; },
    capacity(free: number, extra = 0) { freeBytes = free; extraBytes = extra; },
    async source(bytes = 'original-body') { const name = path.join(root, `${randomUUID()}.input`); await fs.writeFile(name, bytes); return { uri: pathToFileURL(name).href, kind: 'photo' as const, width: 20, height: 10, durationMs: null, mimeType: 'image/jpeg', fileSize: bytes.length }; },
    async close() { const resolved = path.resolve(root), relative = path.relative(os.tmpdir(), resolved); if (!relative.startsWith('rustnuts-gallery-') || relative.includes(path.sep) || path.isAbsolute(relative)) throw Error('Unsafe test cleanup'); await fs.rm(resolved, { recursive: true, force: true }); },
  };
}
