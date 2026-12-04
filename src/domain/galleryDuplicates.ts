import type { GalleryFile } from './gallerySubmission';
import { GALLERY_MAX } from './gallery';

export type GalleryDuplicateFingerprint = { sha256: string; size: number };
export type GalleryDuplicateGroup = { ids: string[]; evidence: 'same-source' | 'matching-content' };
export type GalleryDuplicateReport = { selectionKey: string; groups: GalleryDuplicateGroup[]; checkedContentFiles: number; selectedFiles: number };
/** In-memory identity only. Never log or persist this key: it includes local source references. */
export const galleryDuplicateSelectionKey = (files: readonly GalleryFile[]): string =>
  JSON.stringify(files.map(file => [file.id, file.label, file.media, file.error ?? null]));

/** Metadata similarity is deliberately insufficient: burst photos commonly share all of it. */
export function galleryDuplicateGroups(files: readonly GalleryFile[], fingerprints: ReadonlyMap<string, GalleryDuplicateFingerprint> = new Map()): GalleryDuplicateGroup[] {
  if (files.length > GALLERY_MAX) return [];
  const contents = new Map<string, string[]>(); const sources = new Map<string, string[]>();
  const add = (groups: Map<string, string[]>, key: string, id: string) => groups.set(key, [...(groups.get(key) ?? []), id]);
  for (const file of files) {
    const media = file.media;
    if (!media) continue;
    const fingerprint = fingerprints.get(file.id);
    if (fingerprint && /^[a-f0-9]{64}$/.test(fingerprint.sha256) && Number.isSafeInteger(fingerprint.size) && fingerprint.size > 0) {
      add(contents, JSON.stringify([media.kind, fingerprint.size, fingerprint.sha256]), file.id);
    }
    // These identify a selected local source; they make no promise about equal contents.
    if (/^(?:file:\/\/\/|content:\/\/|blob:).+/.test(media.uri)) add(sources, JSON.stringify([media.kind, media.uri]), file.id);
  }
  const groups: GalleryDuplicateGroup[] = [...contents.values()].filter(ids => ids.length > 1).map(ids => ({ ids, evidence: 'matching-content' }));
  for (const ids of sources.values()) {
    if (ids.length > 1 && !groups.some(group => ids.every(id => group.ids.includes(id)))) groups.push({ ids, evidence: 'same-source' });
  }
  return groups;
}
