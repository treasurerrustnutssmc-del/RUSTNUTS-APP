import { MAINTENANCE_ATTACHMENT_MAX_BYTES, MAINTENANCE_ATTACHMENT_MAX_PHOTO_SIDE, MAINTENANCE_ATTACHMENT_PHOTO_QUALITY,
  MAINTENANCE_ATTACHMENT_UNAVAILABLE, type DisposableMaintenanceAttachment } from '../domain/maintenanceAttachments';
import type { MaintenanceAttachmentFiles, MaintenanceAttachmentGuard, MaintenanceAttachmentSource, PreparedMaintenanceAttachment } from './maintenanceAttachmentFilePort';
import { openedReceipt, prepareReceipt, receiptInvalid, receiptPhotoDimensions, RECEIPT_JPEG_HEADER_BYTES, RECEIPT_SOURCE_MAX_BYTES, RECEIPT_SOURCE_MAX_PIXELS } from './maintenanceAttachmentFiles.shared';

const unavailable = (): never => { throw new Error(MAINTENANCE_ATTACHMENT_UNAVAILABLE); };
async function selected(file: File, source: MaintenanceAttachmentSource, guard: MaintenanceAttachmentGuard): Promise<PreparedMaintenanceAttachment> {
  guard(); const max = source === 'pdf' ? MAINTENANCE_ATTACHMENT_MAX_BYTES : RECEIPT_SOURCE_MAX_BYTES;
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > max) return receiptInvalid();
  if (source === 'pdf') {
    const bytes = new Uint8Array(await file.arrayBuffer()); guard();
    if (bytes.length !== file.size) return receiptInvalid();
    return prepareReceipt(file.name, 'application/pdf', bytes);
  }
  const header = new Uint8Array(await file.slice(0, RECEIPT_JPEG_HEADER_BYTES).arrayBuffer()); guard();
  const dimensions = receiptPhotoDimensions(header);
  const url = URL.createObjectURL(file), image = new Image(), canvas = document.createElement('canvas');
  try {
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('Choose a readable JPEG receipt photo.')); image.src = url; }); guard();
    const width = image.naturalWidth, height = image.naturalHeight;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > RECEIPT_SOURCE_MAX_PIXELS
      || !(width === dimensions.width && height === dimensions.height || width === dimensions.height && height === dimensions.width)) return receiptInvalid();
    const scale = Math.min(1, MAINTENANCE_ATTACHMENT_MAX_PHOTO_SIDE / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d'); if (!context) return unavailable();
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0, canvas.width, canvas.height);
    guard(); const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', MAINTENANCE_ATTACHMENT_PHOTO_QUALITY)); guard();
    if (!blob || blob.type !== 'image/jpeg' || blob.size < 1 || blob.size > MAINTENANCE_ATTACHMENT_MAX_BYTES) return receiptInvalid();
    const bytes = new Uint8Array(await blob.arrayBuffer()); guard();
    if (bytes.length !== blob.size) return receiptInvalid();
    return prepareReceipt(file.name, 'image/jpeg', bytes);
  } finally {
    image.onload = null; image.onerror = null; image.src = ''; canvas.width = 0; canvas.height = 0; URL.revokeObjectURL(url);
  }
}

export function createMaintenanceAttachmentFiles(): MaintenanceAttachmentFiles {
  let activePicker: (() => void) | undefined;
  const artifacts = new WeakMap<DisposableMaintenanceAttachment, { file: File | null; url: string; active: boolean; handing: boolean; guard: MaintenanceAttachmentGuard }>();
  return {
    startup: async () => {}, // This document owns all browser URLs; none survive a new app lifetime.
    pick(source, guard) {
      return new Promise((resolve, reject) => {
        let input: HTMLInputElement | undefined, settled = false, timer: ReturnType<typeof setTimeout> | undefined;
        const clear = () => {
          if (timer) clearTimeout(timer);
          window.removeEventListener('focus', focus); input?.removeEventListener('change', change); input?.removeEventListener('cancel', cancel);
          if (input) { input.value = ''; input.remove(); }
          if (activePicker === cancel) activePicker = undefined;
        };
        const finish = (file: File | null) => {
          if (settled) return; settled = true; clear();
          try { guard(); if (!file) resolve(null); else void selected(file, source, guard).then(resolve, reject); } catch (error) { reject(error); }
        };
        const change = () => {
          if (input?.files && input.files.length > 1) { settled = true; clear(); reject(new Error('Choose one receipt at a time.')); }
          else finish(input?.files?.[0] ?? null);
        };
        const cancel = () => finish(null);
        // Modern browsers emit cancel; this fallback also removes abandoned hidden inputs.
        const focus = () => { if (timer) clearTimeout(timer); timer = setTimeout(change, 300); };
        try {
          guard(); activePicker?.();
          if (source !== 'photo' && source !== 'camera' && source !== 'pdf') return receiptInvalid();
          input = document.createElement('input'); input.type = 'file'; input.multiple = false;
          input.accept = source === 'pdf' ? 'application/pdf,.pdf' : 'image/jpeg,.jpg,.jpeg';
          if (source === 'camera') input.setAttribute('capture', 'environment');
          input.style.display = 'none';
          input.addEventListener('change', change); input.addEventListener('cancel', cancel); window.addEventListener('focus', focus);
          activePicker = cancel; document.body.appendChild(input); guard(); input.click();
        } catch (error) { settled = true; clear(); reject(error); }
      });
    },
    async open(attachment, bytes, guard, onDisposed?: () => void) {
      guard(); const prepared = openedReceipt(attachment, bytes);
      let url = '';
      try {
        const file = new File([new Uint8Array(prepared.bytes)], prepared.attachment.name, { type: prepared.attachment.contentType });
        // A PDF has no browser preview URL and no iframe/object/embed. Handoff is explicit.
        if (prepared.attachment.contentType === 'image/jpeg') url = URL.createObjectURL(file);
        guard(); const state = { file: file as File | null, url, active: true, handing: false, guard };
        const artifact: DisposableMaintenanceAttachment = Object.freeze({ attachment: prepared.attachment,
          get uri() { return state.active ? state.url : ''; },
          async dispose() {
            state.active = false; if (state.url) URL.revokeObjectURL(state.url); state.url = ''; state.file = null;
            const notify = onDisposed; onDisposed = undefined;
            try { notify?.(); } catch { /* An observer cannot turn successful cleanup into failure. */ }
          },
        });
        artifacts.set(artifact, state); return artifact;
      } catch (error) { if (url) URL.revokeObjectURL(url); throw error; }
      finally { prepared.bytes.fill(0); }
    },
    async handoff(file, guard) {
      const state = artifacts.get(file);
      if (!state?.active || state.handing || !state.file) return unavailable();
      state.handing = true;
      let anchor: HTMLAnchorElement | undefined;
      try {
        state.guard(); guard();
        const files = [state.file];
        // Both dispatch paths run synchronously before this function's first await.
        if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files })) {
          state.guard(); guard();
          const handoff = navigator.share({ files });
          try { await handoff; } catch (error) { if (!(error && typeof error === 'object' && 'name' in error && error.name === 'AbortError')) throw error; }
        } else {
          if (!state.url) state.url = URL.createObjectURL(state.file);
          anchor = document.createElement('a'); anchor.href = state.url; anchor.download = file.attachment.name; anchor.rel = 'noopener'; anchor.style.display = 'none';
          document.body.appendChild(anchor); state.guard(); guard(); anchor.click(); anchor.remove();
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        }
        state.guard(); guard();
      } finally { anchor?.remove(); await file.dispose(); }
    },
  };
}
