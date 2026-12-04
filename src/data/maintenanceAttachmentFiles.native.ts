import { randomUUID } from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { MAINTENANCE_ATTACHMENT_MAX_BYTES, MAINTENANCE_ATTACHMENT_MAX_PHOTO_SIDE, MAINTENANCE_ATTACHMENT_PHOTO_QUALITY,
  MAINTENANCE_ATTACHMENT_UNAVAILABLE, type DisposableMaintenanceAttachment } from '../domain/maintenanceAttachments';
import type { MaintenanceAttachmentFiles, MaintenanceAttachmentGuard } from './maintenanceAttachmentFilePort';
import { openedReceipt, prepareReceipt, receiptInvalid, receiptPhotoDimensions, RECEIPT_JPEG_HEADER_BYTES, RECEIPT_SOURCE_MAX_BYTES } from './maintenanceAttachmentFiles.shared';

const ROOT = 'maintenance-attachments-v1';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const generatedName = new RegExp(`^(?:source|view)-${UUID}\\.(?:jpg|pdf)$`);
const sdkName = new RegExp(`^${UUID}(?:\\.|$)`, 'i');
const root = () => new Directory(Paths.cache, ROOT);
const prefix = (directory: Directory) => directory.uri.replace(/\/+$/, '') + '/';
const unavailable = (): never => { throw new Error(MAINTENANCE_ATTACHMENT_UNAVAILABLE); };
let startupPromise: Promise<void> | undefined;

/** Never recurse, remove a parent directory, or infer ownership from arbitrary local URIs. */
function removeExact(uri: string): void {
  const file = new File(uri);
  const found = file.parentDirectory.list().find(entry => entry.name === file.name);
  if (found instanceof Directory) throw new Error('The receipt temporary file could not be cleared.');
  found?.delete();
}
function sdkOwned(uri: string, folder: 'ImagePicker' | 'DocumentPicker' | 'ImageManipulator'): boolean {
  const start = prefix(new Directory(Paths.cache, folder));
  if (!uri.startsWith(start)) return false;
  try {
    // Picker copies keep provider extensions, even when empty or unsupported.
    // Ownership follows the returned flat SDK UUID, never the accepted MIME.
    const name = decodeURIComponent(uri.slice(start.length));
    return /^[^/\\\u0000-\u001f?#]+$/.test(name) && sdkName.test(name);
  } catch { return false; }
}
function startup(): Promise<void> {
  return startupPromise ??= Promise.resolve().then(() => {
    const found = Paths.cache.list().find(entry => entry.name === ROOT);
    if (found && !(found instanceof Directory)) throw new Error('The receipt cache could not be opened.');
    if (found) for (const entry of found.list()) if (entry instanceof File && generatedName.test(entry.name)) entry.delete();
    root().create({ intermediates: true, idempotent: true });
  });
}
function newFile(role: 'source' | 'view', extension: 'jpg' | 'pdf'): File {
  const id = randomUUID();
  if (!new RegExp(`^${UUID}$`).test(id)) return receiptInvalid();
  const file = new File(root(), `${role}-${id}.${extension}`);
  file.create({ overwrite: false });
  return file;
}
function sourceFile(uri: string): File {
  if (!/^(?:file|content):\/\//.test(uri)) return receiptInvalid();
  return new File(uri);
}
async function readFile(file: File, limit: number, guard: MaintenanceAttachmentGuard, header = false): Promise<Uint8Array> {
  guard(); const handle = file.open(FileMode.ReadOnly);
  try {
    const size = handle.size;
    if (!Number.isSafeInteger(size) || size === null || size < 1 || size > limit) return receiptInvalid();
    const expected = header ? Math.min(size, RECEIPT_JPEG_HEADER_BYTES) : size;
    guard(); const bytes = await handle.readBytes(header ? expected : expected + 1); guard();
    if (bytes.length !== expected || handle.size !== size) return receiptInvalid();
    return new Uint8Array(bytes);
  } finally { handle.close(); }
}
async function copyPhoto(source: File, target: File, guard: MaintenanceAttachmentGuard): Promise<void> {
  guard(); const input = source.open(FileMode.ReadOnly);
  let output: ReturnType<File['open']> | undefined;
  try {
    const size = input.size;
    if (size === null || !Number.isSafeInteger(size) || size < 1 || size > RECEIPT_SOURCE_MAX_BYTES) return receiptInvalid();
    output = target.open(FileMode.WriteOnly); let total = 0;
    while (true) {
      guard(); const chunk = await input.readBytes(Math.min(256 * 1024, size - total + 1)); guard();
      if (!chunk.length) break;
      total += chunk.length;
      if (total > size) return receiptInvalid();
      await output.writeBytes(chunk); guard();
    }
    if (total !== size || input.size !== size) receiptInvalid();
  } finally { output?.close(); input.close(); }
}

export function createMaintenanceAttachmentFiles(): MaintenanceAttachmentFiles {
  const artifacts = new WeakMap<DisposableMaintenanceAttachment, { guard: MaintenanceAttachmentGuard; active: boolean; handing: boolean; uri: string }>();
  return {
    startup,
    async pick(source, guard) {
      guard(); await startup(); guard();
      if (source !== 'photo' && source !== 'camera' && source !== 'pdf') return receiptInvalid();
      const cleanup = new Set<string>();
      const clean = () => { let failed = false; for (const uri of cleanup) { try { removeExact(uri); } catch { failed = true; } } if (failed) throw new Error('The receipt temporary file could not be cleared. Try again.'); };
      try {
        if (source === 'camera') {
          const permission = await ImagePicker.requestCameraPermissionsAsync(); guard();
          if (!permission.granted) throw new Error('Allow camera access to take a receipt photo.');
        }
        guard();
        const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsMultipleSelection: false, allowsEditing: false,
          quality: 1, exif: false, base64: false, preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible };
        const picked = source === 'pdf'
          ? await DocumentPicker.getDocumentAsync({ type: 'application/pdf', multiple: false, copyToCacheDirectory: true })
          : source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
        // Capture only exact SDK-owned returned paths before a post-await guard can throw.
        if (picked.assets) for (const asset of picked.assets) if (sdkOwned(asset.uri, source === 'pdf' ? 'DocumentPicker' : 'ImagePicker')) cleanup.add(asset.uri);
        guard(); if (picked.canceled) return null;
        if (picked.assets.length !== 1) return receiptInvalid();
        const asset = picked.assets[0], original = sourceFile(asset.uri);
        if (source === 'pdf') {
          const bytes = await readFile(original, MAINTENANCE_ATTACHMENT_MAX_BYTES, guard); guard();
          return prepareReceipt('name' in asset ? asset.name : 'Receipt.pdf', 'application/pdf', bytes);
        }
        receiptPhotoDimensions(await readFile(original, RECEIPT_SOURCE_MAX_BYTES, guard, true)); guard();
        const owned = newFile('source', 'jpg'); cleanup.add(owned.uri);
        await copyPhoto(original, owned, guard); guard();
        receiptPhotoDimensions(await readFile(owned, RECEIPT_SOURCE_MAX_BYTES, guard, true)); guard();
        const context = ImageManipulator.manipulate(owned.uri, { maxWidth: MAINTENANCE_ATTACHMENT_MAX_PHOTO_SIDE, maxHeight: MAINTENANCE_ATTACHMENT_MAX_PHOTO_SIDE });
        let image: ImageRef | undefined;
        try {
          image = await context.renderAsync(); guard();
          if (![image.width, image.height].every(value => Number.isInteger(value) && value > 0 && value <= MAINTENANCE_ATTACHMENT_MAX_PHOTO_SIDE)) return receiptInvalid();
          const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: MAINTENANCE_ATTACHMENT_PHOTO_QUALITY });
          if (!sdkOwned(result.uri, 'ImageManipulator')) return receiptInvalid();
          cleanup.add(result.uri); guard();
          const bytes = await readFile(new File(result.uri), MAINTENANCE_ATTACHMENT_MAX_BYTES, guard); guard();
          return prepareReceipt('fileName' in asset && asset.fileName ? asset.fileName : 'Receipt.jpg', 'image/jpeg', bytes);
        } finally { image?.release(); context.release(); }
      } finally { clean(); }
    },
    async open(attachment, bytes, guard, onDisposed?: () => void) {
      guard(); const prepared = openedReceipt(attachment, bytes);
      let file: File | undefined, finished = false;
      try {
        await startup(); guard();
        file = newFile('view', prepared.attachment.contentType === 'image/jpeg' ? 'jpg' : 'pdf');
        await file.write(prepared.bytes); guard();
        const state = { guard, active: true, handing: false, uri: file.uri }; let removed = false, pending: Promise<void> | undefined;
        const artifact: DisposableMaintenanceAttachment = Object.freeze({ attachment: prepared.attachment,
          get uri() { return state.active ? state.uri : ''; },
          dispose() {
            state.active = false;
            if (removed) return Promise.resolve();
            return pending ??= Promise.resolve().then(() => {
              removeExact(state.uri); removed = true;
              const notify = onDisposed; onDisposed = undefined;
              try { notify?.(); } catch { /* An observer cannot turn successful cleanup into failure. */ }
            }).finally(() => { pending = undefined; });
          },
        });
        artifacts.set(artifact, state); finished = true; return artifact;
      } finally { prepared.bytes.fill(0); if (!finished && file) removeExact(file.uri); }
    },
    async handoff(file, guard) {
      const state = artifacts.get(file);
      if (!state?.active || state.handing) return unavailable();
      state.handing = true;
      try {
        state.guard(); guard(); const available = await Sharing.isAvailableAsync(); state.guard(); guard();
        if (!state.active || !available) return unavailable();
        state.guard(); guard();
        await Sharing.shareAsync(state.uri, { mimeType: file.attachment.contentType,
          UTI: file.attachment.contentType === 'application/pdf' ? 'com.adobe.pdf' : 'public.jpeg', dialogTitle: 'Open or save receipt copy' });
        state.guard(); guard();
      } finally { await file.dispose(); }
    },
  };
}
