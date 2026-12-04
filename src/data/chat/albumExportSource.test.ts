import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { queryObjects } from 'node:v8';
import test from 'node:test';
import { createLiveSessionIdentity } from '../liveSessionIdentity';
import { buildDemoData } from '../demoData';
import { AlbumExportLocalContent, createAlbumExportLocalContent } from '../albumExportLocalContent';
import { createDemoGuestPassSource, DemoGuestPassSource } from '../demoGuestPassSource';
import { demoChatData, demoPastRides } from './demoChatData';
import { ALBUM_EXPORT_LIMITS, AlbumSizeLimit, sameAlbumOriginal } from '../albumExportPorts';
import { advanceAlbumPage, AlbumContentChanged, createAlbumCapture, type AlbumMediaEvidence } from '../../domain/albumExport';
import { createAlbumExportController } from '../albumExportController';
import { captureAlbumSource } from './albumExportSource';
import type { PickedMedia } from '../../domain/chat';
import { beginDemoAlbumExport, beginDemoArchivePhotos, bundledAlbumPhotos } from './albumExportDemo';
import { beginLiveArchivePhotos, beginLiveAlbumExport } from './albumExportLive';

const req = createRequire(import.meta.url);
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const token = (s: string, seq = 1) => [JSON.stringify({ alg: 'RS256' }), JSON.stringify({ session_id: s, seq }), 'sig']
  .map(value => Buffer.from(value).toString('base64url')).join('.');
const actor = id(1), ride = id(2), chat = id(3), at = '2026-11-01T00:00:00.000124Z';
const row = { gallery: true, id: id(4), conversation_id: null, message_id: null, ride_id: ride, position: 0,
  path: 'gallery/' + actor + '/one.jpg', kind: 'photo', poster_path: 'poster.jpg', author_id: null, caption: 'Club',
  created_at: at };
const edge = { id: row.id, created_at: at, gallery: true };
const ref = { kind: 'gallery_media', targetId: row.id } as const;
const signal = new AbortController().signal;

for (const phase of ['initial discovery', 'final sweep'] as const) {
  test('late cancelled production context read permits an explicit same-owner retry during ' + phase, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const f = liveFixture();
    let captures = 0, now = 0, transfers = 0, disposals = 0;
    let release!: () => void, started!: () => void;
    let armed = phase === 'initial discovery';
    const held = new Promise<void>(resolve => { release = resolve; });
    const hit = new Promise<void>(resolve => { started = resolve; });
    const controller = createAlbumExportController({
      current: () => true,
      source: () => {
        captures++; const live = f.begin();
        const original = { kind: 'live', objectId: id(6), bytes: 17, contentType: 'image/jpeg', bucket: 'chat-media',
          path: row.path, version: { kind: 'strong-etag', strongETag: '"exact"' } } as const;
        return captureAlbumSource({ mode: 'live', ownerId: actor, rideId: ride, guard: live.guard,
          async context(ids, op) {
            const result = await live.readContext(ids, op.signal);
            if (armed && (phase === 'initial discovery' || controller.snapshot().phase === 'checking-access')) {
              armed = false; started(); await held;
            }
            return result;
          },
          page: async () => f.state.page, exact: async () => f.state.exact, inspect: async () => original,
          acquire: async () => ({ kind: 'live', original, storageBaseUrl: 'https://fixture.invalid', signedUrl: 'synthetic' }),
        });
      },
      clock: { now: () => now, isoNow: () => at, schedule(delay, fn) {
        const timer = setTimeout(fn, delay); return () => clearTimeout(timer);
      } },
      files: { platform: 'web', canHandoff: async () => true,
        async openBytes(ticket) {
          transfers++; const bytes = new Uint8Array(ticket.original.bytes); bytes.set([255,216,255]);
          let read = false;
          return { original: ticket.original, expectedBytes: bytes.length, contentType: 'image/jpeg',
            read: async () => { if (read) return null; read = true; return bytes; }, abort() {}, async close() {} };
        },
        async newSink() { return { async write() {}, async dispose() {}, async finish(bytes) {
          return { bytes, async handoff() { return 'download-requested'; }, async dispose() { disposals++; } };
        } }; },
      },
    });
    if (phase === 'final sweep') { await controller.discover(controller.snapshot()); armed = true; }
    const first = phase === 'initial discovery' ? controller.discover(controller.snapshot()) :
      controller.prepare(controller.snapshot(), 'full-captured');
    await hit;
    now = phase === 'initial discovery' ? ALBUM_EXPORT_LIMITS.pageMs : ALBUM_EXPORT_LIMITS.sweepMs;
    t.mock.timers.tick(now); await first;
    const failed = controller.snapshot(); assert.equal(failed.phase, 'retryable');
    assert.equal(disposals, phase === 'final sweep' ? 1 : 0);
    release(); await new Promise(resolve => setImmediate(resolve));
    await controller.retry(failed); const result = controller.snapshot();
    assert.equal(captures, 2);
    if (phase === 'initial discovery') assert.equal(result.phase, 'preview');
    else { assert.equal(result.phase, 'ready'); assert.equal(result.scope, 'full-captured'); assert.equal(transfers, 2); }
    controller.retire();
  });
}

test('an already aborted context still latches a genuine observed context change', async () => {
  const f = liveFixture(), first = await f.begin().readContext([], signal);
  let deliver = async () => first;
  const src = captureAlbumSource({ mode: 'live', ownerId: actor, rideId: ride, guard() {}, context: () => deliver(),
    page: async () => null, exact: async () => null, inspect: async () => { throw Error(); }, acquire: async () => { throw Error(); } });
  await src.readContext([], signal);
  const ac = new AbortController();
  deliver = async () => {
    ac.abort();
    return { ...first, context: { ...first.context, memberStatus: 'nomad' } };
  };
  await assert.rejects(src.readContext([], ac.signal), AlbumContentChanged);
  assert.throws(src.guard, AlbumContentChanged);
});

test('a private HTTP denial delivered with operation abort still retires the live capture', async () => {
  const f = liveFixture(), src = f.begin(), ac = new AbortController();
  await src.readContext([], signal);
  const media = (await src.readExact(ref, signal))!;
  const ticket = await src.acquireOriginal(media, await src.inspectOriginal(media, signal), signal);
  assert.equal(ticket.kind, 'live'); const issuedGuard = src.guard;
  f.state.statusCode = 403;
  f.state.afterFetch = () => { ac.abort(); };
  await assert.rejects(src.readExact(ref, ac.signal));
  f.state.afterFetch = () => {}; f.state.statusCode = 200;
  assert.throws(issuedGuard, AlbumContentChanged);
});

for (const change of ['missing', 'replaced', 'refused'] as const) {
  test('returned ' + change + ' session with operation abort retires a previously issued guard', async () => {
    const f = liveFixture(), src = f.begin(), ac = new AbortController();
    const row = (await src.readExact(ref, signal))!;
    await src.acquireOriginal(row, await src.inspectOriginal(row, signal), signal);
    const issuedGuard = src.guard, dispatched = f.calls.length;
    f.state.afterToken = () => ac.abort();
    if (change === 'missing') f.state.noSession = true;
    if (change === 'replaced') f.state.bearer = token(id(99));
    if (change === 'refused') f.state.authError = Object.assign(new Error('auth denied'), { status: 401 });
    await assert.rejects(src.readContext([], ac.signal));
    f.state.bearer = token(id(8)); f.state.noSession = false; f.state.authError = null;
    assert.equal(f.calls.length, dispatched); assert.throws(issuedGuard, AlbumContentChanged);
  });
}

function liveFixture() {
  const identity = createLiveSessionIdentity();
  identity.observe(actor, id(8));
  const state = { owner: actor, bearer: token(id(8)), noSession: false, authError: null as Error | null,
    status: 'full', version: 'version-1', signedPath: row.path, signedSuffix: '', infoName: row.path,
    exact: row as unknown, page: { items: [{ ...row, cursor: edge }], next_cursor: null, total: 1 } as unknown,
    credits: [] as unknown[], conversations: [{ id: chat, kind: 'ride', ride_id: ride }] as unknown[],
    statusCode: 200, holdFetch: async () => {}, beforeFetch: () => {}, afterFetch: () => {}, afterToken: () => {} };
  const calls: { url: URL; method: string; body: Record<string, unknown> | null; auth: string | null; signal?: AbortSignal | null }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    state.beforeFetch();
    const url = new URL(String(input)), body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, method: init?.method ?? 'GET', body, auth: new Headers(init?.headers).get('authorization'), signal: init?.signal });
    let result: unknown;
    if (url.pathname.endsWith('/members')) result = url.searchParams.has('approval') ? state.credits : [{ id: actor, approval: 'approved', status: state.status }];
    else if (url.pathname.endsWith('/rides')) result = [{ id: ride, title: 'Club outing', starts_at: at }];
    else if (url.pathname.endsWith('/conversations')) result = state.conversations;
    else if (url.pathname.endsWith('club_photos_search')) result = state.page;
    else if (url.pathname.endsWith('bookmark_source_media')) result = state.exact;
    else if (url.pathname.includes('/object/info/')) result = { id: id(6), name: state.infoName, bucket_id: 'chat-media', version: state.version, size: 17, content_type: 'image/jpeg' };
    else if (url.pathname.includes('/object/sign/')) result = { signedURL: state.signedSuffix || '/object/sign/chat-media/' + state.signedPath + '?token=fixture' };
    else throw new Error('Unexpected dispatch');
    await state.holdFetch(); state.afterFetch();
    return new Response(JSON.stringify(result), { status: state.statusCode, headers: { 'Content-Type': 'application/json' } });
  };
  const begin = (guard = () => {}, url = 'https://fixture.invalid') => beginLiveAlbumExport({
    ownerId: actor, url, key: 'fixture-key', identity, guard, fetcher,
    getSession: async () => { state.afterToken(); return { data: { session: state.noSession ? null : { access_token: state.bearer, user: { id: state.owner } } }, error: state.authError }; },
  }, ride, () => {});
  return { begin, identity, state, calls, fetcher };
}

test('retaining observed author IDs is local and allows two disjoint 120-file sets without widening directory reads', async () => {
  const f = liveFixture(), source = f.begin();
  assert.ok(source.retainCredits);
  const ids = Array.from({ length: 240 }, (_, i) => id(i + 20));
  source.retainCredits(ids);
  assert.equal(f.calls.length, 0);
  await source.readContext([actor], signal);
  const directory = f.calls.find(call => call.url.searchParams.has('approval'));
  assert.equal(directory?.url.searchParams.get('id'), 'in.(' + actor + ')');
  assert.throws(() => source.retainCredits!([...ids, id(300)]), AlbumContentChanged);
  assert.throws(() => source.retainCredits!(['invalid-live-id']), AlbumContentChanged);
});

test('live metadata uses the initiating token, bounded ordinary directory and verbatim raw ride evidence', async () => {
  const f = liveFixture(), source = f.begin();
  const context = await source.readContext([id(10)], signal);
  assert.equal(context.context.rideChatId, chat);
  assert.equal(context.credits.get(id(10)) ?? null, null);
  const credit = f.calls.find(c => c.url.searchParams.has('approval'))!;
  assert.equal(credit.url.searchParams.get('approval'), 'eq.approved');
  assert.equal(credit.url.searchParams.get('id'), 'in.(' + id(10) + ')');
  assert.equal(credit.url.searchParams.get('select'), 'id,road_name,full_name');
  const page = await source.readPage(null, signal);
  assert.deepEqual(f.calls.at(-1)?.body, { p_query: '', p_year: null, p_ride: ride, p_author: null, p_before: null, p_before_id: null, p_before_gallery: null, p_limit: 60 });
  const item = await source.readExact(ref, signal);
  assert.deepEqual(item, page.candidates[0]); assert.equal(item?.authorId, null); assert.equal(item?.group.createdAt, at);
  assert.deepEqual(f.calls.at(-1)?.body, { p_kind: 'gallery_media', p_target: row.id });
  assert.ok(f.calls.every(c => c.auth === 'Bearer ' + token(id(8)) && c.signal === signal));
  f.state.exact = null;
  assert.equal(await source.readExact(ref, signal), null);
  f.state.page = { items: [], total: 0, next_cursor: false };
  await assert.rejects(source.readPage(null, signal));
});

test('current info and version-specific private signing bind a captured exact object and never dispatch its bytes', async () => {
  const f = liveFixture(), source = f.begin();
  await source.readContext([], signal);
  const item = (await source.readExact(ref, signal))!;
  const original = await source.inspectOriginal(item, signal);
  const ticket = await source.acquireOriginal(item, original, signal);
  assert.equal(ticket.kind, 'live'); assert.equal(f.calls.at(-1)?.body?.versionId, 'version-1');
  assert.equal(f.calls.at(-1)?.auth, 'Bearer ' + token(id(8)));
  f.state.version = 'version-2';
  assert.equal(sameAlbumOriginal(original, await source.inspectOriginal(item, signal)), false);
  assert.ok(f.calls.filter(c => c.url.pathname.includes('/object/info/')).every(c => !c.url.search));
  for (const path of [row.path + '/other', 'gallery/' + actor + '/sibling/../one.jpg', row.path + '%2f']) {
    f.state.signedPath = path;
    await assert.rejects(source.acquireOriginal(item, original, signal));
  }
  await assert.rejects(source.inspectOriginal({ ...item, path: row.poster_path }, signal));
  assert.ok(f.calls.filter(c => c.url.pathname.includes('/storage/')).every(c =>
    (c.method === 'GET' && c.url.pathname.includes('/object/info/')) || (c.method === 'POST' && c.url.pathname.includes('/object/sign/'))));
});

test('a same-account replacement rejects the old durable token even on a fresh capture, while refresh continues', async () => {
  const f = liveFixture(), first = f.begin();
  f.state.bearer = token(id(8), 2);
  await first.readContext([], signal);
  assert.ok(f.calls.every(c => c.auth === 'Bearer ' + f.state.bearer));
  f.identity.observe(actor, id(9));
  assert.throws(first.guard);
  const second = f.begin(), before = f.calls.length;
  await assert.rejects(second.readContext([], signal));
  assert.equal(f.calls.length, before);
  f.state.bearer = token(id(9));
  const third = f.begin(); await third.readContext([], signal);
  const dispatched = f.calls.length;
  f.state.afterToken = () => { f.identity.observe(id(12), id(11)); f.identity.observe(actor, id(9)); };
  await assert.rejects(third.readExact(ref, signal)); assert.equal(f.calls.length, dispatched); assert.throws(third.guard);
});

for (const phase of ['exact', 'info', 'sign']) {
  for (const mismatch of ['owner', 'session', 'absent']) {
    test('later ' + phase + ' seeing ' + mismatch + ' mismatch retires an issued ticket before dispatch', async () => {
      const f = liveFixture(), src = f.begin();
      await src.readContext([], signal);
      const item = (await src.readExact(ref, signal))!, original = await src.inspectOriginal(item, signal);
      const issued = await src.acquireOriginal(item, original, signal); assert.equal(issued.kind, 'live'); src.guard();
      const count = f.calls.length;
      f.state.owner = mismatch === 'owner' ? id(55) : actor;
      f.state.bearer = mismatch === 'session' ? token(id(99)) : token(id(8)); f.state.noSession = mismatch === 'absent';
      await assert.rejects(phase === 'exact' ? src.readExact(ref, signal) :
        phase === 'info' ? src.inspectOriginal(item, signal) : src.acquireOriginal(item, original, signal));
      assert.equal(f.calls.length, count);
      f.state.owner = actor; f.state.bearer = token(id(8), 2); f.state.noSession = false;
      assert.throws(src.guard);
      await assert.rejects(src.acquireOriginal(item, original, signal)); assert.equal(f.calls.length, count);
    });
  }
}

test('a retryable session lookup failure permits same-session rotation and metadata retry', async () => {
  const f = liveFixture(), src = f.begin(); await src.readContext([], signal);
  f.state.authError = new Error('Temporary lookup failure'); f.state.noSession = true;
  await assert.rejects(src.readExact(ref, signal)); src.guard();
  f.state.bearer = token(id(8), 2); f.state.authError = null; f.state.noSession = false;
  assert.ok(await src.readExact(ref, signal)); assert.equal(f.calls.at(-1)?.auth, 'Bearer ' + f.state.bearer);
});

test('real SDK signing preserves an independently configured base and rejects a same-origin route outside its prefix', async () => {
  for (const base of ['https://fixture.invalid', 'https://fixture.invalid/club']) {
    const f = liveFixture(), src = f.begin(() => {}, base + '/');
    const item = (await src.readExact(ref, signal))!, original = await src.inspectOriginal(item, signal);
    const ticket = await src.acquireOriginal(item, original, signal);
    assert.ok(ticket.kind === 'live'); assert.equal(ticket.storageBaseUrl, base);
    assert.equal(ticket.signedUrl, base + '/storage/v1/object/sign/chat-media/' + row.path + '?token=fixture');
    assert.equal(f.calls.at(-1)?.url.href, base + '/storage/v1/object/sign/chat-media/' + row.path);
    f.state.signedSuffix = '/../../../other/storage/v1/object/sign/chat-media/' + row.path + '?token=fixture';
    await assert.rejects(src.acquireOriginal(item, original, signal));
  }
});

test('raw wrong-ride, other-conversation, alias path and denied membership fail closed', async () => {
  const f = liveFixture(), source = f.begin(); await source.readContext([], signal);
  for (const change of [{ ride_id: id(99) }, { path: '../one.jpg' }, { path: 'gallery/' + actor + '/a%2fj.jpg' }]) {
    f.state.exact = { ...row, ...change }; await assert.rejects(source.readExact(ref, signal));
  }
  f.state.exact = { ...row, gallery: false, message_id: id(14), conversation_id: id(15), path: chat + '/photo.jpg', author_id: actor };
  await assert.rejects(source.readExact({ kind: 'chat_media', targetId: row.id }, signal));
  f.state.status = 'family'; await assert.rejects(source.readContext([], signal));
});

test('demo uses current ordinary search and exact source, restoring a null author and rejecting a hidden or unrelated item', async () => {
  const now = new Date('2026-12-03T12:00:00Z'), club = buildDemoData(now);
  const data = demoChatData(now, club.rides); club.rides = [...demoPastRides(now), ...club.rides];
  const member = club.members.find(m => m.id === 'm-spanner')!;
  data.gallery![0].uploadedBy = null;
  const handle = beginDemoAlbumExport({ ownerId: member.id, guard() {},
    read: () => [data, club, member], bundled: { 'demo/twisties.jpg': 7 }, picked: () => null,
  }, 'r-past-1', () => {});
  await handle.readContext([], signal);
  const page = await handle.readPage(null, signal), gallery = page.candidates.find(item => item.ref.kind === 'gallery_media')!;
  assert.equal(gallery.authorId, null);
  const item = (await handle.readExact(gallery.ref, signal))!;
  const original = await handle.inspectOriginal(item, signal), ticket = await handle.acquireOriginal(item, original, signal);
  assert.equal(ticket.kind, 'demo-bundled'); assert.equal(original.bytes, 24716);
  const bytes = readFileSync(req.resolve('../../../assets/demo/twisties.jpg'));
  assert.equal(original.bytes, bytes.length); assert.ok(original.kind !== 'live' && original.revision.includes(createHash('sha256').update(bytes).digest('hex')));
  data.reportedGalleryIds = [gallery.ref.targetId]; assert.equal(await handle.readExact(gallery.ref, signal), null);
  await assert.rejects(handle.inspectOriginal(item, signal));
  const unrelated = data.messages.find(m => m.media.some(a => a.path === 'demo/dusk-run.jpg'))!;
  await assert.rejects(handle.readExact({ kind: 'chat_media', targetId: unrelated.media[0].id }, signal));
});


test('mounted providers bind their own lifetime, exact web picker File and live session observer', async t => {
  const React = req('react') as typeof import('react');
  const { createRoot } = req('react-dom/client'), { flushSync } = req('react-dom');
  const win = { HTMLIFrameElement: class {} };
  const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
  const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
  Object.assign(doc, { documentElement: container() }); Object.assign(globalThis, { window: win, location: new URL('https://demo.invalid/') });
  function substitute(name: string, exports: unknown) {
    const key = req.resolve(name); req.cache[key] = { id: key, filename: key, loaded: true, exports } as NodeJS.Module;
  }
  const identity = createLiveSessionIdentity(), now = new Date('2026-12-03T12:00:00Z'), f = liveFixture();
  const cachedAttachment = { id: row.id, message_id: id(21), kind: 'photo', path: chat + '/included.jpg',
    poster_path: null, width: 32, height: 32, duration_ms: null, position: 0 };
  const message = { id: id(21), conversation_id: chat, author_id: actor, created_at: at, removed_at: null as string | null,
    body: null, reply_to_id: null, message_media: [cachedAttachment], message_reactions: [], message_polls: [] };
  let remoteBlocks: { blocker_id: string; blocked_id: string }[] = [], remoteReports: { kind: string; target_id: string }[] = [];
  let listRemoval = false;
  const client = { auth: { getSession: async () => ({ data: { session: { user: { id: actor }, access_token: f.state.bearer } }, error: null }) },
    rpc: async (name: string) => ({ data: name === 'my_open_reports' ? remoteReports : name === 'bookmark_source_media' ? null :
      name === 'chat_list' && listRemoval ? [{ id: chat, kind: 'ride', ride_id: ride, unread: 0,
        last: { ...message, removed: true, media_count: 0 }, ride: null }] : [], error: null }), from: (table: string) => table === 'messages'
      ? { select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: [{ ...message }], error: null }) }),
        maybeSingle: async () => ({ data: { ...message }, error: null }) }) }) }
      : table === 'conversations' ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({
        data: { id: chat, kind: 'ride', ride_id: ride, conversation_members: [] }, error: null }) }) }) }
      : { select: async () => ({ data: table === 'member_blocks' ? remoteBlocks : [], error: null }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {} };
  substitute('react-native', { Platform: { OS: 'web', select: (v: { web?: unknown }) => v.web }, AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } });
  substitute('expo-crypto', { randomUUID: () => crypto.randomUUID() });
  substitute('../config', { SUPABASE_URL: 'https://fixture.invalid', SUPABASE_PUBLISHABLE_KEY: 'test-key' });
  substitute('../supabase', { supabase: () => client, accountAuthStorage: () => ({ capture: () => () => {}, sessionIdentity: identity, assertBearer() {} }) });
  substitute('../reviewMode', { liveDataOn: () => true, demoSession: { now: () => now }, appMode: { onSwitch: () => () => {} } });
  substitute('./demoMedia', { DEMO_MEDIA: { 'demo/twisties.jpg': { uri: '/assets/test-twisties.jpg' } } });
  for (const path of ['./media', 'expo-file-system', '@react-native-async-storage/async-storage']) substitute(path, {});
  substitute('../clearChatNotifications', { clearChatNotifications() {} });
  const { ClubContext, useClub } = req('../clubContext'), { useChat } = req('./chatContext');
  const { DemoHomeSafeLifetime, LiveHomeSafeLifetime, createDemoHomeSafeLifetime, createLiveHomeSafeLifetime } = req('../homeSafeLifetime');
  const { GalleryRegistryContext } = req('./useGallerySessions'), { createGalleryRegistryHub } = req('../../domain/gallerySubmission');
  const { GalleryRemovalHubContext, createGalleryRemovalHub } = req('../galleryRemovalContext');
  const { LendingHubProvider } = req('../lending/LendingHub');
  const receipts = req('./homeSafeDemo') as typeof import('./homeSafeDemo');
  let demoStore!: ReturnType<typeof receipts.createHomeSafeDemoReceipts>;
  substitute('./homeSafeDemo', { ...receipts, createHomeSafeDemoReceipts: (...args: Parameters<typeof receipts.createHomeSafeDemoReceipts>) =>
    (demoStore = receipts.createHomeSafeDemoReceipts(...args)) });
  const { DemoChatProvider } = req('./DemoChatProvider'), { LiveChatProvider } = req('./LiveChatProvider'), { ChatProvider } = req('./ChatProvider');
  let club = buildDemoData(now);
  const me = { ...club.members.find(m => m.id === 'm-spanner')!, id: actor, postingRulesAcceptedOn: '2026-12-03' };
  const credited = { ...club.members.find(m => m.id === 'm-sparks')!, id: id(10) };
  club.members.push(me, credited);
  club.rides.push({ ...club.rides[0], id: ride, startsAt: at, title: 'Club outing' });
  const demo = createDemoHomeSafeLifetime(me, club.members), live = createLiveHomeSafeLifetime(identity);
  const disconnect = live.connectSessionIdentity(); identity.observe(actor, id(8)); live.publishDirectory([me], actor); live.session(actor);
  let api!: import('./chatContext').ChatContextValue;
  function Probe() { const chat = useChat(); React.useLayoutEffect(() => { api = chat; }); return null; }
  const el = React.createElement;
  function mount(demoMode: boolean, child?: React.ComponentType, shared = false, demoLifetime = demo, persona: () => typeof club.members[number] = () => me) {
    const root = createRoot(container());
    const registries = createGalleryRegistryHub(), removal = createGalleryRemovalHub();
    const accepted = createDemoGuestPassSource(club), album = createAlbumExportLocalContent(club);
    const render = () => {
      album.publish(club); accepted.publish(club);
      const children = el(ClubContext.Provider, { value: { data: club, me: persona(), today: '2026-12-03' } },
      el(demoMode ? DemoHomeSafeLifetime.Provider : LiveHomeSafeLifetime.Provider, { value: demoMode ? demoLifetime : live },
        el(GalleryRegistryContext.Provider, { value: registries }, el(GalleryRemovalHubContext.Provider,
          { value: removal }, el(LendingHubProvider, null, el(shared ? ChatProvider : demoMode ? DemoChatProvider : LiveChatProvider, null, el(Probe), child && el(child)))))));
      flushSync(() => root.render(el(AlbumExportLocalContent.Provider, { value: album.capture },
        el(DemoGuestPassSource.Provider, { value: accepted }, children))));
    };
    render();
    return { render, end: () => flushSync(() => root.unmount()) };
  }
  const h = mount(true);
  try {
    assert.equal(typeof api.beginAlbumExport, 'function');
    const src = api.beginAlbumExport('r-past-1', () => {});
    await src.readContext([], signal);
    const seeded = (await src.readExact({ kind: 'gallery_media', targetId: 'demo-g-1' }, signal))!;
    const seedTicket = await src.acquireOriginal(seeded, await src.inspectOriginal(seeded, signal), signal);
    assert.ok(seedTicket.kind === 'demo-bundled' && typeof seedTicket.asset === 'object' && seedTicket.asset.uri === 'https://demo.invalid/assets/test-twisties.jpg');
    const file = new File(['picked'], 'photo.jpg', { type: 'image/jpeg' });
    await api.addToGallery({ rideId: 'r-past-1', caption: 'Picked', websiteOk: false, consent: false,
      files: [{ kind: 'photo', uri: 'blob:https://demo.invalid/first', file, width: 2, height: 2, durationMs: null, mimeType: file.type, fileSize: file.size }] });
    await new Promise(resolve => setImmediate(resolve)); flushSync(() => {});
    const active = api.beginAlbumExport('r-past-1', () => {});
    const page = await active.readPage(null, signal);
    const item = (await active.readExact(page.candidates.find(i => i.caption === 'Picked')!.ref, signal))!;
    const acquired = await active.acquireOriginal(item, await active.inspectOriginal(item, signal), signal);
    assert.ok(acquired.kind === 'demo-web-file' && acquired.file === file);
    demo.select('other'); demo.select(actor); assert.throws(active.guard);
  } finally { h.end(); }
  for (const kind of ['direct', 'club-chat', 'club-life', 'club-life-direct', 'ride-remove', 'ride-erase', 'gallery-remove', 'gallery-erase'] as const) {
    await t.test('mounted demo retains only ordinary original Files through ' + kind + ' and preserves eligible survivors', async () => {
      class PrivateFile extends File {}
      let member: typeof club.members[number] = me;
      const lifetime = createDemoHomeSafeLifetime(me, club.members), mounted = mount(true, undefined, false, lifetime, () => member);
      const tick = async () => { await new Promise(resolve => setImmediate(resolve)); flushSync(() => {}); };
      const makePick = (Ctor: typeof File, label: string): PickedMedia => {
        const file = new Ctor(['abc'], label + '.jpg', { type: 'image/jpeg' });
        return { kind: 'photo', uri: 'blob:https://demo.invalid/' + label, file, fileSize: 3, width: 1, height: 2, mimeType: file.type, durationMs: null };
      };
      const pickedGallery = async (album: string | null, label: string, Ctor: typeof File) => {
        const session = api.gallerySession(label, { rideId: album, albumChosen: true, requireRecentAlbum: false, caption: label, websiteOk: false,
          consent: false, files: [{ id: label, label, media: makePick(Ctor, label) }] });
        assert.equal((await session.submit())?.count, 1, session.snapshot().error ?? '');
        await tick();
        return demoStore.getChat().gallery!.find(row => row.caption === label)!;
      };
      async function checkChatOriginal(id: string) {
        const src = api.beginAlbumExport(ride, () => {});
        const exact = (await src.readExact({ kind: 'chat_media', targetId: id }, signal))!;
        const ticket = await src.acquireOriginal(exact, await src.inspectOriginal(exact, signal), signal);
        assert.ok(ticket.kind === 'demo-web-file' && ticket.file instanceof PrivateFile);
      }
      try {
        const survivor = await pickedGallery(ride, 'surviving', File);
        // The shared gallery contract also permits an accepted standalone row with no uploader.
        demoStore.setChat(chat => ({ ...chat, gallery: chat.gallery!.map(row => row.id === survivor.id ? { ...row, uploadedBy: null } : row) }));
        await tick();
        if (kind === 'club-life-direct') {
          await api.addToGallery({ rideId: null, caption: 'private', websiteOk: false, consent: false, files: [makePick(PrivateFile, 'private')] });
        } else if (kind === 'club-life' || kind.startsWith('gallery-')) {
          const item = await pickedGallery(kind === 'club-life' ? null : ride, 'private', PrivateFile);
          assert.equal(await api.mediaUrl(item.path), 'blob:https://demo.invalid/private');
          if (kind === 'gallery-remove') await api.removeGalleryItem(item.id);
        } else {
          const cid = kind === 'direct' ? await api.openDirect('m-sparks') : kind === 'club-chat' ? 'club' : await api.rideChat(ride);
          await api.send(cid, '', [makePick(PrivateFile, 'private')], null);
          const msg = api.messages(cid).find(m => m.media.some(item => item.path === 'blob:https://demo.invalid/private'))!;
          assert.ok(msg);
          if (kind.startsWith('ride-')) await checkChatOriginal(msg.media[0].id);
          if (kind === 'ride-remove') await api.remove(msg.id);
        }
        if (kind.endsWith('-erase')) {
          lifetime.erase(actor);
          member = club.members.find(m => m.id === 'm-sparks')!; lifetime.select(member.id); mounted.render();
        }
        await tick();
        if (kind === 'club-life' || kind === 'club-life-direct') {
          const photo = demoStore.getChat().gallery!.find(r => r.caption === 'private')!;
          await pickedGallery(ride, 'unrelated', File);
          const inspect = async () => {
            const source = api.beginArchivePhotos(() => {});
            const exact = (await source.exact(photo.id, signal))!;
            assert.equal(exact.rideId, null);
            const ticket = await source.acquire(exact, await source.inspect(exact, signal), signal);
            assert.ok(ticket.kind === 'demo-web-file' && ticket.file instanceof PrivateFile);
          };
          await inspect();
          member = club.members.find(m => m.id === 'm-sparks')!; lifetime.select(member.id); mounted.render();
          await inspect();
          member = me; lifetime.select(member.id); mounted.render();
          await api.removeGalleryItem(photo.id); await tick();
          assert.equal(await api.beginArchivePhotos(() => {}).exact(photo.id, signal), null);
        }
        // Counts all strong references in this mounted process, including otherwise inaccessible viewer and export maps.
        assert.equal(queryObjects(PrivateFile, { format: 'count' }), 0);
        const src = api.beginAlbumExport(ride, () => {});
        const item = (await src.readExact({ kind: 'gallery_media', targetId: survivor.id }, signal))!;
        assert.equal(item.authorId, null);
        const ticket = await src.acquireOriginal(item, await src.inspectOriginal(item, signal), signal);
        assert.ok(ticket.kind === 'demo-web-file' && ticket.file.name === 'surviving.jpg');
      } finally { mounted.end(); }
    });
  }
  const l = mount(false);
  try {
    assert.equal(typeof api.beginAlbumExport, 'function');
    const first = api.beginAlbumExport(ride, () => {}); identity.observe(actor, id(9)); assert.throws(first.guard);
    await new Promise(resolve => setImmediate(resolve)); flushSync(() => {});
    const second = api.beginAlbumExport(ride, () => {});
    await assert.rejects(second.readContext([], signal));
    live.publishDirectory([{ ...me, status: 'family' }], actor); assert.throws(second.guard);
  } finally { l.end(); disconnect(); }

  const originalFetch = globalThis.fetch; globalThis.fetch = f.fetcher;
  const reconnect = live.connectSessionIdentity(); live.publishDirectory(club.members, actor); live.session(actor); f.state.bearer = token(id(9));
  f.state.infoName = f.state.signedPath = 'gallery/' + credited.id + '/included.jpg';
  f.state.exact = { ...row, path: f.state.infoName, author_id: credited.id };
  f.state.credits = [{ id: credited.id, road_name: credited.roadName, full_name: credited.fullName }];
  try {
    for (const changed of ['page', 'single', 'lookup', 'exact', 'list', 'blocks', 'reports'] as const) await t.test('accepted ' + changed + ' visibility retires the rendered Download before the next commit', async () => {
      const { fixture } = req('../../screens/albumExportScreen.testkit.cjs');
      const screen = fixture({ liveProvider: { useClub, useChat }, rideId: ride });
      const originalPage = f.state.page, originalExact = f.state.exact;
      const attachment = { ...cachedAttachment, conversation_id: chat, author_id: actor, created_at: at };
      const originalCredits = f.state.credits;
      f.state.credits = [{ id: actor, road_name: me.roadName, full_name: me.fullName }];
      f.state.infoName = f.state.signedPath = attachment.path;
      f.state.page = { items: [{ ...attachment, cursor: { id: message.id, created_at: at, gallery: false } }], total: 1, next_cursor: null };
      f.state.exact = attachment;
      let issued: (() => void) | undefined;
      const observations: { revision: string; oldGuardPassed: boolean; fromHostRender: number }[] = [];
      function WithLiveChat() {
        const current: typeof api = useChat();
        if (issued && current.messages(chat).some(m => m.id === message.id && m.removedAt)) {
          let oldGuardPassed = true;
          try { issued(); } catch { oldGuardPassed = false; }
          observations.push({ revision: current.galleryRevision, oldGuardPassed, fromHostRender: screen.rendered.length });
        }
        return el(screen.Screen);
      }
      const mounted = mount(false, WithLiveChat);
      try {
        await screen.tick(); const close = api.open(chat); await screen.tick(); close();
        assert.equal(api.messages(chat)[0]?.id, message.id);
        assert.equal(api.messages(chat)[0]?.media[0]?.id, attachment.id);
        if (screen.button('Refresh album')) await screen.tap('Refresh album');
        assert.match(screen.text(), /Club outing/); assert.match(screen.text(), /Ride chat/);
        await screen.tap('Prepare full album');
        const handoff = screen.button('Download ZIP');
        assert.ok(handoff, screen.text());
        issued = api.beginAlbumExport(ride, () => {}).guard; issued();
        const revision = api.galleryRevision;
        if (changed === 'blocks') remoteBlocks = [{ blocker_id: actor, blocked_id: credited.id }];
        else if (changed === 'reports') remoteReports = [{ kind: 'message', target_id: message.id }];
        else if (changed === 'list') listRemoval = true;
        else message.removed_at = at;
        if (changed === 'page') {
          const closeAgain = api.open(chat);
          for (let i = 0; i < 6; i++) await Promise.resolve();
          closeAgain();
        } else if (changed === 'single') await api.edit(message.id, 'Changed');
        else if (changed === 'lookup') assert.equal(await api.lookupMessage(message.id), null);
        else if (changed === 'exact') assert.equal(await api.lookupMedia({ kind: 'chat_media', targetId: attachment.id }), null);
        else await api.refresh();
        assert.equal(api.galleryRevision, revision, 'the previous React commit still supplies the button');
        handoff.onPress();
        assert.equal(screen.state.handoffs, 0, 'accepted visibility must reach the actual handoff synchronously');
        assert.throws(issued);
        await screen.tick();
        if (changed === 'single' || changed === 'page') {
          assert.equal(observations[0]?.oldGuardPassed, false);
          assert(!screen.rendered.slice(observations[0].fromHostRender).includes('Club outing'), 'first host render exposed the retired ride title');
          assert.notEqual(observations[0].revision, revision);
        }
        assert.doesNotMatch(screen.text(), /Club outing|Ride chat/);
      } finally {
        mounted.end(); screen.dispose(); remoteBlocks = []; remoteReports = []; listRemoval = false; message.removed_at = null;
        f.state.page = originalPage; f.state.exact = originalExact; f.state.credits = originalCredits;
        f.state.infoName = f.state.signedPath = 'gallery/' + credited.id + '/included.jpg';
      }
    });
    for (const changed of [false, true]) await t.test('shared foreground refresh while native sheet is open, changed blocks = ' + changed, async () => {
      const { fixture } = req('../../screens/albumExportScreen.testkit.cjs');
      const screen = fixture({ os: 'ios', liveProvider: { useClub, useChat }, rideId: ride });
      const native = req('react-native'), old = native.AppState;
      native.AppState = screen.appState;
      const originalPage = f.state.page;
      f.state.page = { items: [{ ...(f.state.exact as object), cursor: edge }], next_cursor: null, total: 1 };
      const mounted = mount(false, screen.Screen, true), release = screen.hold('sheet');
      try {
        await screen.tick();
        if (screen.button('Refresh album')) await screen.tap('Refresh album');
        assert.ok(screen.button('Prepare full album'), screen.text());
        await screen.tap('Prepare full album'); await screen.tap('Share ZIP');
        assert.equal(screen.state.handoffs, 1);
        const revision = api.galleryRevision;
        screen.event('change', 'background');
        if (changed) remoteBlocks = [{ blocker_id: actor, blocked_id: credited.id }];
        screen.event('change', 'active'); await screen.tick();
        assert.notEqual(api.galleryRevision, revision, 'the shared ancestor refreshed the viewer cache');
        release(); await screen.tick();
        assert.match(screen.text(), changed ? /Album or access changed/ : /Share sheet closed/);
        assert.equal(screen.state.handoffs, 1); assert.equal(screen.state.disposed, 1);
      } finally { release(); mounted.end(); screen.dispose(); native.AppState = old; remoteBlocks = []; f.state.page = originalPage; }
    });
    for (const mode of ['demo', 'live']) {
      for (const change of ['title', 'start', 'credit', 'approval']) {
        await t.test(mode + ' final guard detects local ' + change + ' and ABA restoration', async () => {
          const originalClub = club, mounted = mount(mode === 'demo');
          const rideEdit = change === 'title' || change === 'start';
          const targetRide = mode === 'demo' && !rideEdit ? 'r-past-1' : ride;
          const author = mode === 'demo' ? (rideEdit ? actor : 'm-sparks') : credited.id;
          let mediaRef: typeof demoRef | typeof ref = mode === 'demo' ? demoRef : ref;
          try {
            if (mode === 'demo' && rideEdit) {
              const file = new File(['picked'], 'pick.jpg', { type: 'image/jpeg' });
              await api.addToGallery({ rideId: ride, caption: 'Probe', websiteOk: false, consent: false,
                files: [{ kind: 'photo', uri: 'blob:https://demo.invalid/guard', file, width: 2, height: 2, durationMs: null, mimeType: file.type, fileSize: file.size }] });
              await new Promise(resolve => setImmediate(resolve)); flushSync(() => {});
              const page = await api.beginAlbumExport(ride, () => {}).readPage(null, signal);
              mediaRef = { kind: 'gallery_media', targetId: page.candidates.find(i => i.caption === 'Probe')!.ref.targetId };
            }
            const src = api.beginAlbumExport(targetRide, () => {}); await src.readContext([author], signal);
            const first = (await src.readExact(mediaRef, signal))!, inspection = await src.inspectOriginal(first, signal);
            await src.acquireOriginal(first, inspection, signal);
            const final = await src.readContext([author], signal), exact = (await src.readExact(mediaRef, signal))!;
            assert.ok(final.credits.get(author)); assert.ok(sameAlbumOriginal(inspection, await src.inspectOriginal(exact, signal))); src.guard();
            const immediate = api.beginAlbumExport(targetRide, () => {}); await immediate.readContext([author], signal);
            // A following bounded lookup must keep observing authors whose originals this source already admitted.
            const previousCredits = f.state.credits; f.state.credits = [];
            try { await src.readContext([id(31)], signal); } finally { f.state.credits = previousCredits; }

            // An unrelated visible ride and member may both change during a valid admission.
            club = { ...club, rides: club.rides.map(r => r.id === targetRide ? r : { ...r, title: r.title + ' unrelated' }),
              members: club.members.map(m => m.id === 'm-rusty' ? { ...m, roadName: 'Different unrelated name' } : m) };
            mounted.render(); src.guard();
            club = { ...club, rides: club.rides.map(r => r.id !== targetRide || !rideEdit ? r :
              { ...r, ...(change === 'title' ? { title: 'Revised' } : { startsAt: '2026-12-01T13:20:00Z' }) }),
              members: club.members.map(m => m.id !== author || rideEdit ? m :
                { ...m, ...(change === 'credit' ? { roadName: 'New credit' } : { approval: 'pending' as const }) }) };
            mounted.render(); assert.throws(immediate.guard);
            // Restore without an intervening guard call, as can happen during a final browser gesture.
            club = originalClub; mounted.render(); assert.throws(src.guard);
          } finally { club = originalClub; mounted.end(); }
        });
      }
    }
  } finally { globalThis.fetch = originalFetch; reconnect(); }
});

test('a denied owner stops before ride metadata or credits, and cardinality errors fail closed', async () => {
  const denied = liveFixture(); denied.state.status = 'family';
  await assert.rejects(denied.begin().readContext([id(10)], signal));
  assert.deepEqual(denied.calls.map(c => c.url.pathname), ['/rest/v1/members']);
  for (const chats of [[{ id: chat, ride_id: ride, kind: 'topic' }], [{ id: chat, ride_id: id(55), kind: 'ride' }],
    [{ id: chat, ride_id: ride, kind: 'ride' }, { id: id(7), ride_id: ride, kind: 'ride' }]]) {
    const f = liveFixture(); f.state.conversations = chats;
    await assert.rejects(f.begin().readContext([], signal));
  }
  const f = liveFixture(); f.state.conversations = [];
  assert.equal((await f.begin().readContext([], signal)).context.rideChatId, null);
  const source = f.begin();
  const counts = f.calls.length;
  await assert.rejects(source.readContext(Array.from({ length: 121 }, (_, i) => id(i)), signal));
  assert.equal(f.calls.length, counts);
  f.state.credits = [{ id: id(98), road_name: null, full_name: 'Other Member' }];
  await assert.rejects(source.readContext([id(10)], signal));
});

test('exact chat RPC preserves independent membership and precision through domain discovery', async () => {
  const f = liveFixture(), source = f.begin(), { context } = await source.readContext([], signal);
  const chatRef = { kind: 'chat_media' as const, targetId: row.id }, message = id(21);
  const exact = { id: row.id, kind: 'video', path: chat + '/film.mov', poster_path: chat + '/still.jpg',
    conversation_id: chat, message_id: message, author_id: id(10), created_at: at, position: 3 };
  f.state.page = { items: [{ ...exact, cursor: { id: message, created_at: at, gallery: false } }], total: 1, next_cursor: null };
  const page = await source.readPage(null, signal);
  f.state.exact = { ...exact, created_at: '2026-11-01T00:00:00.000123Z' };
  const changed = await source.readExact(chatRef, signal);
  assert.equal(changed?.position, 3); assert.equal(changed?.path, chat + '/film.mov');
  assert.deepEqual(f.calls.at(-1)?.body, { p_kind: 'chat_media', p_target: row.id });
  assert.throws(() => advanceAlbumPage(createAlbumCapture(context), { page, exact: [changed], credits: new Map() }));
  f.state.exact = null;
  const missing = await source.readExact(chatRef, signal);
  assert.equal(advanceAlbumPage(createAlbumCapture(context), { page, exact: [missing], credits: new Map() }).page.length, 0);
  f.state.exact = undefined;
  await assert.rejects(source.readExact(chatRef, signal));
});

test('a pending exact or signing call carries its AbortSignal and discards a late reply after cancellation or replacement', async () => {
  for (const phase of ['page', 'exact', 'info', 'sign']) {
    const f = liveFixture(), src = f.begin();
    await src.readContext([], signal);
    const item = (await src.readExact(ref, signal))!, original = await src.inspectOriginal(item, signal);
    let resume!: () => void, started!: () => void;
    const paused = new Promise<void>(resolve => { started = resolve; });
    f.state.holdFetch = () => new Promise<void>(resolve => { resume = resolve; started(); });
    const abort = new AbortController();
    const pending = phase === 'page' ? src.readPage(null, abort.signal) : phase === 'exact' ? src.readExact(ref, abort.signal) :
      phase === 'info' ? src.inspectOriginal(item, abort.signal) : src.acquireOriginal(item, original, abort.signal);
    await paused;
    assert.equal(f.calls.at(-1)?.signal, abort.signal);
    if (phase === 'exact' || phase === 'sign') f.identity.observe(actor, id(9));
    else abort.abort();
    resume(); await assert.rejects(pending);
  }
});

function demoFixture() {
  const now = new Date('2026-12-03T12:00:00Z'), club = buildDemoData(now), data = demoChatData(now, club.rides);
  club.rides = [...demoPastRides(now), ...club.rides];
  const state = { member: club.members.find(m => m.id === 'm-diesel')!, pick: null as PickedMedia | null,
    bundle: 1 as number | { uri: string }, size: 7, hash: 'a'.repeat(64), digests: 0 };
  const begin = () => beginDemoAlbumExport({ ownerId: state.member.id, guard() {}, read: () => [data, club, state.member],
    get bundled() { return { 'demo/twisties.jpg': state.bundle }; }, webOrigin: 'https://demo.invalid',
    picked: () => state.pick,
    nativeFile: async () => ({ info: () => ({ exists: true, size: state.size, creationTime: 1, modificationTime: 2 }),
      digest: async () => { state.digests++; return state.hash; } }),
  }, 'r-past-1', () => {});
  return { state, club, data, begin };
}
const demoRef = { kind: 'gallery_media' as const, targetId: 'demo-g-1' };
test('current ordinary demo visibility excludes unavailable authors for officers and blocked/reported/removed originals', async () => {
  for (const who of ['m-diesel', 'm-rusty']) {
    const f = demoFixture(); f.state.member = f.club.members.find(m => m.id === who)!;
    const author = f.club.members.find(m => m.id === 'm-sparks')!; author.approval = 'pending';
    const src = f.begin(), { credits } = await src.readContext([author.id], signal);
    const eligible = (await src.readExact(demoRef, signal))!;
    assert.ok(eligible); assert.equal(credits.get(author.id) ?? null, null);
    author.approval = 'approved';
    assert.equal((await src.readContext([author.id], signal)).credits.get(author.id), author.roadName);
    const photos = await src.readPage(null, signal);
    const chatItem = photos.candidates.find(i => i.ref.kind === 'chat_media')!;
    const msg = f.data.messages.find(m => m.id === chatItem.messageId)!;
    msg.removedAt = at; assert.equal(await src.readExact(chatItem.ref, signal), null); msg.removedAt = null;
    f.data.reports.push({ id: 'report', messageId: msg.id, reporterId: who, createdAt: at, resolvedAt: null } as typeof f.data.reports[number]);
    assert.equal(await src.readExact(chatItem.ref, signal), null); f.data.reports = [];
    f.data.blocks.push({ blockerId: who, blockedId: author.id });
    assert.equal(await src.readExact(demoRef, signal), null); assert.equal(await src.readExact(chatItem.ref, signal), null);
    f.data.blocks = []; f.data.gallery![0].removedAt = at; assert.equal(await src.readExact(demoRef, signal), null);
    const direct = f.data.conversations.find(c => c.kind === 'direct')!;
    direct.memberIds = [who, author.id]; msg.conversationId = direct.id;
    await assert.rejects(src.readExact(chatItem.ref, signal));
  }
});
test('immutable bundle digests match every shipped image and export rejects untrusted asset locations', async () => {
  for (const [path, [size, sha]] of Object.entries(bundledAlbumPhotos)) {
    const bytes = readFileSync(req.resolve('../../../assets/' + path));
    assert.equal(bytes.length, size); assert.equal(createHash('sha256').update(bytes).digest('hex'), sha);
  }
  const f = demoFixture(), src = f.begin(), item = (await src.readExact(demoRef, signal))!;
  for (const uri of ['https://other.invalid/a.jpg', 'https://name@demo.invalid/a.jpg', '/assets/../a.jpg', '/assets/x%2fa.jpg', 'data:image/jpeg,test']) {
    f.state.bundle = { uri }; await assert.rejects(src.inspectOriginal(item, signal));
  }
  f.data.gallery![0].path = 'https://untrusted.invalid/viewer.jpg';
  await assert.rejects(src.inspectOriginal((await src.readExact(demoRef, signal))!, signal));
});

test('native picks inspect current SHA-256 and take the size limit before hashing', async () => {
  const f = demoFixture(), src = f.begin();
  f.state.pick = { kind: 'photo', uri: 'file:///picker/one.jpg', fileSize: 5000, mimeType: 'image/jpeg', durationMs: null, width: 1, height: 1 };
  const item = (await src.readExact(demoRef, signal))!, original = await src.inspectOriginal(item, signal);
  assert.equal(original.bytes, 7);
  f.state.hash = 'b'.repeat(64); assert.equal(sameAlbumOriginal(original, await src.inspectOriginal(item, signal)), false);
  f.state.size = ALBUM_EXPORT_LIMITS.fileBytes + 1;
  await assert.rejects(src.inspectOriginal(item, signal), (error: unknown) => error instanceof AlbumSizeLimit &&
    error.kind === 'file' && error.observedBytes === 52428801 && error.limitBytes === 52428800);
  assert.equal(f.state.digests, 2);
});

test('the current picker mapping binds the exact immutable File and refuses replaced, URI-only or off-origin handles', async () => {
  const f = demoFixture(), src = f.begin(), file = new File(['one'], 'pick.jpg', { type: 'image/jpeg' });
  const base: PickedMedia = { uri: 'blob:https://demo.invalid/pick', file, kind: 'photo', fileSize: 3, mimeType: file.type, width: 1, height: 1, durationMs: null };
  f.state.pick = base;
  Object.defineProperty(file, 'stream', { value: () => assert.fail('preview and ticket must not open picker bytes') });
  const item: AlbumMediaEvidence = (await src.readExact(demoRef, signal))!;
  const original = await src.inspectOriginal(item, signal);
  const ticket = await src.acquireOriginal(item, original, signal); assert.ok(ticket.kind === 'demo-web-file' && ticket.file === file);
  f.state.pick = { ...base, file: new File(['two'], 'pick.jpg', { type: file.type }) };
  await assert.rejects(src.acquireOriginal(item, original, signal));
  assert.equal(sameAlbumOriginal(original, await src.inspectOriginal(item, signal)), false);
  f.state.pick = { ...base, uri: 'blob:https://other.invalid/pick' }; await assert.rejects(src.inspectOriginal(item, signal));
  f.state.pick = { ...base, file: undefined }; await assert.rejects(src.inspectOriginal(item, signal));
});

test('the guard retires a capture after observing a lost role or denied private read', async () => {
  for (const status of [200, 403]) {
    const f = liveFixture(), source = f.begin(); await source.readContext([], signal);
    if (status === 200) {
      f.state.status = 'family'; await assert.rejects(source.readContext([], signal));
    } else {
      f.state.statusCode = status; await assert.rejects(source.readExact(ref, signal));
    }
    assert.throws(source.guard);
    const before = f.calls.length;
    f.state.statusCode = 200; f.state.status = 'full';
    await assert.rejects(source.readPage(null, signal)); assert.equal(f.calls.length, before);
  }
});

test('demo exact checks the attachment against the independently resolved parent message', async () => {
  const f = demoFixture(), src = f.begin();
  const item = (await src.readPage(null, signal)).candidates.find(i => i.ref.kind === 'chat_media')!;
  const parent = f.data.messages.find(m => m.id === item.messageId)!;
  parent.media.find(m => m.id === item.ref.targetId)!.messageId = 'other-message';
  await assert.rejects(src.readExact(item.ref, signal));
});

test('the private source rejects credential-bearing, insecure or ambiguous configured URLs before looking up a token', () => {
  const f = liveFixture();
  f.state.afterToken = () => assert.fail('invalid storage configuration must be refused before auth');
  for (const url of ['https://user:pass@fixture.invalid', 'http://fixture.invalid', 'https://fixture.invalid/?token=bad', 'https://fixture.invalid/#wrong']) {
    assert.throws(() => f.begin(() => {}, url));
  }
});

test('fresh full-purpose admission runs in the installed Storage transport before it sends the sign request',async()=>{
  const f=liveFixture();f.state.exact={...row,author_id:actor};
  const a=beginLiveArchivePhotos({ownerId:actor,url:'https://fixture.invalid',key:'fixture-key',identity:f.identity,guard(){},fetcher:f.fetcher,
    getSession:async()=>({data:{session:{access_token:f.state.bearer,user:{id:actor}}},error:null})},()=>{});
  const item=(await a.exact(row.id,signal))!,original=await a.inspect(item,signal);
  let attempted=0;
  await assert.rejects(a.acquire(item,original,signal,async()=>{attempted++;throw Error('Selected purpose retired');}));
  assert.equal(attempted,1);
  assert.equal(f.calls.filter(c=>c.url.pathname.includes('/object/sign/')).length,0);
});
test('a demo Archive capture can observe more than 120 distinct uploaders and retires its held original on publication', async () => {
  const now = new Date('2026-12-03T12:00:00Z'),
    club = buildDemoData(now),
    data = demoChatData(now, club.rides);
  const member = club.members.find((m) => m.approval === 'approved' && m.status === 'full')!;
  const seed = data.gallery!.find((g) => g.kind === 'photo')!,
    path = 'demo/twisties.jpg';
  data.gallery = Array.from({ length: 126 }, (_, i) => ({
    ...seed,
    id: 'archive-' + i,
    rideId: null,
    path,
    uploadedBy: i === 0 ? member.id : 'author-' + i,
    removedAt: null,
  }));
  const facts = createAlbumExportLocalContent(club),
    local = facts.capture(null);
  const photos = beginDemoArchivePhotos(
    {
      ownerId: member.id,
      read: () => [data, club, member],
      guard: local.guard,
      localCredits: local,
      bundled: { [path]: 1 },
      picked: () => null,
    },
    () => {},
  );
  const first = await photos.exact(data.gallery[0].id, signal);
  assert.ok(first);
  const held = await photos.inspect(first, signal);
  for (const g of data.gallery) assert.ok(await photos.exact(g.id, signal));
  facts.publish({
    ...club,
    members: club.members.map((m) => (m.id === member.id ? { ...m, roadName: 'Changed' } : m)),
  });
  assert.throws(photos.guard);
  await assert.rejects(photos.acquire(first, held, signal));
});
