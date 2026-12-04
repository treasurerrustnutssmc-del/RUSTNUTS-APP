import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureChat, fixtureData } from './parityFixture.testkit';
import { gallerySearchFrom, galleryOptionsFrom, rideAlbumsFrom } from './chat/gallerySearch';
import { feedFrom, rideWallFrom } from './chat/chatList';
import { bookmarkTarget } from '../domain/memberBookmarks';
import { reportContentProblem, REPORT_KIND_LABEL } from '../domain/reports';
import type { GalleryItem } from '../domain/gallery';

function fixture() {
  const club = fixtureData();
  const me = club.members.find(m => m.id === 'spanner')!;
  const chat = fixtureChat();
  const ride = club.rides[0];
  const item: GalleryItem = { id: 'reported-gallery', uploadedBy: 'rusty', rideId: ride.id,
    kind: 'video', path: 'gallery/rusty/video.mp4', posterPath: 'gallery/rusty/poster.jpg',
    width: 100, height: 100, durationMs: 1000, caption: 'Private caption', createdAt: '2011-01-01T00:00:00Z',
    removedAt: null, websiteOk: false, onWebsite: false, websiteDeclinedAt: null };
  chat.gallery = [item]; chat.messages = []; chat.blocks = [];
  return { club, me, chat, item, ride };
}

test('an own open gallery request disappears from search, totals, options, old feeds and album covers', () => {
  const { club, me, chat, item, ride } = fixture();
  const hidden = { ...chat, reportedGalleryIds: [item.id] };
  assert.equal(gallerySearchFrom(hidden, club, me, {}).total, 0);
  assert.deepEqual(galleryOptionsFrom(hidden, club, me, '2030-01-01').postedYears, []);
  assert.deepEqual(galleryOptionsFrom(hidden, club, me, '2030-01-01').authorIds, []);
  assert.equal(feedFrom(hidden, club, me).length, 0);
  assert.equal(rideWallFrom(hidden, club, me, ride.id).media.length, 0);
  const album = rideAlbumsFrom(hidden, club, me, {}, '2030-01-01').items.find(a => a.ride.id === ride.id)!;
  assert.equal(album.cover, null); assert.equal(album.count, 0);
  assert.equal(gallerySearchFrom(chat, club, me, {}).total, 1, 'another reader or dismissed request keeps ordinary access');
});

test('Saved keeps a reference but exposes no gallery metadata while its own request is open', () => {
  const { club, me, chat, item } = fixture();
  const sources = { ...chat, club, reportedMessageIds: [], reportedGalleryIds: [item.id] };
  assert.equal(bookmarkTarget(me, { kind: 'gallery_media', targetId: item.id }, sources), null);
  assert.ok(bookmarkTarget(me, { kind: 'gallery_media', targetId: item.id }, { ...sources, reportedGalleryIds: [] }));
});

test('gallery has its shared queue label but cannot bypass keyed submission through generic reporting', () => {
  const { me, item } = fixture();
  assert.equal((REPORT_KIND_LABEL as Record<string, string>).gallery_media, 'Gallery photo or video');
  assert.equal(reportContentProblem(me, 'gallery_media', { kind: 'gallery_media' as never,
    id: item.id, authorId: 'rusty', gone: false, snapshot: '' }, ''), 'Use Request removal for a gallery photo or video.');
});
