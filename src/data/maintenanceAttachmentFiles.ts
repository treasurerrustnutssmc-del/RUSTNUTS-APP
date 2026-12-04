import { MAINTENANCE_ATTACHMENT_UNAVAILABLE } from '../domain/maintenanceAttachments';
import type { MaintenanceAttachmentFiles } from './maintenanceAttachmentFilePort';

/** Non-platform fallback. Metro selects the native/web implementation; tests inject the port. */
export function createMaintenanceAttachmentFiles(): MaintenanceAttachmentFiles {
  const unavailable = async (): Promise<never> => { throw new Error(MAINTENANCE_ATTACHMENT_UNAVAILABLE); };
  return { pick: unavailable, open: unavailable, handoff: unavailable, startup: async () => {} };
}
