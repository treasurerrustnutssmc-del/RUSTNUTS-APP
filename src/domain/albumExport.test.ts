import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceAlbumPage, albumDisplayCredit, captureAlbumPlan, createAlbumCapture, parseAlbumExact, parseAlbumPage,
  sameAlbumEvidence, toggleAlbumSelection, type AlbumCapture, type AlbumExportContext,
} from './albumExport';
import type { PhotoCursor } from '../data/chat/photoCursor';

const context: AlbumExportContext = { mode: 'demo', ownerId: 'm-owner', memberStatus: 'full', approval: 'approved',
  rideId: 'r-past-1', rideTitle: 'Lorne', rideStartsAt: '2026-12-03T23:00:00Z', rideChatId: 'ride-chat' };
const at = '2026-12-04T11:12:13.000250+00:00';
const credits = new Map([['m-rider', 'Roadie']]);
function gallery(n: number, postedAt = at) {
  const id = 'demo-g-' + String(99999 - n).padStart(5, '0');
  return { id, gallery: true as const, kind: 'photo', path: 'demo/coast.jpg', position: 0, message_id: null, conversation_id: null,
    author_id: 'm-rider' as string | null, created_at: postedAt, ride_id: context.rideId, caption: 'Coast',
    cursor: { created_at: postedAt, id, gallery: true } };
}
function chat(id: string, messageId: string, position: number, postedAt = at) {
  return { id, kind: 'video', path: 'demo/ride.mov', position, message_id: messageId, conversation_id: context.rideChatId,
    author_id: 'm-rider', created_at: postedAt, cursor: { created_at: postedAt, id: messageId, gallery: false } };
}
type Row = ReturnType<typeof gallery> | ReturnType<typeof chat>;
const rows = (start: number, count: number) => Array.from({ length: count }, (_, n) => gallery(start + n));
function response(items: Row[], more: boolean, total: number | null = 7000) {
  return { items, total, next_cursor: more ? items.at(-1)!.cursor : null };
}
function exact(row: Row) {
  const { cursor: _cursor, ...raw } = row;
  return raw;
}
// Exercise requests with opaque cursors, including on pages with no individually available matches.
function source(pages: Row[][], denied = new Set<string>(), total: number | null = 7000) {
  const calls: (PhotoCursor | null)[] = [];
  let index = 0;
  return { calls, older(state: AlbumCapture) {
    const current = index++;
    const before = state.nextCursor;
    const expected = pages[current - 1]?.at(-1)?.cursor;
    assert.deepEqual(before, expected ? { createdAt: expected.created_at, id: expected.id, gallery: expected.gallery } : null);
    calls.push(before);
    const raw = response(pages[current], current + 1 < pages.length, total);
    const page = parseAlbumPage(raw, context, before);
    const checked = page.candidates.map(candidate => {
      const rawItem = raw.items.find(row => row.id === candidate.ref.targetId && row.cursor.gallery === candidate.group.gallery)!;
      return parseAlbumExact(denied.has(rawItem.id) ? null : exact(rawItem), context, candidate.ref);
    });
    return advanceAlbumPage(state, { page, exact: checked, credits });
  } };
}
const ids = (items: readonly { evidence: { ref: { targetId: string } } }[]) => items.map(i => i.evidence.ref.targetId);

test('Full requires terminal positive evidence for a one-page or 95-file capture; selection can start earlier', () => {
  const first = source([rows(0, 1)]).older(createAlbumCapture(context));
  assert.equal(captureAlbumPlan(first, 'full-captured').items.length, 1);
  const api = source([rows(0, 60), rows(60, 35)], new Set(), 1);
  let state = api.older(createAlbumCapture(context));
  assert.throws(() => captureAlbumPlan(state, 'full-captured'));
  assert.throws(() => captureAlbumPlan(state, 'selected'));
  state = toggleAlbumSelection(state, state.page[5]);
  assert.deepEqual(ids(captureAlbumPlan(state, 'selected').items), ['demo-g-99994']);
  state = api.older(state);
  const plan = captureAlbumPlan(state, 'full-captured');
  assert.equal(plan.scope, 'full-captured');
  assert.equal(plan.context.rideTitle, 'Lorne');
  assert.deepEqual(ids(plan.items), rows(0, 95).map(i => i.id));
  assert.equal(state.page.length, 35);
  assert.equal(state.selected.length, 1);
  const late = parseAlbumPage(response([], false), context, null);
  assert.throws(() => advanceAlbumPage(state, { page: late, exact: [], credits }));
});

test('a 60-target page keeps its last ten attachments intact and orders choices independently of taps', () => {
  const group = Array.from({ length: 10 }, (_, i) => chat('clip-' + i, 'demo-a', i));
  const api = source([[...rows(0, 59), ...group], [gallery(70, '2026-12-04T11:12:13.000249+00:00')]]);
  let state = api.older(createAlbumCapture(context));
  assert.equal(state.page.length, 69);
  state = toggleAlbumSelection(state, state.page[68]);
  state = toggleAlbumSelection(state, state.page[59]);
  state = api.older(state);
  state = toggleAlbumSelection(state, state.page[0]);
  assert.deepEqual(api.calls[1], { id: 'demo-a', createdAt: at, gallery: false });
  assert.deepEqual(ids(captureAlbumPlan(state, 'selected').items), ['clip-0', 'clip-9', 'demo-g-99929']);
});

test('equal IDs in different tables survive and identical repeated evidence deduplicates', () => {
  const g = gallery(0);
  const c = chat(g.id, g.id, 0);
  const api = source([[g, g, c, c]]);
  const state = api.older(createAlbumCapture(context));
  assert.deepEqual(state.page.map(i => i.presentation.source), ['album-upload', 'ride-chat']);
  assert.deepEqual(state.page.map(i => i.presentation.caption), ['Coast', null]);
  assert.equal(captureAlbumPlan(state, 'full-captured').items.length, 2);
  assert.throws(() => parseAlbumPage(response([g, { ...g, caption: 'changed' }], false), context, null));
  assert.throws(() => parseAlbumPage(response([c, { ...c, position: 1 }], false), context, null));
});

test('exact nulls contribute no visible entries; only a terminal chain determines the empty state', () => {
  const [a, b, c, d] = rows(0, 4);
  const api = source([[a], [b], [c], [d]], new Set([a.id, b.id, d.id]), null);
  let state = api.older(createAlbumCapture(context));
  assert.deepEqual(state.page, []);
  assert.equal(state.terminal, false);
  assert.throws(() => captureAlbumPlan(state, 'full-captured'));
  state = api.older(state);
  assert.deepEqual(state.page, []);
  state = api.older(state);
  assert.deepEqual(ids(state.page), [c.id]);
  state = api.older(state);
  assert.deepEqual(state.page, []);
  assert.equal(state.terminal, true);
  assert.deepEqual(ids(captureAlbumPlan(state, 'full-captured').items), [c.id]);
  const empty = source([[a]], new Set([a.id])).older(createAlbumCapture(context));
  assert.deepEqual(empty.full, []);
  assert.equal(empty.terminal, true);
  assert.throws(() => captureAlbumPlan(empty, 'full-captured'));
});

test('120 eligible at the terminal boundary permit Full, the 121st releases the accumulator', () => {
  for (const lastCount of [0, 1]) {
    const api = source([rows(0, 60), rows(60, 60), rows(120, lastCount)]);
    let state = api.older(createAlbumCapture(context));
    state = api.older(state);
    assert.equal(state.full?.length, 120);
    assert.throws(() => captureAlbumPlan(state, 'full-captured'));
    state = api.older(state);
    if (!lastCount) assert.equal(captureAlbumPlan(state, 'full-captured').items.length, 120);
    else {
      assert.equal(state.full, null);
      assert.throws(() => captureAlbumPlan(state, 'full-captured'));
      assert.throws(() => captureAlbumPlan(state, 'selected'));
    }
  }
});

test('page eight remains reachable after overflow and an older choice stays removable', () => {
  const parts = Array.from({ length: 9 }, (_, page) => rows(page * 60, 60));
  const api = source(parts);
  let state = createAlbumCapture(context);
  for (let n = 0; n < 8; n++) state = api.older(state);
  state = toggleAlbumSelection(state, state.page[55]);
  const prior = state.selected[0];
  state = api.older(state);
  assert.equal(state.full, null);
  assert.deepEqual(ids(captureAlbumPlan(state, 'selected').items), ['demo-g-99524']);
  assert.equal(state.page.length, 60);
  assert.deepEqual(toggleAlbumSelection(state, prior).selected, []);
  assert.deepEqual(createAlbumCapture(context).selected, []);
  const restored = createAlbumCapture(context, [prior]);
  assert.deepEqual(ids(restored.selected), ['demo-g-99524']);
  assert.deepEqual(toggleAlbumSelection(restored, prior).selected, []);
  assert.throws(() => toggleAlbumSelection(createAlbumCapture(context), prior));
});

test('manual selection never exceeds 120 and the 121st may be chosen after a removal', () => {
  const api = source([rows(0, 60), rows(60, 60), rows(120, 1)]);
  let state = createAlbumCapture(context);
  for (let n = 0; n < 2; n++) {
    state = api.older(state);
    for (const item of state.page) state = toggleAlbumSelection(state, item);
  }
  state = api.older(state);
  assert.throws(() => toggleAlbumSelection(state, state.page[0]));
  state = toggleAlbumSelection(state, state.selected[4]);
  assert.equal(toggleAlbumSelection(state, state.page[0]).selected.length, 120);
});

test('rejects falsey non-null cursors, oversized responses, malformed groups and any non-older boundary', () => {
  const g = gallery(0);
  const prev = { createdAt: at, id: g.id, gallery: true };
  const read = (value: unknown, before: PhotoCursor | null = null) => parseAlbumPage(value, context, before);
  for (const next_cursor of [false, 0, '', undefined, {}, { ...g.cursor, gallery: 'true' }, { ...g.cursor, id: 'wrong' }]) {
    assert.throws(() => read({ ...response([g], false), next_cursor }));
  }
  assert.throws(() => read({ items: [], total: 0, next_cursor: g.cursor }));
  assert.throws(() => read(response(rows(0, 70), false)));
  assert.throws(() => read(response(rows(0, 61), false)));
  for (const before of [{ ...prev, createdAt: '' }, { ...prev, gallery: null }, { ...prev, id: '' }]) {
    assert.throws(() => read(response([], false), before as PhotoCursor));
  }
  assert.throws(() => read(response([g], true), prev));
  assert.throws(() => read(response([g], false), { ...prev, createdAt: '2026-12-04T11:12:13.000249Z' }));
  assert.throws(() => read(response([gallery(1), g], false)));
  assert.throws(() => read(response([chat('b', 'm', 2), chat('a', 'm', 1)], false)));
  assert.throws(() => read(response([chat('b', 'm', 1), chat('a', 'm', 1)], false)));
  assert.throws(() => read(response(Array.from({ length: 11 }, (_, n) => chat('c' + n, 'm', n)), false)));
  for (const cursor of [{ ...g.cursor, id: 'x' }, { ...g.cursor, gallery: false }, { ...g.cursor, created_at: '2026-12-04T11:12:13.000251+00:00' }]) {
    assert.throws(() => read(response([{ ...g, cursor }], false)));
  }
  const micro = gallery(1, '2026-12-04T11:12:13.000249+00:00');
  assert.equal(read(response([micro], true), prev).nextCursor?.createdAt, micro.created_at);
});

test('a chat message cannot start a second raw group one microsecond older', () => {
  const group = Array.from({ length: 10 }, (_, i) => chat('clip-' + i, 'message-1', i));
  const older = chat('extra-clip', 'message-1', 0, '2026-12-04T11:12:13.000249+00:00');
  assert.throws(() => parseAlbumPage(response([...group, older], false), context, null));
});

test('exact evidence preserves raw timestamps and anonymous gallery authors; drift or malformed rows interrupt capture', () => {
  const g = { ...gallery(9), author_id: null };
  const raw = exact(g);
  const page = parseAlbumPage(response([g], false), context, null);
  const ref = page.candidates[0].ref;
  const check = (v: unknown) => parseAlbumExact(v, context, ref);
  const item = check(raw)!;
  assert.equal(item.authorId, null);
  const state = advanceAlbumPage(createAlbumCapture(context), { page, exact: [item], credits });
  assert.deepEqual(state.page[0].presentation, { source: 'album-upload', postedAt: at, kind: 'photo', caption: 'Coast', credit: null });
  assert.equal(check(null), null);
  for (const bad of [false, '', 0, undefined, { ...raw, author_id: undefined }, { ...raw, author_id: '' },
    { ...raw, ride_id: 'another-ride' }, { ...raw, gallery: 'true' }, { ...raw, caption: undefined }, { ...raw, message_id: 'x' },
    { ...raw, position: 2 }, { ...raw, kind: 'voice' }, { ...raw, created_at: '2026-02-30T10:00:00Z' }]) assert.throws(() => check(bad));
  for (const change of [{ path: 'demo/new.jpg' }, { author_id: 'm-other' }, { caption: null }, { kind: 'video' },
    { created_at: '2026-12-04T11:12:13.000251+00:00' }]) {
    const changed = check({ ...raw, ...change })!;
    assert.equal(sameAlbumEvidence(item, changed), false);
    assert.throws(() => advanceAlbumPage(createAlbumCapture(context), { page, exact: [changed], credits }));
  }
  assert.throws(() => advanceAlbumPage(createAlbumCapture(context), { page, exact: [], credits }));
  const restored = createAlbumCapture(context, [state.page[0]]);
  assert.throws(() => advanceAlbumPage(restored, { page, exact: [null], credits }));
  const changed = check({ ...raw, caption: 'changed' })!;
  assert.throws(() => advanceAlbumPage(restored, { page: { ...page, candidates: [changed] }, exact: [changed], credits }));
});

test('only the captured ride chat can supply attachments, including when no ride chat exists', () => {
  const raw = chat('c', 'm', 1);
  const ref = { kind: 'chat_media' as const, targetId: 'c' };
  assert.equal(parseAlbumExact({ ...raw, body: 'private text', poster_path: 'poster' }, context, ref)?.caption, null);
  for (const bad of [{ ...raw, conversation_id: 'other' }, { ...raw, message_id: null }, { ...raw, id: 'wrong' }, { ...raw, position: -1 }]) {
    assert.throws(() => parseAlbumExact(bad, context, ref));
  }
  assert.throws(() => parseAlbumExact(raw, { ...context, rideChatId: null }, ref));
  const page = parseAlbumPage(response([raw], false), context, null);
  const moved = parseAlbumExact(exact({ ...raw, message_id: 'other-message' }), context, ref)!;
  assert.throws(() => advanceAlbumPage(createAlbumCapture(context), { page, exact: [moved], credits }));
});

test('live evidence requires UUID identities while authoritative demo keys remain opaque', () => {
  const raw = gallery(11);
  assert.equal(parseAlbumPage(response([raw], false), context, null).candidates[0].ref.targetId, raw.id);
  assert.throws(() => parseAlbumPage(response([raw], false), { ...context, mode: 'live' }, null));
  const id = 'ad291ecf-8000-48d7-ac02-000000000001';
  const ride = 'ad291ecf-8000-48d7-ac02-000000000002';
  const live = { ...context, mode: 'live' as const, rideId: ride };
  const g = { ...raw, id, ride_id: ride, author_id: null, cursor: { ...raw.cursor, id } };
  assert.equal(parseAlbumPage(response([g], false), live, null).candidates[0].ref.targetId, id);
});

test('display credits use the member directory name, keeping an eligible unnamed photo', () => {
  assert.equal(albumDisplayCredit({ roadName: null, fullName: 'Jo Smith' }), 'Jo');
  assert.equal(albumDisplayCredit({ roadName: 'Crash', fullName: 'Jo Smith' }), 'Crash');
  assert.equal(albumDisplayCredit(null), null);
  const row = gallery(3);
  const page = parseAlbumPage(response([row], false), context, null);
  const checked = parseAlbumExact(exact(row), context, page.candidates[0].ref);
  const state = advanceAlbumPage(createAlbumCapture(context), { page, exact: [checked], credits: new Map() });
  assert.equal(state.page[0].presentation.credit, null);
  assert.equal(state.full?.length, 1);
});

test('final current-object comparisons match identity, revision, size and MIME across independent reads', async () => {
  const { sameAlbumOriginal } = await import('../data/albumExportPorts');
  const original = { kind: 'live' as const, bucket: 'chat-media' as const, path: 'ride/a.jpg', objectId: 'row-1',
    bytes: 20, contentType: 'image/jpeg', version: { kind: 'version' as const, versionId: 'v1', strongETag: '"e1"' } };
  assert.equal(sameAlbumOriginal(original, { ...original, version: { ...original.version } }), true);
  for (const changed of [{ ...original, path: 'ride/b.jpg' }, { ...original, bytes: 21 }, { ...original, objectId: 'row-2' },
    { ...original, contentType: 'image/png' }, { ...original, version: { ...original.version, versionId: 'v2' } },
    { ...original, version: { kind: 'strong-etag' as const, strongETag: '"e1"' } }]) {
    assert.equal(sameAlbumOriginal(original, changed), false);
  }
  const demo = { kind: 'demo-file' as const, objectId: 'local-1', revision: 'digest1', bytes: 20, contentType: null };
  assert.equal(sameAlbumOriginal(demo, { ...demo }), true);
  assert.equal(sameAlbumOriginal(demo, { ...demo, revision: 'digest2' }), false);
  assert.equal(sameAlbumOriginal(demo, { ...demo, kind: 'demo-bundled' }), false);
});
