import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGalleryRefresh } from './galleryRefresh';

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
};
type Page = { query: string; items: string[]; total: number; cursor: string | null };

test('changing a search discards late results and their old total/cursor together', async () => {
  let shown: Page | null = null;
  let busy = false;
  const requests = createGalleryRefresh<Page>({ loaded: (page) => { shown = page; }, error: () => {}, busy: (value) => { busy = value; } });
  const old = deferred<Page>();
  const fresh = deferred<Page>();
  const first = requests.refresh(() => old.promise);
  requests.cancel(); // Photos cancels immediately when a new query/tab is applied.
  const second = requests.refresh(() => fresh.promise);
  old.resolve({ query: 'old', items: ['hidden-now'], total: 90, cursor: 'old-edge' });
  await first;
  assert.equal(shown, null);
  assert.equal(busy, true);
  const result = { query: 'new', items: ['new-match'], total: 1, cursor: null };
  fresh.resolve(result);
  await second;
  assert.deepEqual(shown, result);
  assert.equal(busy, false);
});

test('an older-page request cannot append into a different search or the album tab', async () => {
  let shown: Page = { query: 'photos', items: ['first'], total: 2, cursor: 'edge' };
  const requests = createGalleryRefresh<Page>({ loaded: (page) => { shown = page; }, error: () => {}, busy: () => {} });
  const oldPage = deferred<Page>();
  const loading = requests.run(() => oldPage.promise, (page) => { shown = { ...page, items: [...shown.items, ...page.items] }; });
  requests.cancel();
  await requests.refresh(async () => ({ query: 'albums', items: ['empty-2019'], total: 1, cursor: null }));
  oldPage.resolve({ query: 'photos', items: ['old-second'], total: 2, cursor: null });
  await loading;
  assert.deepEqual(shown, { query: 'albums', items: ['empty-2019'], total: 1, cursor: null });
});
