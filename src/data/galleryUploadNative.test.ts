import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';

function nativeHarness() {
  const calls: string[] = []; let expired = false;
  const context = { async renderAsync() { calls.push('render'); return image; }, release() { calls.push('release-context'); } };
  const image = { width: 2048, height: 1024, async saveAsync(options: unknown) { calls.push(`save:${JSON.stringify(options)}`); return { uri: 'file:///cache/ImageManipulator/test.jpg', width: 2048, height: 1024 }; }, release() { calls.push('release-image'); } };
  class Directory { uri: string; constructor(...parts: (string | Directory)[]) { this.uri = parts.map(p => typeof p === 'string' ? p : p.uri).join('/'); } }
  class File { exists = true; uri: string; constructor(...parts: (string | Directory)[]) { this.uri = parts.map(p => typeof p === 'string' ? p : p.uri).join('/'); } get parentDirectory() { return new Directory(this.uri.slice(0, this.uri.lastIndexOf('/'))); } async move(target: File, options: unknown) { calls.push(`move:${JSON.stringify(options)}`); this.uri = target.uri; } delete() { calls.push('delete-cache'); } }
  const sdk = {
    'expo-file-system': { Directory, File, Paths: { document: new Directory('file:///document'), cache: new Directory('file:///cache') }, FileMode: { ReadOnly: 'r', WriteOnly: 'w' } },
    'expo-crypto': { randomUUID: () => '00000000-0000-4000-8000-000000000001' },
    'expo-image-manipulator': { ImageManipulator: { manipulate(_source: string, options: unknown) { calls.push(`decode:${JSON.stringify(options)}`); return context; } }, SaveFormat: { JPEG: 'jpeg' } },
    'expo-video': {},
    './galleryUploadJournal': { createGalleryUploadLocalAdapters: (disk: unknown, preparation: unknown) => ({ disk, preparation }) },
  };
  const filename = new URL('./galleryUploadNative.native.ts', import.meta.url), real = createRequire(filename), exports: any = {};
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('require', 'exports', compiled)((name: string) => sdk[name as keyof typeof sdk] ?? real(name), exports);
  return { calls, context, image, adapters: exports.createNativeGalleryUploadAdapters(), guard() { if (expired) throw Error('expired'); }, expire() { expired = true; } };
}

test('native image preparation bounds decoding and checks lifetime before saving the cache output', async () => {
  const h = nativeHarness(); assert.ok(h.adapters);
  h.context.renderAsync = async () => { h.calls.push('render'); h.expire(); return h.image; };
  await assert.rejects(h.adapters.preparation.photo('file:///document/gallery-upload-v1/owned/source.part', async () => {}, h.guard), /expired/);
  assert.equal(h.calls[0], 'decode:{"maxWidth":2048,"maxHeight":2048}');
  assert.equal(h.calls.some(call => call.startsWith('save:')), false);
  assert.ok(h.calls.includes('release-context')); assert.ok(h.calls.includes('release-image'));
});

test('native preparation reserves space before saving and releases both SDK references', async () => {
  const h = nativeHarness(); assert.ok(h.adapters);
  const output = await h.adapters.preparation.photo('file:///document/gallery-upload-v1/owned/source.part', async () => { h.calls.push('reserve'); }, h.guard);
  assert.ok(h.calls.indexOf('reserve') < h.calls.findIndex(call => call.startsWith('save:')));
  assert.ok(h.calls.includes('release-context')); assert.ok(h.calls.includes('release-image'));
  assert.ok(h.calls.includes('move:{"overwrite":false}'));
  assert.match(output.uri, /^file:\/\/\/document\/gallery-upload-v1\//);
  await output.dispose(); assert.ok(h.calls.includes('delete-cache'));
});
