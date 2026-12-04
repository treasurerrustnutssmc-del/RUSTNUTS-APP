import type { DisposableMaintenanceAttachment, MaintenanceAttachment, MaintenanceAttachmentContentType } from '../domain/maintenanceAttachments';

export type MaintenanceAttachmentSource = 'photo' | 'camera' | 'pdf';
export type MaintenanceAttachmentGuard = () => void;
export interface PreparedMaintenanceAttachment {
  name: string;
  contentType: MaintenanceAttachmentContentType;
  /** Canonical, copied, bounded bytes. The caller clears these after capturing its attempt. */
  bytes: Uint8Array;
}
export interface MaintenanceAttachmentFiles {
  pick(source: MaintenanceAttachmentSource, guard: MaintenanceAttachmentGuard): Promise<PreparedMaintenanceAttachment | null>;
  /** Preserve the returned artifact's identity through handoff. Notify once after successful disposal. */
  open(attachment: MaintenanceAttachment, bytes: Uint8Array, guard: MaintenanceAttachmentGuard, onDisposed?: () => void): Promise<DisposableMaintenanceAttachment>;
  /** Explicit handoff only; resolution does not mean the receiving app saved a copy. */
  handoff(file: DisposableMaintenanceAttachment, guard: MaintenanceAttachmentGuard): Promise<void>;
  /** Confined to this feature's generated temporary prefix, once per app lifetime. */
  startup(): Promise<void>;
}
