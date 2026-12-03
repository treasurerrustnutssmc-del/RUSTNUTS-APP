import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import type { MaintenanceAttachmentFiles } from './maintenanceAttachmentFilePort';

export const ID = '10000000-0000-4000-8000-000000000001';
export const fixture = (name = 'receipt-table.pdf') => new Uint8Array(readFileSync(new URL(`./fixtures/maintenanceAttachments/${name}`, import.meta.url)));
export const attachment = (bytes = fixture()) => ({ id: ID, bookId: '20000000-0000-0000-0000-000000000002', entryId: '30000000-0000-0000-0000-000000000003', name: 'Receipt.pdf', contentType: 'application/pdf' as const, byteSize: bytes.length, createdAt: '2026-12-03T12:00:00Z' });
function load(name: string, modules: Record<string, unknown>, globals: Record<string, unknown> = {}) {
  const filename = new URL(name, import.meta.url), real = createRequire(filename), exports: Record<string, unknown> = {};
  const source = ts.transpileModule(readFileSync(filename, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('require', 'exports', ...Object.keys(globals), source)((name: string) => modules[name] ?? real(name), exports, ...Object.values(globals));
  return exports as { createMaintenanceAttachmentFiles(): MaintenanceAttachmentFiles };
}
export function nativeFilesHarness() {
  const files = new Map<string, Uint8Array>(); const directories = new Set(['file:///cache', 'file:///library', 'file:///cache/ImagePicker', 'file:///cache/DocumentPicker', 'file:///cache/ImageManipulator']);
  const state = { expired: false, cancelled: false, cameraAllowed: true, shareAvailable: true, counter: 0,
    photoUri: `file:///cache/ImagePicker/${ID}.jpg`, pdfUri: `file:///cache/DocumentPicker/${ID}.pdf`,
    outputUri: `file:///cache/ImageManipulator/${ID}.jpg`, sourceSize: undefined as number | undefined,
    hook: async (_event: string, _uri = '') => {}, calls: [] as string[], deleted: [] as string[], failDelete: false };
  files.set(state.photoUri, fixture('receipt-baseline.jpg')); files.set(state.pdfUri, fixture());
  const join = (parts: (string | { uri: string })[]) => parts.map(part => typeof part === 'string' ? part : part.uri).map(part => part.replace(/\/$/, '')).join('/');
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = join(parts); }
    get name() { return this.uri.slice(this.uri.lastIndexOf('/') + 1); }
    get exists() { return directories.has(this.uri); }
    create() { directories.add(this.uri); state.calls.push('mkdir'); }
    list(): (File | Directory)[] {
      if (!directories.has(this.uri)) throw Error('missing directory');
      const prefix = this.uri + '/';
      return [...directories, ...files.keys()].filter(path => path.startsWith(prefix) && !path.slice(prefix.length).includes('/')).map(path => directories.has(path) ? new Directory(path) : new File(path));
    }
  }
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = join(parts); }
    get name() { return this.uri.slice(this.uri.lastIndexOf('/') + 1); }
    get parentDirectory() { return new Directory(this.uri.slice(0, this.uri.lastIndexOf('/'))); }
    get exists() { return files.has(this.uri); }
    info() { return { exists: this.exists, size: files.get(this.uri)?.length }; }
    create() { if (files.has(this.uri)) throw Error('exists'); files.set(this.uri, new Uint8Array()); state.calls.push(`create:${this.uri}`); }
    async write(bytes: Uint8Array) { await state.hook('write', this.uri); files.set(this.uri, new Uint8Array(bytes)); }
    delete() { if (state.failDelete) throw Error('cleanup failed'); state.deleted.push(this.uri); files.delete(this.uri); }
    open(mode: string) {
      const file = this; let offset = 0, closed = false;
      return {
        get size() { return closed ? null : (file.uri === state.photoUri && state.sourceSize !== undefined ? state.sourceSize : files.get(file.uri)?.length ?? null); },
        get offset() { return offset; }, set offset(value: number) { offset = value; },
        async readBytes(size: number) { await state.hook('read', file.uri); if (closed || mode !== 'r') throw Error('closed'); const out = files.get(file.uri)!.slice(offset, offset + size); offset += out.length; state.calls.push(`read:${file.uri}`); return out; },
        async writeBytes(bytes: Uint8Array) { await state.hook('write', file.uri); const previous = files.get(file.uri)!; const out = new Uint8Array(Math.max(previous.length, offset + bytes.length)); out.set(previous); out.set(bytes, offset); offset += bytes.length; files.set(file.uri, out); },
        close() { closed = true; state.calls.push('close'); },
      };
    }
  }
  const picked = async (kind: string) => { state.calls.push(kind); await state.hook(kind); return state.cancelled ? { canceled: true, assets: null } : { canceled: false, assets: [{ uri: kind === 'pdf' ? state.pdfUri : state.photoUri, fileName: 'Receipt.jpg', name: 'Receipt.pdf', width: 1, height: 1, fileSize: 1, size: 1 }] }; };
  const image = { width: 320, height: 180, async saveAsync(options: unknown) { state.calls.push(`save:${JSON.stringify(options)}`); await state.hook('save'); files.set(state.outputUri, fixture('receipt-baseline.jpg')); return { uri: state.outputUri, width: 320, height: 180 }; }, release() { state.calls.push('release-image'); } };
  const context = { async renderAsync() { await state.hook('render'); return image; }, release() { state.calls.push('release-context'); } };
  const module = load('./maintenanceAttachmentFiles.native.ts', {
    'expo-crypto': { randomUUID: () => `90000000-0000-4000-8000-${String(++state.counter).padStart(12, '0')}` },
    'expo-file-system': { File, Directory, FileMode: { ReadOnly: 'r', WriteOnly: 'w' }, Paths: { cache: new Directory('file:///cache') } },
    'expo-image-picker': { launchImageLibraryAsync: () => picked('photo'), launchCameraAsync: () => picked('camera'), requestCameraPermissionsAsync: async () => { await state.hook('permission'); return { granted: state.cameraAllowed }; }, UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' } },
    'expo-document-picker': { getDocumentAsync: () => picked('pdf') },
    'expo-image-manipulator': { ImageManipulator: { manipulate(uri: string, options: unknown) { state.calls.push(`decode:${JSON.stringify(options)}`); if (!uri.includes('/maintenance-attachments-v1/source-')) throw Error('unowned source'); return context; } }, SaveFormat: { JPEG: 'jpeg' } },
    'expo-sharing': { isAvailableAsync: async () => { await state.hook('available'); return state.shareAvailable; }, shareAsync: async (uri: string) => { state.calls.push(`share:${uri}`); await state.hook('share', uri); } },
  });
  return { files, directories, state, image, api: module.createMaintenanceAttachmentFiles(), factory: module.createMaintenanceAttachmentFiles, guard: () => { if (state.expired) throw Error('account changed'); } };
}

export function webFilesHarness() {
  const state = { expired: false, canShare: false, decodeError: false, width: 320, height: 180,
    shareHook: async () => {}, imageHook: async () => {}, blobHook: async () => {},
    calls: [] as string[], urls: new Map<string, Blob>(), elements: [] as Element[], counter: 0 };
  class Element extends EventTarget {
    type = ''; accept = ''; capture = ''; multiple = false; value = ''; href = ''; download = ''; rel = ''; width = 0; height = 0;
    files: File[] | null = null; style: Record<string, string> = {}; removed = false;
    constructor(readonly tagName: string) { super(); }
    setAttribute(key: string, value: string) { (this as unknown as Record<string, unknown>)[key] = value; }
    remove() { this.removed = true; state.elements = state.elements.filter(value => value !== this); }
    click() { state.calls.push(this.tagName === 'a' ? 'download' : 'picker'); }
    getContext() { return { fillStyle: '', fillRect() {}, drawImage() { state.calls.push('draw'); } }; }
    toBlob(callback: (blob: Blob | null) => void, type: string, quality: number) { state.calls.push(`encode:${type}:${quality}`); void state.blobHook().then(() => callback(new Blob([fixture('receipt-baseline.jpg')], { type: 'image/jpeg' }))); }
  }
  class FakeImage {
    naturalWidth = state.width; naturalHeight = state.height; onload: (() => void) | null = null; onerror: (() => void) | null = null;
    set src(value: string) { if (!value) { state.calls.push('release-image'); return; } state.calls.push('decode'); void state.imageHook().then(() => { if (state.decodeError) this.onerror?.(); else this.onload?.(); }); }
  }
  const document = { createElement: (name: string) => new Element(name), body: { appendChild(element: Element) { state.elements.push(element); } } };
  const window = new EventTarget();
  const URL = { createObjectURL(blob: Blob) { const value = `blob:receipt-${++state.counter}`; state.urls.set(value, blob); return value; }, revokeObjectURL(value: string) { state.urls.delete(value); state.calls.push('revoke'); } };
  const navigator = { canShare: () => state.canShare, share: (_data: unknown) => { state.calls.push('share'); return state.shareHook(); } };
  const module = load('./maintenanceAttachmentFiles.web.ts', {}, { document, window, URL, Image: FakeImage, navigator, Blob, File, setTimeout, clearTimeout });
  return { state, window, api: module.createMaintenanceAttachmentFiles(), guard: () => { if (state.expired) throw Error('account changed'); },
    selected(bytes = fixture(), name = 'Receipt.pdf', type = 'application/pdf') { const input = state.elements.find(element => element.tagName === 'input')!; input.files = [new File([bytes], name, { type })]; input.dispatchEvent(new Event('change')); },
    cancel() { state.elements.find(element => element.tagName === 'input')!.dispatchEvent(new Event('cancel')); },
  };
}
