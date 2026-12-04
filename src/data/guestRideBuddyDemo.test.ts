import assert from 'node:assert/strict';
import { test } from 'node:test';
import { club, member, ride } from '../domain/stage4.testkit';
import { bookGuestPlace } from './charityActions';
import { createDemoGuestPass } from './guestEventPassDemo';
import type { GuestPassCredential } from './guestPassCredentials';
import type { ClubData } from '../domain/types';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const publication = id(1), request = id(2), otherRequest = id(3), recognition = id(4);
const portrait = id(5), bike = id(6);
const now = '2026-11-01T00:00:00Z';
const input = { name: 'Private booking name', email: 'guest@example.test', phone: 'Private phone', riding: true,
  pillion: true, guests: 0, guestNames: '', job: null, notes: 'Private booking notes' };
const host = member('rider'), organiser = member('sec');

async function fixture(generation?: () => string) {
  let data = club({ rides: [ride('event')], charityRides: [{ rideId: 'event', cause: 'Public cause', about: '',
    closesOn: null, jobs: [], places: null, website: true }] });
  let clock = now;
  const offer = { id: 'offer', hostId: host.id, place: 'Public station', departsAt: '2026-11-07T20:00:00Z', cancelledAt: null as string | null, guests: [] };
  let pauseOffers: (() => Promise<void>) | undefined;
  const api = createDemoGuestPass({ data: () => data, now: () => clock, hash: async s => s, generation,
    offers: async () => { await pauseOffers?.(); return [offer]; },
    book: async (rideId, form) => { data = bookGuestPlace({ data, me: null, today: '2026-11-01', now: clock }, rideId, form); return data.websiteSignups!.at(-1)!.id; } });
  const credential = (n: number): GuestPassCredential => ({ version: 1, rideId: 'event', requestId: id(100 + n),
    token: String(n).repeat(64), payloadFingerprint: 'synthetic' });
  const first = credential(1), second = credential(2);
  await api.book(first, input);
  await api.book(second, { ...input, email: 'second@example.test' });
  await api.propose(host, 'event', offer, publication, 'Chosen host name', 'At the sign');
  await api.approve(organiser, 'event', publication);
  return { api, first, second, offer, get data() { return data; },
    setData(next: ClubData) { data = next; api.sourceChanged(); },
    clock(value: string) { clock = value; api.sourceChanged(); },
    pauseOffers(fn?: () => Promise<void>) { pauseOffers = fn; } };
}

async function ask(h: Awaited<ReturnType<typeof fixture>>, c = h.first, requestId = request) {
  const scope = (await h.api.state(c))!.buddy!;
  assert.ok(scope.selection);
  await h.api.buddy.request(c, { publication, selection: scope.selection, request: requestId, consent: true });
  return scope.selection;
}
async function join(h: Awaited<ReturnType<typeof fixture>>, c = h.first) {
  await h.api.join(c, publication, true, 'Chosen adult name', 2);
}

test('demo Buddy starts empty and needs guest consent, host consent and a separate organiser confirmation', async () => {
  const h = await fixture();
  assert.equal((await h.api.state(h.first))!.buddy, undefined);
  assert.deepEqual(await h.api.buddy.review(host, 'event'), []);
  await join(h);
  const scope = (await h.api.state(h.first))!.buddy!;
  assert.equal(scope.status, undefined);
  await assert.rejects(h.api.buddy.request(h.first, { publication, selection: scope.selection!, request, consent: false as true }));
  await ask(h);
  await assert.rejects(h.api.buddy.offer(host, 'event', request, null, false));
  await assert.rejects(h.api.buddy.confirm(organiser, 'event', request, null));
  await h.api.buddy.offer(host, 'event', request, null, true);
  await h.api.buddy.confirm(organiser, 'event', request, null);
  assert.deepEqual((await h.api.state(h.first))!.buddy, { publication, selection: scope.selection, request, status: 'confirmed' });
  assert.deepEqual(await h.api.buddy.review(host, 'event'),
    [{ request, publication, status: 'confirmed', displayName: 'Chosen adult name', people: 2 }]);
  assert.deepEqual(await h.api.buddy.review(host, 'other-event'), []);
  assert.equal(JSON.stringify(await h.api.state(h.first)).includes('Private'), false);
});

test('identical RSVP saves preserve an introduction, while edit and leave/rejoin end old consent permanently', async () => {
  const h = await fixture(); await join(h); const selection = await ask(h);
  await h.api.join(h.first, publication, true, ' Chosen adult name ', 2);
  assert.equal((await h.api.state(h.first))!.buddy!.status, 'requested');
  assert.equal((await h.api.state(h.first))!.buddy!.selection, selection);
  await h.api.join(h.first, publication, true, 'New adult name', 1);
  const edited = (await h.api.state(h.first))!.buddy!;
  assert.equal(edited.status, 'ended'); assert.notEqual(edited.selection, selection);
  await h.api.buddy.request(h.first, { publication, selection, request, consent: true });
  assert.equal((await h.api.state(h.first))!.buddy!.status, 'ended');
  await assert.rejects(h.api.buddy.request(h.first, { publication, selection, request: otherRequest, consent: true }));
  await h.api.join(h.first, publication, false, '', 0); await join(h);
  const rejoined = (await h.api.state(h.first))!.buddy!;
  assert.notEqual(rejoined.selection, selection); assert.notEqual(rejoined.selection, edited.selection);
  await ask(h, h.first, otherRequest);
  await h.api.buddy.cancel(h.first, request);
  assert.equal((await h.api.state(h.first))!.buddy!.request, otherRequest);
});

test('concurrent host offers allocate one slot and cancellation releases it without cancelling the other party', async () => {
  const h = await fixture(); await join(h); await join(h, h.second);
  await ask(h); await ask(h, h.second, otherRequest);
  const attempts = await Promise.allSettled([h.api.buddy.offer(host, 'event', request, null, true),
    h.api.buddy.offer(host, 'event', otherRequest, null, true)]);
  assert.deepEqual(attempts.map(a => a.status), ['fulfilled', 'rejected']);
  await assert.rejects(h.api.buddy.cancel(h.second, request));
  await h.api.buddy.cancel(h.first, request);
  await h.api.buddy.offer(host, 'event', otherRequest, null, true);
  await assert.rejects(h.api.buddy.confirm(organiser, 'event', request, null));
  assert.equal((await h.api.state(h.second))!.buddy!.status, 'offered');
});

test('source loss/restoration and confirmed account erasure terminate consent even with no intervening guest read', async () => {
  for (const loss of ['event', 'host', 'booking', 'erased-approver'] as const) {
    const h = await fixture(); await join(h); await ask(h);
    await h.api.buddy.offer(host, 'event', request, null, true);
    await h.api.buddy.confirm(organiser, 'event', request, null);
    const original = h.data;
    if (loss === 'event') h.setData({ ...original, rideCalls: [{ rideId: 'event', state: 'off', reason: '', newDay: null, calledBy: null, calledAt: now }] });
    if (loss === 'host') h.setData({ ...original, members: original.members.map(m => m.id === host.id ? { ...m, approval: 'suspended' } : m) });
    if (loss === 'booking') h.setData({ ...original, websiteSignups: [] });
    if (loss === 'erased-approver') h.api.accountErased(organiser.id);
    h.setData(original);
    const state = (await h.api.state(h.first))!;
    assert.equal(state.buddy!.status, 'ended', loss);
    await assert.rejects(h.api.buddy.confirm(organiser, 'event', request, null));
  }
});

const segment = (marker: number, body: number[]) => [255, marker, 0, body.length + 2, ...body];
const bytes = new Uint8Array([255, 216, ...segment(0xc0, [8, 0, 60, 0, 80, 1, 1, 17, 0]),
  ...segment(0xdb, [0, ...Array(64).fill(1)]), ...segment(0xc4, [0, 1, ...Array(15).fill(0), 0]),
  ...segment(0xda, [1, 1, 0, 0, 63, 0]), 1, 255, 217]);

test('exact personal photos work only while confirmed; ended Buddy leaves the ordinary group photos independent', async () => {
  const h = await fixture(); await join(h); await ask(h);
  await h.api.recognition.prepare(host, publication, portrait, 'portrait', bytes);
  await h.api.recognition.prepare(host, publication, bike, 'bike', bytes);
  await h.api.recognition.propose(host, publication, recognition, portrait, bike, 'Blue bike', true);
  await h.api.recognition.approve(organiser, publication, recognition);
  await h.api.buddy.offer(host, 'event', request, recognition, true);
  await assert.rejects(h.api.buddy.photo(h.first, request, publication, recognition, portrait));
  await h.api.buddy.confirm(organiser, 'event', request, recognition);
  assert.match((await h.api.buddy.photo(h.first, request, publication, recognition, portrait)).url, /^data:image\/jpeg;base64,/);
  await assert.rejects(h.api.buddy.photo(h.second, request, publication, recognition, portrait));
  await h.api.buddy.cancel(h.first, request);
  await assert.rejects(h.api.buddy.photo(h.first, request, publication, recognition, portrait));
  assert.match((await h.api.photo(h.first, publication, recognition, portrait)).url, /^data:image\/jpeg;base64,/);
});

test('withdrawing offered recognition requires explicit name-only confirmation and never borrows a new pair', async () => {
  const h = await fixture(); await join(h); await ask(h);
  await h.api.recognition.prepare(host, publication, portrait, 'portrait', bytes);
  await h.api.recognition.prepare(host, publication, bike, 'bike', bytes);
  await h.api.recognition.propose(host, publication, recognition, portrait, bike, 'Blue bike', true);
  await h.api.recognition.approve(organiser, publication, recognition);
  await h.api.buddy.offer(host, 'event', request, recognition, true);
  await h.api.recognition.withdraw(host, publication, recognition);
  await assert.rejects(h.api.buddy.confirm(organiser, 'event', request, recognition));
  assert.equal((await h.api.buddy.review(organiser, 'event'))[0].recognition, undefined);
  await h.api.buddy.confirm(organiser, 'event', request, null);
  assert.equal((await h.api.state(h.first))!.buddy!.status, 'confirmed');
  assert.equal((await h.api.state(h.first))!.buddy!.recognition, undefined);
});

test('invalid selection generation refuses the RSVP save without replacing the accepted party', async () => {
  const h = await fixture(() => id(400)); await join(h); await ask(h);
  await assert.rejects(h.api.join(h.first, publication, true, 'Replacement person', 1));
  const state = (await h.api.state(h.first))!;
  assert.equal(state.meetup!.displayName, 'Chosen adult name');
  assert.equal(state.buddy!.status, 'requested');
});

test('a stale actor guard after an awaited offer read cannot commit a Buddy offer', async () => {
  const h = await fixture(); await join(h); await ask(h);
  let release!: () => void, entered!: () => void, current = true;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { entered = resolve; });
  h.pauseOffers(async () => { entered(); await gate; });
  const pending = h.api.buddy.offer(host, 'event', request, null, true, () => { if (!current) throw new Error('Account changed'); });
  const rejected = assert.rejects(pending, /Account changed/);
  await started; current = false; release(); await rejected; h.pauseOffers();
  assert.equal((await h.api.state(h.first))!.buddy!.status, 'requested');
});

test('departure during an awaited offer check cannot create a late commitment', async () => {
  const h = await fixture(); await join(h); await ask(h);
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { entered = resolve; });
  h.pauseOffers(async () => { entered(); await gate; });
  const pending = h.api.buddy.offer(host, 'event', request, null, true);
  const rejected = assert.rejects(pending);
  await started; h.clock(h.offer.departsAt); release(); await rejected; h.pauseOffers();
  assert.deepEqual((await h.api.state(h.first))!.buddy, { status: 'ended' });
  assert.deepEqual(await h.api.buddy.review(host, 'event'), []);
});
