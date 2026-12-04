import { beginArchiveSession } from './archiveRepository';
import type { ArchiveCursor, ArchiveSelectionRef } from '../domain/archiveMaterial';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import React from 'react';
import { ALBUM_MAX_FILES, AlbumContentChanged } from '../domain/albumExport';
import type { BookmarkMediaRef } from '../domain/memberBookmarks';
import type { RideInput } from '../domain/newRide';
import { sameAlbumOriginal, type AlbumExportSource } from './albumExportPorts';
import { createAlbumExportLocalContent } from './albumExportLocalContent';
import { createAppMode } from './appMode';
import { useChat, type ChatContextValue } from './chat/chatContext';
import { useClub, type ClubContextValue } from './clubContext';
import { buildDemoData } from './demoData';
import { createGuardedAuthStorage } from './guardedAuthStorage';

const req = createRequire(import.meta.url);
const { createRoot } = req('react-dom/client'), { flushSync } = req('react-dom');
const win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() });
Object.assign(globalThis, { window: win, location: new URL('https://demo.invalid') });
function substitute(name: string, exports: unknown) {
  const id = req.resolve(name);
  req.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}
const now = new Date(), disk = { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };
const mode = createAppMode(disk, true), auth = createGuardedAuthStorage(disk, 'synthetic');
const actor = randomUUID(), peer = randomUUID(), ride = randomUUID(), media = randomUUID(), sessionId = randomUUID();
let iat = 1, live = false;
const session = () => ({ user: { id: actor }, access_token: [
  Buffer.from('{"alg":"RS256"}').toString('base64url'), Buffer.from(JSON.stringify({ session_id: sessionId, iat })).toString('base64url'), 'eA',
].join('.') });
const seed = buildDemoData(now);
const baseline = { ...seed, members: [{ ...seed.members[0], id: actor }, { ...seed.members[1], id: peer }],
  rides: [{ ...seed.rides[0], id: ride }], positions: [] };
let accepted = baseline;
const authListeners = new Set<(event: string, value: ReturnType<typeof session>) => void>();
const client = { auth: { getSession: async () => ({ data: { session: session() }, error: null }),
  onAuthStateChange(fn: (event: string, value: ReturnType<typeof session>) => void) {
    authListeners.add(fn); return { data: { subscription: { unsubscribe: () => authListeners.delete(fn) } } };
  } }, rpc: async () => ({ data: [], error: null }), from: () => ({ select: async () => ({ data: [], error: null }) }),
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {} };
const pass = ({ children }: { children?: React.ReactNode }) => children;
substitute('react-native', { Platform: { OS: 'web', select: (v: { web?: unknown; default?: unknown }) => v.web ?? v.default },
  View: pass, ActivityIndicator: () => null, AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } });
substitute('expo-crypto', { randomUUID });
substitute('./config', { SUPABASE_URL: 'https://fixture.invalid', SUPABASE_PUBLISHABLE_KEY: 'synthetic' });
substitute('./supabase', { supabase: () => client, accountAuthStorage: () => auth, friendlyError: (e: unknown) => e });
substitute('./reviewMode', { appMode: mode, demoSession: { now: () => now }, liveDataOn: () => live });
substitute('./chat/demoMedia', { DEMO_MEDIA: { 'demo/twisties.jpg': 1 } });
substitute('@react-native-async-storage/async-storage', disk);
substitute('./liveRideSource', { bindDemoLive() {} });
substitute('./liveData', { loadClub: async () => ({ ...accepted }) });
substitute('./notificationsApi', { loadNotificationPrefs: async () => null });
for (const path of ['./chat/media', './clearChatNotifications', './guestCharityApi', './pushDevice', './reportPdfFile', './boardFilePick']) substitute(path, {});
const { DemoClubProvider } = req('./DemoClubProvider'), { LiveClubProvider } = req('./LiveClubProvider');
const { ChatProvider } = req('./chat/ChatProvider');
const { LendingHubProvider } = req('./lending/LendingHub'), { LostPropertyHubProvider } = req('./lostPropertyHub');
function fixture(isLive: boolean) {
  live = isLive;
  let club!: ClubContextValue, chat!: ChatContextValue, commits = 0;
  function Probe() {
    const currentClub = useClub(), currentChat = useChat();
    React.useLayoutEffect(() => { club = currentClub; chat = currentChat; commits++; }); return null;
  }
  const root = createRoot(container()), el = React.createElement;
  const render = () => flushSync(() => root.render(el(LendingHubProvider, null, el(LostPropertyHubProvider, null,
    el(isLive ? LiveClubProvider : DemoClubProvider, null, el(ChatProvider, null, el(Probe)))))));
  render();
  if (!isLive) flushSync(() => club.signInAs('m-rusty'));
  return { club: () => club, chat: () => chat, commits: () => commits, render, end: () => flushSync(() => root.unmount()) };
}
const signal = new AbortController().signal;
test('missing credit history is bounded and unrelated removals preserve known ride and credit continuity', () => {
  const [ride] = baseline.rides, [owner] = baseline.members;
  const rows = { rides: [ride], members: [owner] }, facts = createAlbumExportLocalContent(rows);
  const known = facts.capture(ride.id); known.watchOriginal(owner.id);
  const missing = facts.capture(ride.id); missing.watchCredits(['missing']);
  const transient = Array.from({ length: ALBUM_MAX_FILES }, (_, i) => ({ ...owner, id: 'transient-' + i }));
  facts.publish({ ...rows, members: [...rows.members, ...transient] }); facts.publish(rows);
  missing.guard(); known.guard();
  facts.publish({ ...rows, members: [...rows.members, { ...owner, id: 'one-more' }] }); facts.publish(rows);
  known.guard(); assert.throws(missing.guard, AlbumContentChanged);
  const fresh = facts.capture(ride.id); fresh.watchCredits(['missing']); fresh.guard();
});
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
test('a replacement lookup or retained watch checks the preceding accepted-credit baseline first', () => {
  const [ride] = baseline.rides, [member] = baseline.members;
  for (const replace of ['lookup', 'retain'] as const) {
    const rows = { rides: [ride], members: [member] }, observer = createAlbumExportLocalContent(rows);
    const facts = observer.capture(ride.id);
    facts.watchCredits([member.id]);
    observer.publish({ ...rows, members: [{ ...member, roadName: 'Changed approved name' }] });
    observer.publish(rows);
    assert.throws(() => replace === 'lookup' ? facts.watchCredits([]) : facts.retainCredits([]), AlbumContentChanged);
    assert.throws(facts.guard, AlbumContentChanged);
  }
});
async function inBatch(actions: () => Promise<void>) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  try { await React.act(actions); } finally { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false }); }
}
async function issueAndSweep(source: AlbumExportSource, ref: BookmarkMediaRef, author: string) {
  await source.readContext([author], signal);
  const item = (await source.readExact(ref, signal))!;
  assert.equal(item.authorId, author);
  const original = await source.inspectOriginal(item, signal);
  await source.acquireOriginal(item, original, signal);
  const final = await source.readContext([author], signal);
  assert.ok(final.credits.get(author));
  const again = (await source.readExact(ref, signal))!;
  assert.ok(sameAlbumOriginal(original, await source.inspectOriginal(again, signal)));
  source.guard();
}

for (const change of ['title', 'start', 'credit', 'approval'] as const) {
  test('demo accepted ' + change + ' and restoration retire an issued capture before React commits', async () => {
    const h = fixture(false), club = h.club();
    const isRide = change === 'title' || change === 'start';
    const input: RideInput = { title: 'Club ride', startsAt: new Date(now.getTime() + 86400000).toISOString(),
      endsAt: null, allDay: false, category: 'club', location: null, notes: '', website: false };
    try {
      const selected = isRide ? await club.saveRide(input) : 'r-past-1';
      let ref: BookmarkMediaRef = { kind: 'gallery_media', targetId: 'demo-g-1' };
      const author = isRide ? 'm-rusty' : 'm-sparks';
      if (isRide) {
        await tick(); h.render();
        const file = new File(['fixture'], 'test.jpg', { type: 'image/jpeg' });
        await h.chat().addToGallery({ rideId: selected, caption: 'Proof', websiteOk: false, consent: false, files: [
          { kind: 'photo', uri: 'blob:https://demo.invalid/pick', file, width: 1, height: 1, durationMs: null, mimeType: file.type, fileSize: file.size }] });
        await tick(); h.render();
        const page = await h.chat().beginAlbumExport(selected, () => {}).readPage(null, signal);
        ref = page.candidates.find(item => item.caption === 'Proof')!.ref;
      }
      const capture = () => h.chat().beginAlbumExport(selected, () => {});
      const first = capture(), second = capture();
      await issueAndSweep(first, ref, author); await issueAndSweep(second, ref, author);
      const begin = h.commits(), edited = { ...input, ...(change === 'title' ? { title: 'Changed ride' } :
        { startsAt: new Date(now.getTime() + 2 * 86400000).toISOString() }) };
      await inBatch(async () => {
        await club.setRoadName('m-spanner', 'Unrelated'); first.guard(); second.guard();
        if (isRide) await club.saveRide(edited, selected);
        else if (change === 'credit') await club.setRoadName(author, 'Changed credit');
        else await club.suspendAccess(author);
        assert.equal(h.commits(), begin);
        assert.throws(first.guard, AlbumContentChanged);
        const fresh = await capture().readContext([author], signal);
        if (isRide) {
          assert.equal(fresh.context.rideTitle, edited.title); assert.equal(fresh.context.rideStartsAt, edited.startsAt);
          await club.saveRide(input, selected);
        } else if (change === 'credit') {
          assert.equal(fresh.credits.get(author), 'Changed credit'); await club.setRoadName(author, 'Sparks');
        } else {
          assert.equal(fresh.credits.get(author) ?? null, null); await club.restoreAccess(author);
        }
        assert.equal(h.commits(), begin); assert.throws(second.guard, AlbumContentChanged);
      });
      assert.throws(second.guard, AlbumContentChanged);
    } finally { h.end(); }
  });
}

const objectPath = 'gallery/' + peer + '/photo.jpg';
const fetchMetadata: typeof fetch = async input => {
  const url = new URL(String(input)), [member, credit] = accepted.members, selected = accepted.rides[0];
  let result: unknown;
  if (url.pathname.endsWith('/members')) result = url.searchParams.has('approval') ?
    [{ id: peer, road_name: credit.roadName, full_name: credit.fullName }] : [{ id: actor, approval: member.approval, status: member.status }];
  else if (url.pathname.endsWith('/rides')) result = [{ id: ride, title: selected.title, starts_at: selected.startsAt }];
  else if (url.pathname.endsWith('/conversations')) result = [];
  else if (url.pathname.endsWith('/rpc/bookmark_source_media')) result = { id: media, gallery: true, ride_id: ride, conversation_id: null,
    message_id: null, path: objectPath, kind: 'photo', poster_path: null, author_id: peer, caption: 'Proof', created_at: now.toISOString(), position: 0 };
  else if (url.pathname.includes('/object/info/')) result = { id: media, name: objectPath, bucket_id: 'chat-media', version: 'v1', size: 17, content_type: 'image/jpeg' };
  else if (url.pathname.includes('/object/sign/')) result = { signedURL: '/object/sign/chat-media/' + objectPath + '?token=fixture' };
  else throw new Error('Unexpected metadata route');
  return Response.json(result);
};
for (const change of ['title', 'start', 'credit', 'approval'] as const) {
  test('live accepted ' + change + ' and restoration retire an issued capture before React commits', async () => {
    accepted = baseline;
    const oldFetch = globalThis.fetch; globalThis.fetch = fetchMetadata;
    const h = fixture(true);
    try {
      await tick(); h.render(); assert.equal(h.club().me?.id, actor);
      const capture = () => h.chat().beginAlbumExport(ride, () => {});
      const first = capture(), second = capture(), ref = { kind: 'gallery_media' as const, targetId: media };
      await issueAndSweep(first, ref, peer); await issueAndSweep(second, ref, peer);
      const begin = h.commits(), club = h.club();
      await inBatch(async () => {
        iat++;
        for (const listener of authListeners) listener('TOKEN_REFRESHED', session());
        accepted = { ...baseline, rides: [...baseline.rides, { ...baseline.rides[0], id: randomUUID() }] };
        await club.refresh(); first.guard(); second.guard();
        accepted = { ...accepted, rides: accepted.rides.map(r => r.id !== ride ? r : { ...r,
          title: change === 'title' ? 'Changed' : r.title, startsAt: change === 'start' ? new Date(now.getTime() + 123456).toISOString() : r.startsAt }),
          members: accepted.members.map(m => m.id !== peer ? m : { ...m, roadName: change === 'credit' ? 'Changed' : m.roadName,
            approval: change === 'approval' ? 'suspended' : m.approval }) };
        await club.refresh();
        assert.equal(h.commits(), begin); assert.throws(first.guard, AlbumContentChanged);
        accepted = baseline; await club.refresh();
        assert.equal(h.commits(), begin); assert.throws(second.guard, AlbumContentChanged);
      });
      assert.throws(second.guard, AlbumContentChanged);
    } finally { h.end(); globalThis.fetch = oldFetch; }
  });
}

test('one mounted Archive capture can visit six pages of distinct uploaders and still retire a held original', async () => {
  accepted = baseline;
  const refs = Array.from({ length: 126 }, (_, i) => ({
    id: i === 0 ? media : randomUUID(),
    author: i === 0 ? peer : randomUUID(),
  }));
  const byId = new Map<string, (typeof refs)[number]>(refs.map((r) => [r.id, r]));
  const byAuthor = new Map(refs.map((r) => [r.author, r]));
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.includes('/object/info/')) {
      const path = url.pathname.split('/chat-media/')[1],
        photo = byAuthor.get(path.split('/')[1] as typeof peer)!;
      return Response.json({
        id: photo.id,
        name: path,
        bucket_id: 'chat-media',
        version: 'v1',
        size: 17,
        content_type: 'image/jpeg',
      });
    }
    if (!url.pathname.endsWith('/rpc/bookmark_source_media')) return fetchMetadata(input, init);
    const target = JSON.parse(String(init?.body)).p_target as string,
      photo = byId.get(target)!;
    return Response.json({
      id: photo.id,
      gallery: true,
      ride_id: null,
      conversation_id: null,
      message_id: null,
      path: 'gallery/' + photo.author + '/photo.jpg',
      kind: 'photo',
      poster_path: null,
      author_id: photo.author,
      caption: 'Page',
      created_at: now.toISOString(),
      position: 0,
    });
  };
  const h = fixture(true);
  try {
    await tick();
    h.render();
    const photos = h.chat().beginArchivePhotos(() => {}),
      sig = new AbortController().signal;
    const first = await photos.exact(media, sig);
    assert.ok(first);
    const held = await photos.inspect(first, sig);
    assert.equal(held.bytes, 17);
    const historyId = randomUUID(),
      ownerVersion = randomUUID(),
      placementVersion = randomUUID();
    const ordered = refs.map((r) => r.id).sort();
    const key = (id: string) => ['2021-03-17', historyId, id];
    const session = beginArchiveSession({
      owner: actor,
      mode: 'live',
      today: '2026-12-04',
      guard: () => {},
      changed: () => {},
      photos,
      open: async () => {
        throw Error('Page browsing must not open any bytes');
      },
      backend: {
        async call(name, args) {
          if (name === 'archive_page') {
            const after = args.p_after as ArchiveCursor | null,
              start = after ? ordered.indexOf(after.key.at(-1) as typeof media) + 1 : 0;
            const ids = ordered.slice(start, start + 25);
            return {
              rows: ids.map((galleryId) => ({
                ref: { scope: 'entry', galleryId, historyId, ownerVersion, placementVersion },
                key: key(galleryId),
              })),
              next:
                start + ids.length < ordered.length
                  ? { scope: 'yearbook', target: null, query: null, year: 2021, key: key(ids.at(-1)!) }
                  : null,
            };
          }
          assert.equal(name, 'archive_detail');
          const ref = args.p_ref as ArchiveSelectionRef;
          return {
            ...ref,
            caption: 'Page',
            objectKey: JSON.stringify(['live', ref.galleryId, 17, 'image/jpeg', 'version', 'v1', null]),
            date: null,
            time: null,
            photoCredit: null,
            source: null,
            accountKind: null,
            account: null,
            narrator: null,
          };
        },
      },
    });
    let after: ArchiveCursor | null = null;
    const pages: number[] = [];
    do {
      const page = await session.page({ scope: 'yearbook', target: null, year: 2021 }, after, sig);
      pages.push(page.rows.length);
      after = page.next;
    } while (after);
    assert.deepEqual(pages, [25, 25, 25, 25, 25, 1]);
    photos.guard();
    accepted = {
      ...baseline,
      members: baseline.members.map((m) => (m.id === peer ? { ...m, roadName: 'Published credit' } : m)),
    };
    await h.club().refresh();
    assert.throws(photos.guard);
    await assert.rejects(photos.acquire(first, held, sig));
    assert.ok(
      await h
        .chat()
        .beginArchivePhotos(() => {})
        .exact(media, sig),
    );
    const zip = createAlbumExportLocalContent(baseline).capture(ride);
    for (const f of refs.slice(0, 120)) zip.watchOriginal(f.author);
    assert.throws(() => zip.watchOriginal(refs[120].author), AlbumContentChanged);
  } finally {
    h.end();
    globalThis.fetch = previousFetch;
    accepted = baseline;
  }
});
