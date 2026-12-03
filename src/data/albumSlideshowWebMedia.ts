import type { AlbumSlideshowImagePort } from './albumSlideshow';
import type { MediaSource } from './chat/chatContext';

interface WebImageRuntime {
  fetch(uri: string, init: RequestInit): Promise<{ ok: boolean; blob(): Promise<Blob> }>;
  create(blob: Blob): string;
  revoke(uri: string): void;
}
const failed = () => new Error('The photo couldn’t be checked. Connect and try again.');

/** A single temporary image. The signed address is never returned to an img element. */
export function createAlbumSlideshowWebMedia(
  resolve: (source: MediaSource) => string,
  runtime: WebImageRuntime = {
    fetch: (uri, init) => fetch(uri, init),
    create: blob => URL.createObjectURL(blob),
    revoke: uri => URL.revokeObjectURL(uri),
  },
): AlbumSlideshowImagePort {
  let generation = 0;
  let abort: AbortController | null = null;
  let objectUrl: string | null = null;
  const clear = () => {
    generation++;
    abort?.abort();
    abort = null;
    if (objectUrl) runtime.revoke(objectUrl);
    objectUrl = null;
  };
  return {
    clear,
    async load(source, current) {
      clear();
      const started = generation;
      const check = () => { if (started !== generation || !current()) throw failed(); };
      try {
        check();
        abort = new AbortController();
        const response = await runtime.fetch(resolve(source), {
          cache: 'no-store', credentials: 'omit', mode: 'cors', redirect: 'error', referrerPolicy: 'no-referrer', signal: abort.signal,
        });
        check();
        if (!response.ok) throw failed();
        const blob = await response.blob();
        check();
        objectUrl = runtime.create(blob);
        return objectUrl;
      } catch {
        if (started === generation) clear();
        throw failed();
      }
    },
  };
}
