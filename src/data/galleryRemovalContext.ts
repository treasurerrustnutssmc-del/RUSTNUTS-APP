import { createContext, useContext, useLayoutEffect, useState } from 'react';
import type { GalleryGuard } from '../domain/gallerySubmission';
import { createDemoContentReportsStore } from './demoContentReports';
import type { createDemoGalleryModeration } from './demoGalleryModeration';
import type { GalleryRemovalApi } from './galleryRemovalApi';
import { createGalleryRemovalRegistry, type GalleryRemovalIO, type GalleryRemovalSession } from './galleryRemovalState';

export interface GalleryRemovalCapability extends GalleryRemovalApi {
  /** Account/session generation, independent of gallery content revisions and chat eligibility. */
  sessionKey: number;
  begin(): GalleryGuard;
  open(targetId: string): GalleryRemovalSession;
  resume(): GalleryRemovalSession | null;
}

/** Lives above account-keyed Chat providers; only explicit account erasure forgets a pending tuple. */
export function createGalleryRemovalHub() {
  let io: GalleryRemovalIO | null = null;
  const registry = createGalleryRemovalRegistry(() => {
    if (!io) throw new Error('Your account or access changed. Open your requests again.');
    return io;
  });
  const reports = createDemoContentReportsStore();
  let revision = 0;
  reports.subscribe(() => { revision++; });
  return { registry, reports, revision: () => revision,
    bind(next: GalleryRemovalIO) { io = next; return () => { if (io === next) io = null; }; } };
}
export const GalleryRemovalHubContext = createContext<ReturnType<typeof createGalleryRemovalHub> | null>(null);
export const DemoGalleryModerationContext = createContext<ReturnType<typeof createDemoGalleryModeration> | null>(null);
export function useGalleryRemovalHub() {
  const hub = useContext(GalleryRemovalHubContext);
  if (!hub) throw new Error('Gallery requests need ChatProvider.');
  return hub;
}
export function useDemoReportRevision() {
  const hub = useGalleryRemovalHub();
  const [revision, setRevision] = useState(hub.revision);
  useLayoutEffect(() => hub.reports.subscribe(() => setRevision(hub.revision())), [hub]);
  return revision;
}
export function useGalleryRemovalCapability(owner: string | null, api: GalleryRemovalApi, begin: () => GalleryGuard, sessionKey: number): GalleryRemovalCapability {
  const hub = useGalleryRemovalHub();
  useLayoutEffect(() => hub.bind({ request: api.request, begin: id => {
    if (!owner || owner !== id) throw new Error('Sign in with the original account to check this request.');
    return begin();
  } }), [hub, owner, api, begin]);
  return { ...api, begin, sessionKey,
    open: targetId => { begin()(); return hub.registry.open(owner!, targetId); },
    resume: () => { begin()(); return hub.registry.resume(owner!); } };
}
