import { test } from 'node:test';
import assert from 'node:assert/strict';
import { member, planningClub, who } from './planning.testkit';
import { bookmarkTarget, setBookmark, listBookmarks, type BookmarkSources, type BookmarkRef } from './memberBookmarks';
import type { ClubDocument, DocumentVersion } from './types';
import type { GalleryItem } from './gallery';
import type { Listing } from './social/swap';
import type { Message } from './chat';

const now = '2026-12-02T01:00:00Z';
const doc: ClubDocument = { id: 'doc', kind: 'policy', chapterId: null, title: 'Ride policy', asksSignOff: false,
  reviewMonths: null, reviewedOn: null, createdBy: 'rider', createdAt: now };
const version = (n: number, commencesOn = '2026-01-01'): DocumentVersion => ({ id: `v${n}`, documentId: doc.id, number: n,
  label: `v${n}`, body: `Private version ${n}`, whatChanged: '', freshSignOff: false, approvingBody: 'nec', approvedOn: '2026-01-01',
  commencesOn, publishedBy: 'rider', publishedAt: now });
const gallery: GalleryItem = { id: 'same', uploadedBy: 'rider', rideId: null, kind: 'video', path: 'gallery/private.mp4',
  posterPath: null, width: 800, height: 600, durationMs: 1000, caption: 'A gallery video', websiteOk: true,
  websiteDeclinedAt: null, onWebsite: true, createdAt: now, removedAt: null };
const listing: Listing = { id: 'listing', sellerId: 'rider', kind: 'wanted', title: 'Rear wheel', details: 'Current details',
  priceDollars: null, photos: [], listedAt: now, soldAt: '2020-01-01T00:00:00Z', takenDownAt: null };
const message: Message = { id: 'message', conversationId: 'family', authorId: 'rider', body: 'Family picture', createdAt: now,
  removedAt: null, replyToId: null, reactions: [], media: ['same', 'second'].map((id, position) => ({ id, messageId: 'message',
    kind: 'photo', path: `private/${id}.jpg`, posterPath: null, width: 800, height: 600, durationMs: null, position })) };
function sources(over: Partial<BookmarkSources> = {}): BookmarkSources {
  return { club: planningClub({ documents: [doc], documentVersions: [version(1), version(2, '2027-01-01')] }),
    conversations: [{ id: 'family', kind: 'family', chapterId: null, rideId: null, committee: null, pinnedMessageId: null,
      memberIds: [], name: null, createdBy: null }], messages: [message], blocks: [], reportedMessageIds: [],
    gallery: [gallery], listings: [listing], reportedListingIds: [], today: '2026-12-02', ...over };
}
const ref = (kind: BookmarkRef['kind'], targetId: string): BookmarkRef => ({ kind, targetId });

test('Saved documents follow the current version without copying a body; Family and pending stay excluded', () => {
  const data = sources(); const me = who(data.club, 'sec'); const r = ref('document', 'doc');
  assert.equal(bookmarkTarget(me, r, data)?.versionId, 'v1');
  assert.equal(bookmarkTarget(me, r, { ...data, today: '2027-01-02' })?.versionId, 'v2');
  assert.equal(bookmarkTarget(member('f', { status: 'family' }), r, data), null);
  assert.equal(bookmarkTarget(member('p', { approval: 'pending' }), r, data), null);
  const saved = setBookmark(me, [], r, true, data, now);
  assert.deepEqual(Object.keys(saved[0]).sort(), ['kind', 'memberId', 'savedAt', 'targetId']);
  assert.equal(JSON.stringify(listBookmarks(me, saved, data)).includes('Private version'), false);
  assert.equal(listBookmarks(me, saved, { ...data, club: { ...data.club, documents: [] } })[0].target, null);
});

test('Saved media uses the exact origin and attachment; website approval never widens gallery access', () => {
  const data = sources(); const me = who(data.club, 'sec'); const family = member('f', { status: 'family' });
  assert.equal(bookmarkTarget(me, ref('gallery_media', 'same'), data)?.mediaKind, 'video');
  assert.equal(bookmarkTarget(me, ref('chat_media', 'same'), data)?.mediaKind, 'photo');
  assert.ok(bookmarkTarget(family, ref('chat_media', 'second'), data));
  assert.equal(bookmarkTarget(family, ref('gallery_media', 'same'), data), null);
  const removed = { ...data, messages: [{ ...message, media: [message.media[1]] }] };
  assert.equal(bookmarkTarget(me, ref('chat_media', 'same'), removed), null);
  assert.ok(bookmarkTarget(me, ref('gallery_media', 'same'), removed));
  assert.equal(bookmarkTarget(me, ref('gallery_media', 'same'), { ...data, gallery: [{ ...gallery, removedAt: now }] }), null);
  assert.equal(bookmarkTarget(me, ref('chat_media', 'same'), { ...data, reportedMessageIds: ['message'] }), null);
  assert.equal(bookmarkTarget(me, ref('chat_media', 'same'), { ...data, messages: [{ ...message, removedAt: now }] }), null);
  for (const kind of ['gallery_media', 'chat_media'] as const) {
    assert.equal(bookmarkTarget(me, ref(kind, 'same'), { ...data, blocks: [{ blockerId: me.id, blockedId: 'rider' }] }), null);
  }
});

test('Saved listings retain old sold/found status but lose access on reports, either block, removal or seller suspension', () => {
  const data = sources(); const me = who(data.club, 'sec'); const r = ref('listing', 'listing');
  assert.equal(bookmarkTarget(me, r, data)?.status, 'Found');
  assert.equal(bookmarkTarget(me, r, { ...data, listings: [{ ...listing, kind: 'sell', priceDollars: 5 }] })?.status, 'Sold');
  assert.equal(bookmarkTarget(member('f', { status: 'family' }), r, data), null);
  for (const hidden of [
    { ...data, reportedListingIds: ['listing'] },
    { ...data, blocks: [{ blockerId: me.id, blockedId: 'rider' }] },
    { ...data, blocks: [{ blockerId: 'rider', blockedId: me.id }] },
    { ...data, listings: [{ ...listing, takenDownAt: now }] },
    { ...data, club: { ...data.club, members: data.club.members.map(m => m.id === 'rider' ? { ...m, approval: 'pending' as const } : m) } },
  ]) assert.equal(bookmarkTarget(me, r, hidden), null);
});

test('every extended kind keeps idempotence and can remove an unavailable reference', () => {
  const data = sources(); const me = who(data.club, 'sec');
  for (const r of [ref('document', 'doc'), ref('listing', 'listing'), ref('gallery_media', 'same'), ref('chat_media', 'same')]) {
    const saved = setBookmark(me, [], r, true, data, now);
    assert.deepEqual(setBookmark(me, saved, r, true, data, '2027-01-01T00:00:00Z'), saved);
    assert.deepEqual(setBookmark({ ...me, approval: 'pending' }, saved, r, false, data, now), []);
  }
});

test('chat attachment access follows direct participants and topic parent membership without accepting voice notes', () => {
  const data = sources(); const me = who(data.club, 'sec'); const r = ref('chat_media', 'same');
  for (const kind of ['direct', 'group'] as const) {
    const conversation = { ...data.conversations[0], kind, memberIds: [me.id, 'rider'] };
    const allowed = { ...data, conversations: [conversation] };
    assert.ok(bookmarkTarget(me, r, allowed));
    assert.equal(bookmarkTarget(me, r, { ...allowed, conversations: [{ ...conversation, memberIds: ['rider'] }] }), null);
  }
  const group = { ...data.conversations[0], kind: 'group' as const, id: 'parent', memberIds: [me.id] };
  const topic = { ...data.conversations[0], kind: 'topic' as const, parentId: 'parent' };
  assert.ok(bookmarkTarget(me, r, { ...data, conversations: [group, topic] }));
  assert.equal(bookmarkTarget(me, r, { ...data, conversations: [{ ...group, memberIds: [] }, topic] }), null);
  assert.equal(bookmarkTarget(me, r, { ...data, messages: [{ ...message, media: [{ ...message.media[0], kind: 'voice' }] }] }), null);
});
