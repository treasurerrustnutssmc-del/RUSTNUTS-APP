import { AlbumHandoffUnavailable } from './albumExportFailures';
import type { AlbumExportFiles } from './albumExportPorts';

/** Metro selects the native or web module. Other runtimes have no private file handoff. */
export function createAlbumExportFiles(): AlbumExportFiles {
  const unavailable = async (): Promise<never> => { throw new AlbumHandoffUnavailable(); };
  return { platform: 'native', openBytes: unavailable, newSink: unavailable, canHandoff: async () => false };
}
