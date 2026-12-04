import { albumSlideshowMatches, albumSlideshowPhotos, type AlbumSlideshowRef } from '../domain/albumSlideshow';
import type { FeedItem, MediaSource } from './chat/chatContext';
import type { GalleryPhotoPage } from './chat/gallerySearch';
import type { PhotoCursor } from './chat/photoCursor';

export const ALBUM_SLIDESHOW_LEASE_MS = 30_000;
export const ALBUM_SLIDESHOW_PLAY_MS = 8_000;
const unavailable = 'This photo is no longer available. Choose another or refresh the album.';
const failed = 'The photo couldn’t be checked. Connect and try again.';
export interface AlbumSlideshowImagePort {
  load(source: MediaSource, current: () => boolean): Promise<MediaSource>;
  clear(): void;
}
export interface AlbumSlideshowSource {
  current(): boolean;
  owner(): Promise<boolean>;
  page(before?: PhotoCursor): Promise<GalleryPhotoPage>;
  lookup(ref: AlbumSlideshowRef): Promise<FeedItem | null>;
  url(path: string): Promise<MediaSource>;
  /** Web materializes private bytes without HTTP caching; native uses the existing source. */
  image?: AlbumSlideshowImagePort;
}
export interface AlbumSlideshowPhoto { item: FeedItem; source: MediaSource; expiresAt: number }
export interface AlbumSlideshowState {
  phase: 'loading' | 'ready' | 'empty' | 'unavailable' | 'error';
  refs: AlbumSlideshowRef[];
  index: number;
  photo: AlbumSlideshowPhoto | null;
  cursor?: PhotoCursor;
  nextCursor: PhotoCursor | null;
  playing: boolean;
  error: string | null;
}
const initial = (): AlbumSlideshowState => ({ phase: 'loading', refs: [], index: 0, photo: null, nextCursor: null, playing: false, error: null });
const samePhoto = (a: FeedItem, b: FeedItem) => a.path === b.path && a.authorId === b.authorId &&
  a.createdAt === b.createdAt && a.gallery?.caption === b.gallery?.caption;

/** Shared with native/auth callbacks, which must clear before React commits another render. */
export function createAlbumSlideshowLifetime() {
  let active: object | null = null;
  let invalidate: (() => void) | null = null;
  const clear = (source?: object) => {
    if (source && active !== source) return;
    const previous = invalidate;
    active = null;
    invalidate = null;
    previous?.();
  };
  return {
    current: (source: object) => active === source,
    activate(source: object, onClear: () => void) { clear(); active = source; invalidate = onClear; },
    clear,
  };
}

/** All image-bearing state is leased. Every async hop checks the captured request and owner. */
export function createAlbumSlideshow(rideId: string, source: AlbumSlideshowSource, now = Date.now) {
  let generation = 0;
  let playbackEpoch = 0;
  let state = initial();
  const listeners = new Set<() => void>();
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  const publish = (next: AlbumSlideshowState) => { state = next; listeners.forEach(listener => listener()); };
  const hide = (next: AlbumSlideshowState) => { source.image?.clear(); publish(next); };
  const clearDeadline = () => { clearTimeout(deadlineTimer); deadlineTimer = undefined; };
  const valid = (request: number) => request === generation && source.current();
  const check = async (request: number) => {
    if (!valid(request)) throw new Error(failed);
    const owned = await source.owner();
    if (!owned || !valid(request)) throw new Error(failed);
  };
  const fail = (request: number, message = failed) => {
    if (request === generation) hide({ ...state, phase: 'error', photo: null, playing: false, error: message });
  };
  const show = async (index: number, playing: boolean) => {
    const ref = state.refs[index];
    if (!ref) return;
    const request = ++generation;
    const playingAtStart = playbackEpoch;
    const expiresAt = now() + ALBUM_SLIDESHOW_LEASE_MS;
    const current = () => valid(request) && now() < expiresAt;
    clearDeadline();
    hide({ ...state, phase: 'loading', index, photo: null, playing, error: null });
    // Bound pending material as well as displayed content. Late replies cannot restart this lease.
    deadlineTimer = setTimeout(() => {
      if (request === generation) {
        generation++;
        hide({ ...state, phase: 'error', photo: null, playing: false, error: failed });
      }
    }, ALBUM_SLIDESHOW_LEASE_MS);
    try {
      await check(request);
      const item = await source.lookup(ref);
      await check(request);
      if (!albumSlideshowMatches(ref, item, rideId)) {
        hide({ ...state, phase: 'unavailable', photo: null, playing: false, error: unavailable });
        return;
      }
      const url = await source.url(item.path);
      await check(request);
      const displayedSource = source.image ? await source.image.load(url, current) : url;
      await check(request);
      // A cached signed URL is not current permission. Check again after resolving it.
      const confirmed = await source.lookup(ref);
      await check(request);
      if (!current()) throw new Error(failed);
      if (!albumSlideshowMatches(ref, confirmed, rideId) || !samePhoto(item, confirmed)) {
        hide({ ...state, phase: 'unavailable', photo: null, playing: false, error: unavailable });
        return;
      }
      publish({ ...state, phase: 'ready', photo: { item: confirmed, source: displayedSource, expiresAt },
        playing: playing && playingAtStart === playbackEpoch && index < state.refs.length - 1, error: null });
    } catch { fail(request); }
    finally { if (request === generation) clearDeadline(); }
  };
  const loadPage = async (before?: PhotoCursor) => {
    const request = ++generation;
    clearDeadline();
    hide({ ...initial(), cursor: before });
    try {
      await check(request);
      const page = await source.page(before);
      await check(request);
      const refs = albumSlideshowPhotos(page.items);
      publish({ ...initial(), cursor: before, refs, nextCursor: page.nextCursor, phase: refs.length ? 'loading' : 'empty' });
      if (refs.length) await show(0, false);
    } catch { fail(request); }
  };
  const visible = () => source.current() && state.phase === 'ready' && state.photo && state.photo.expiresAt > now() ? state.photo : null;
  return {
    snapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    visible,
    loadPage,
    invalidate() { generation++; clearDeadline(); hide(initial()); },
    move(delta: -1 | 1) { const index = state.index + delta; return index >= 0 && index < state.refs.length ? show(index, false) : Promise.resolve(); },
    play() { if (visible() && state.index < state.refs.length - 1) publish({ ...state, playing: true }); },
    pause() { playbackEpoch++; publish({ ...state, playing: false }); },
    async tick() {
      if (state.photo && state.photo.expiresAt <= now()) await show(state.index, false);
      else if (state.playing && visible()) await show(state.index + 1, true);
    },
    retry() { return state.refs.length ? show(state.index, false) : loadPage(state.cursor); },
    older() { return state.nextCursor ? loadPage(state.nextCursor) : Promise.resolve(); },
    imageFailed() { generation++; clearDeadline(); hide({ ...state, phase: 'error', photo: null, playing: false, error: failed }); },
  };
}
