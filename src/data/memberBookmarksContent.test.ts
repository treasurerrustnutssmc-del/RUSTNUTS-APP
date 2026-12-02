import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSavedContent, savedGallerySource, sourceMedia, type BookmarkContent } from './memberBookmarksContent';
import { createBookmarksApi } from './memberBookmarksApi';
import { bookmarkTarget, type BookmarkRef, type BookmarkTarget } from '../domain/memberBookmarks';
import { demoChatData, demoPastRides } from './chat/demoChatData';
import { DEMO_DATA, STORY_NOW, STORY_TODAY } from './demoStory.testkit';
const ref: BookmarkRef = { kind: 'chat_media', targetId: 'photo' };
const target: BookmarkTarget = { ...ref, title: 'Family', excerpt: null, conversationId: 'family', archived: false, mediaKind: 'photo', messageId: 'message' };
const content: BookmarkContent = { kind: 'chat_media', target, media: { id: 'photo', messageId: 'message', kind: 'photo', path: 'private.jpg',
  posterPath: null, width: 100, height: 100, durationMs: null, position: 0, conversationId: 'family', authorId: 'rider', createdAt: '2026-12-02T00:00:00Z' } };
test('Saved content rechecks ownership after exact lookup and rejects source identity changes', async () => {
  let count = 0;
  assert.equal(await readSavedContent(ref, async () => ++count === 1 ? target : null, async () => content), null);
  assert.equal(await readSavedContent(ref, async () => target, async () => ({ ...content, media: { ...content.media, gallery: { rideId: null, caption: 'wrong origin' } } })), null);
  assert.equal(await readSavedContent(ref, async () => target, async () => ({ ...content, media: { ...content.media, id: 'second' } })), null);
  assert.equal(await readSavedContent(ref, async () => target, async () => ({ ...content, media: { ...content.media, kind: 'video' } })), null);
  assert.deepEqual(await readSavedContent(ref, async () => target, async () => content), content);
});
test('Saved content refuses before source read and surfaces failures for clearing/retry', async () => {
  let read = false;
  assert.equal(await readSavedContent(ref, async () => null, async () => { read = true; return content; }), null);
  assert.equal(read, false);
  await assert.rejects(readSavedContent(ref, async () => target, async () => { throw new Error('Offline'); }), /Offline/);
});
test('extended API maps exact current source metadata and refuses mismatched content', async () => {
  const rawTarget = { title: 'Family', excerpt: null, conversation_id: 'family', archived: false, media_kind: 'photo', message_id: 'message' };
  const rawMedia = { id: 'photo', message_id: 'message', conversation_id: 'family', author_id: 'rider', created_at: '2026-12-02T00:00:00Z',
    kind: 'photo', path: 'private.jpg', poster_path: null, width: 100, height: 100, duration_ms: null, position: 0 };
  const api = createBookmarksApi(async name => ({ data: name === 'member_bookmark_content' ?
    { kind: 'chat_media', target_id: 'photo', target: rawTarget, media: rawMedia } : rawTarget, error: null }));
  assert.equal((await api.resolve(ref))?.messageId, 'message');
  assert.equal((await api.content(ref))?.kind, 'chat_media');
  const wrong = createBookmarksApi(async () => ({ data: { kind: 'gallery_media', target_id: 'photo', target: rawTarget, media: rawMedia }, error: null }));
  await assert.rejects(wrong.content(ref), /Saved items/);
});

test('document content maps only the selected body and pins historical versions after source recheck', async () => {
  const documentRef: BookmarkRef = { kind: 'document', targetId: 'doc' };
  const documentTarget = { title: 'Policy', excerpt: 'v2', conversation_id: null, archived: false, version_id: 'v2' };
  const raw = { kind: 'document', target_id: 'doc', target: documentTarget, version_id: 'v1', body: 'Historical current-authorised text',
    library: { documents: [{ id: 'doc', chapter_id: null, kind: 'policy', title: 'Policy', asks_sign_off: false,
      review_months: null, reviewed_on: null, created_by: null, created_at: '2026-01-01T00:00:00Z' }],
    versions: [1, 2].map(number => ({ id: `v${number}`, document_id: 'doc', number, label: `v${number}`, what_changed: '', fresh_sign_off: false,
      approving_body: 'nec', approved_on: '2026-01-01', commences_on: '2026-01-01', published_by: null, published_at: '2026-01-01T00:00:00Z' })), signoffs: [] } };
  const api = createBookmarksApi(async name => ({ data: name === 'member_bookmark_content' ? raw : documentTarget, error: null }));
  const found = await readSavedContent(documentRef, api.resolve, api.content, 'v1');
  assert.equal(found?.kind, 'document');
  if (found?.kind !== 'document') return;
  assert.equal(found.library.documentVersions?.[0].body, raw.body);
  assert.equal(found.library.documentVersions?.[1].body, null, 'unread bodies are not copied');
  assert.equal(await readSavedContent(documentRef, api.resolve, api.content), null, 'current entry never substitutes an old version');
});

test('listing content reads fresh status and details without using a cached listing snapshot', async () => {
  const listingRef: BookmarkRef = { kind: 'listing', targetId: 'listing' };
  const listingTarget = { title: 'Rear wheel', excerpt: 'Wanted', conversation_id: null, archived: false, status: 'Found' };
  const api = createBookmarksApi(async name => ({ data: name === 'member_bookmark_content' ? { kind: 'listing', target_id: 'listing', target: listingTarget,
    listing: { id: 'listing', seller_id: 'seller', kind: 'wanted', title: 'Rear wheel', details: 'Fresh details', price_dollars: null,
      photos: [], listed_at: '2020-01-01T00:00:00Z', sold_at: '2020-01-02T00:00:00Z', taken_down_at: null } } : listingTarget, error: null }));
  const found = await readSavedContent(listingRef, api.resolve, api.content);
  assert.equal(found?.target.status, 'Found');
  assert.equal(found?.kind === 'listing' && found.listing.details, 'Fresh details');
});

test('Saved demo gallery round-trip retains Run to Lorne outside the current ride catalogue', () => {
  const chat = demoChatData(STORY_NOW, DEMO_DATA.rides);
  const sources = { club: { ...DEMO_DATA, rides: [...demoPastRides(STORY_NOW), ...DEMO_DATA.rides] },
    conversations: chat.conversations, messages: chat.messages, blocks: [], reportedMessageIds: [], gallery: chat.gallery, today: STORY_TODAY };
  const galleryRef = { kind: 'gallery_media' as const, targetId: 'demo-g-1' };
  const me = DEMO_DATA.members.find(member => member.id === 'm-rusty')!;
  assert.equal(bookmarkTarget(me, galleryRef, sources)?.title, 'Run to Lorne');
  const feed = sourceMedia(galleryRef, sources)!;
  const roundTrip = savedGallerySource(feed)!;
  assert.equal(bookmarkTarget(me, galleryRef, { ...sources, club: DEMO_DATA, gallery: [roundTrip] })?.title, 'Run to Lorne');
});

test('a listing changed during the final resolve cannot pair a new status or title with stale details', async () => {
  const listingRef: BookmarkRef = { kind: 'listing', targetId: 'race' };
  const initial: BookmarkTarget = { ...listingRef, title: 'Rear wheel', excerpt: '$50', status: null, conversationId: null, archived: false };
  const old: BookmarkContent = { kind: 'listing', target: initial, listing: { id: 'race', sellerId: 'seller', kind: 'sell',
    title: 'Rear wheel', priceDollars: 50, details: 'Available', photos: [], listedAt: '2026-01-01T00:00:00Z', soldAt: null, takenDownAt: null } };
  for (const changed of [{ ...initial, status: 'Sold' as const }, { ...initial, title: 'Updated wheel' }, { ...initial, excerpt: '$60' }]) {
    let finish!: (value: BookmarkTarget) => void; let calls = 0;
    const result = readSavedContent(listingRef, async () => ++calls === 1 ? initial : new Promise(resolve => { finish = resolve; }), async () => old);
    await new Promise(resolve => setImmediate(resolve));
    finish(changed);
    await assert.rejects(result, /listing changed/i);
  }
});
