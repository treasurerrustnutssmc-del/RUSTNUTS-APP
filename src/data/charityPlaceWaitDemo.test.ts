import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { club, ride } from '../domain/stage4.testkit';
import { placesLeft } from '../domain/charity';
import { createDemoGuestPassSource } from './demoGuestPassSource';
import { createDemoGuestPass } from './guestEventPassDemo';
import { bookGuestPlace, withdrawCharity, signUpCharity } from './charityActions';

const now = '2026-11-01T00:00:00.000Z';
const party = { riding: true, guests: 0, pillion: false, guestNames: '', job: null, notes: '' };
const form = { ...party, name: 'Visitor', email: 'visitor@example.invalid', phone: '' };
const proof = { rideId: 'event', token: 'a'.repeat(64) };
function fixture(clock: () => string = () => now, beforeHash?: (text: string) => Promise<void>) {
  const source = createDemoGuestPassSource(club({
    rides: [ride('event')], charityRides: [
      { rideId: 'event', places: 1, updatedBy: 'sec', updatedAt: now, cause: 'Kids', about: '', closesOn: null, website: true, jobs: ['Marshal'] },
    ]
  }));
  const ctx = (id: string) => ({ data: source.read(), me: source.read().members.find(m => m.id === id) ?? null, now: clock(), today: clock().slice(0, 10) });
  const service = createDemoGuestPass({
    data: source.read, now: clock, hash: async text => {
      await beforeHash?.(text);
      return createHash('sha256').update(text).digest('hex');
    },
    offers: async () => [], waitPorts: { newId: randomUUID, commit: source.publish, rideChangesFor: () => true },
    book: async (r, p) => {
      const data = bookGuestPlace(ctx(''), r, p);
      source.publish(data);
      return data.websiteSignups!.at(-1)!.id;
    }
  });
  source.subscribe(service.sourceChanged);
  return { source, service, ctx };
}

test('new guest field errors precede duplicate or throttle, which precede fits for a valid party', async () => {
  for (const collision of ['duplicate', 'throttle']) {
    const { source, service } = fixture();
    const other = (i: number) => ({ ...form, rideId: collision === 'duplicate' ? proof.rideId : 'other-' + i,
      id: randomUUID(), createdAt: now, updatedAt: now, riding: false, job: 'Marshal' });
    source.publish({ ...source.read(), websiteSignups: Array.from({ length: collision === 'duplicate' ? 1 : 5 }, (_, i) => other(i)) });
    const { context } = await service.context(proof, 'new');
    assert.ok(context);
    const join = (name: string) => service.wait(proof, randomUUID(), { mode: 'new', contextToken: context.contextToken,
      occurrence: context.occurrence, party: { ...form, name }, consent: true });
    await assert.rejects(join(''), { message: 'Tell us your name.' });
    await assert.rejects(join(form.name), { message: collision === 'duplicate'
      ? 'That email is already on the list for this ride. To change it, email the club.'
      : 'Too many sign-ups just now. Try again later, or email the club.' });
    assert.equal(await service.stateV2(proof), null);
  }
});
test('ordinary reservation installs its pass before the first throwing source observer; replay returns its original receipt', async () => {
  const { source, service } = fixture();
  const c = { ...proof, version: 1 as const, requestId: randomUUID(), payloadFingerprint: 'b'.repeat(64) };
  const stop = source.subscribe(() => { throw new Error('accepted publication'); });
  await assert.rejects(service.book(c, form), /accepted publication/);
  stop();
  assert.equal(source.read().websiteSignups!.length, 1);
  assert.equal((await service.state(c))?.booking.status, 'reserved');
  const receipt = await service.book(c, form);
  assert.equal((await service.state(c))?.reference, receipt.reference);
});

test('guest promotion shares canonical member capacity and commits operation, pass and actual signup before notification', async () => {
  const { source, service, ctx } = fixture();
  source.publish(signUpCharity(ctx('rider'), 'event', party));
  const { context } = await service.context(proof, 'new');
  assert.ok(context);
  const request = randomUUID(), operation = randomUUID();
  const intent = { mode: 'new' as const, contextToken: context.contextToken, occurrence: context.occurrence, party: form, consent: true as const };
  const receipt = await service.wait(proof, request, intent);
  assert.equal((await service.stateV2(proof))?.kind, 'waitingPass');
  assert.equal(await service.state(proof), null);
  assert.equal(placesLeft('event', source.read()), 0);
  source.publish(withdrawCharity(ctx('rider'), 'event'));
  let observed!: ReturnType<typeof service.stateV2>;
  const stop = source.subscribe(() => {
    observed = service.stateV2(proof);
    throw new Error('accepted promotion');
  });
  await assert.rejects(service.memberWait.decide('sec', 'event', 'promote', request, 1, operation), /accepted promotion/);
  stop();
  assert.equal((await observed)?.kind, 'booking');
  assert.equal((await service.memberWait.decide('sec', 'event', 'promote', request, 1, operation)).outcome, 'promoted');
  assert.equal(source.read().websiteSignups!.length, 1);
  assert.deepEqual(await service.wait(proof, request, intent), receipt);
  assert.equal((await service.state(proof))?.booking.status, 'reserved');
});

test('member first delivery notices an event or eligibility reversal and an equal-field helper replacement', async () => {
  for (const changed of ['event', 'eligibility', 'helper']) {
    const { source, ctx, service } = fixture();
    source.publish(signUpCharity(ctx('tre'), 'event', party));
    const helper = changed === 'helper';
    if (helper) source.publish(signUpCharity(ctx('rider'), 'event', { ...party, riding: false, job: 'Marshal' }));
    const mode = helper ? 'helper' : 'new';
    const { context } = await service.memberWait.context('rider', 'event', mode);
    assert.ok(context);
    const before = source.read();
    if (changed === 'event') source.publish({ ...before, rides: before.rides.map(r => ({ ...r, location: 'Other' })) });
    if (changed === 'eligibility') source.publish({ ...before, members: before.members.map(m => m.id === 'rider' ? { ...m, approval: 'suspended' } : m) });
    if (helper) source.publish({ ...before, charitySignups: before.charitySignups!.map(s => s.memberId === 'rider' ? { ...s } : s) });
    source.publish(before);
    const common = { contextToken: context.contextToken, occurrence: context.occurrence, consent: true as const };
    const intent = helper ? { ...common, mode: 'helper' as const, party: { riding: true as const, pillion: false, guests: 0 } } :
      { ...common, mode: 'new' as const, party };
    await assert.rejects(service.memberWait.join('rider', 'event', randomUUID(), intent), /request has changed/);
    assert.equal((await service.memberWait.mine('rider', 'event')).wait, null);
  }
});

test('known full has an immutable outcome, fresh decision books once, and revocation defeats guest replay', async () => {
  const { source, service, ctx } = fixture();
  source.publish(signUpCharity(ctx('rider'), 'event', party));
  const { context } = await service.context(proof, 'new');
  assert.ok(context);
  const req = randomUUID(), op = randomUUID(), intent = { mode: 'new' as const, contextToken: context.contextToken, occurrence: context.occurrence, consent: true as const, party: form };
  const receipt = await service.wait(proof, req, intent);
  assert.equal((await service.memberWait.decide('sec', 'event', 'promote', req, 1, op)).outcome, 'full');
  source.publish(withdrawCharity(ctx('rider'), 'event'));
  assert.equal((await service.memberWait.decide('sec', 'event', 'promote', req, 1, op)).outcome, 'full');
  assert.equal(source.read().websiteSignups?.length ?? 0, 0);
  await assert.rejects(service.memberWait.queue('northsec', 'event'), /unavailable/);
  assert.equal((await service.memberWait.decide('sec', 'event', 'promote', req, 1, randomUUID())).outcome, 'promoted');
  source.publish({ ...source.read(), websiteSignups: [] });
  const removed = await service.stateV2(proof);
  assert.ok(removed?.kind === 'booking');
  assert.equal(removed.pass.booking.status, 'removed');
  assert.deepEqual(await service.wait(proof, req, intent), receipt);
  assert.equal((await service.memberWait.queue('sec', 'event', null, null, req)).check.state, 'absent');
  await service.revoke(ctx('sec').me, 'event', receipt.reference);
  await assert.rejects(service.wait(proof, req, intent), /This event pass is unavailable/);
  assert.equal(await service.stateV2(proof), null);
});

test('guest helper consent is tied to its exact booking even after its original values return', async () => {
  const { source, service, ctx } = fixture();
  const c = { ...proof, version: 1 as const, requestId: randomUUID(), payloadFingerprint: 'a'.repeat(64) };
  await service.book(c, { ...form, job: 'Marshal', riding: false });
  source.publish(signUpCharity(ctx('rider'), 'event', party));
  const { context } = await service.context(c, 'helper');
  assert.ok(context);
  const req = randomUUID(), intent = {
    mode: 'helper' as const, occurrence: context.occurrence, contextToken: context.contextToken,
    consent: true as const, party: { riding: true as const, pillion: false, guests: 0 }
  };
  const before = source.read(), old = before.websiteSignups![0];
  source.publish({ ...before, websiteSignups: [{ ...old, email: '  ViSiTor@EXAMPLE.INVALID ' }] });
  source.publish(before);
  await assert.rejects(service.wait(c, req, intent), /request has changed/);
  const fresh = (await service.context(c, 'helper')).context!;
  await service.wait(c, randomUUID(), { ...intent, contextToken: fresh.contextToken });
  const q = await service.memberWait.queue('sec', 'event');
  assert.equal(q.items[0].request.job, 'Marshal');
  source.publish(withdrawCharity(ctx('rider'), 'event'));
  await service.memberWait.decide('sec', 'event', 'promote', q.items[0].request.id, 1, randomUUID());
  assert.deepEqual(source.read().websiteSignups, [{ ...old, riding: true, updatedAt: now }]);
});

test('trusted erasure blocks even the stale accepted roster, and unpublished rides cannot reveal mixed intake', async () => {
  const { service, source, ctx } = fixture();
  await service.directBook('event', form);
  source.publish({ ...source.read(), charityRides: source.read().charityRides!.map(c => ({ ...c, website: false })) });
  await assert.rejects(service.directBook('event', form), /isn’t taking sign-ups/);
  service.accountErased('sec');
  assert.equal(ctx('sec').me?.approval, 'approved');
  await assert.rejects(service.memberWait.queue('sec', 'event'), /unavailable/);
  assert.equal((await service.memberWait.context('sec', 'event', 'new')).context, null);
});

test('rescheduling cannot extend the original receipt horizon or recreate the terminal request', async () => {
  let at = now;
  const { source, service, ctx } = fixture(() => at);
  source.publish(signUpCharity(ctx('rider'), 'event', party));
  const prep = (await service.context(proof, 'new')).context!;
  const req = randomUUID(), op = randomUUID(), intent = { mode: 'new' as const, party: form, consent: true as const, contextToken: prep.contextToken, occurrence: prep.occurrence };
  const receipt = await service.wait(proof, req, intent);
  await service.withdrawWait(proof, req, 1, op);
  source.publish({ ...source.read(), rides: source.read().rides.map(r => ({ ...r, startsAt: '2027-01-11T06:00:00Z' })) });
  assert.deepEqual(await service.wait(proof, req, intent), receipt);
  at = receipt.expiresAt;
  assert.equal(await service.stateV2(proof), null);
  await assert.rejects(service.wait(proof, req, intent));
  await assert.rejects(service.withdrawWait(proof, req, 1, op));
  assert.equal((await service.memberWait.queue('sec', 'event', null, null, req)).check.state, 'unavailable');
  assert.equal(source.read().websiteSignups?.length ?? 0, 0);
});
test('direct and helper-wait intake share the normalized five-per-day count; exact acknowledgments and promotions cost no extra intake', async () => {
  const { source, service, ctx } = fixture();
  const before = source.read(), example = before.charityRides![0];
  source.publish({
    ...before, rides: ['event', 'two', 'three', 'four', 'five'].map(id => ride(id)),
    charityRides: ['event', 'two', 'three', 'four', 'five'].map(rideId => ({ ...example, rideId }))
  });
  for (const id of ['two', 'three', 'four']) await service.directBook(id, form);
  const c = { ...proof, version: 1 as const, requestId: randomUUID(), payloadFingerprint: 'a'.repeat(64) };
  await service.book(c, { ...form, riding: false, job: 'Marshal' });
  const signed = source.read();
  source.publish({ ...signed, websiteSignups: signed.websiteSignups!.map(s => s.rideId === 'event' ? { ...s, email: '  Visitor@EXAMPLE.invalid  ' } : s) });
  source.publish(signUpCharity(ctx('rider'), 'event', party));
  const prep = (await service.context(proof, 'helper')).context!;
  const req = randomUUID(), intent = { mode: 'helper' as const, party: { riding: true as const, pillion: false, guests: 0 }, consent: true as const, contextToken: prep.contextToken, occurrence: prep.occurrence };
  const receipt = await service.wait(proof, req, intent);
  assert.deepEqual(await service.wait(proof, req, intent), receipt);
  await assert.rejects(service.directBook('five', form), /Too many sign-ups/);
  await assert.rejects(service.directBook('event', { ...form, riding: false, job: 'Marshal' }), /already on the list/);
  source.publish(withdrawCharity(ctx('rider'), 'event'));
  const op = randomUUID();
  await service.memberWait.decide('sec', 'event', 'promote', req, 1, op);
  assert.equal((await service.memberWait.decide('sec', 'event', 'promote', req, 1, op)).outcome, 'promoted');
  assert.equal(source.read().websiteSignups!.length, 4);
});

test('ordinary booking takes its pass expiry from the ride which actually accepts the signup', async () => {
  let release!: () => void, entered!: () => void;
  const started = new Promise<void>(r => { entered = r; }), gate = new Promise<void>(r => { release = r; });
  const { source, service } = fixture(() => now, async text => {
    if (text === form.email) {
      entered();
      await gate;
    }
  });
  const c = { ...proof, version: 1 as const, requestId: randomUUID(), payloadFingerprint: 'f'.repeat(64) };
  const response = service.book(c, form);
  await started;
  source.publish({ ...source.read(), rides: source.read().rides.map(r => ({ ...r, endsAt: '2026-11-10T05:00:00.000Z' })) });
  release();
  assert.equal((await response).expiresAt, '2026-11-17T05:00:00.000Z');
});

test('equivalent timestamp offsets preserve both pending consent and stored waiting rows', async () => {
  const { source, service, ctx } = fixture();
  source.publish(signUpCharity(ctx('tre'), 'event', party));
  const ending = '2026-11-08T03:00:00.123456Z';
  source.publish({ ...source.read(), rides: source.read().rides.map(r => ({ ...r, endsAt: ending })) });
  const prep = (await service.memberWait.context('rider', 'event', 'new')).context!;
  const asOffset = (s: string) => new Date(Date.parse(s) + 11 * 3_600_000).toISOString().replace('Z', '+11:00');
  const shown = { ...prep.occurrence, startsAt: asOffset(prep.occurrence.startsAt), endsAt: '2026-11-08T14:00:00.123456+11:00' };
  await service.memberWait.join('rider', 'event', randomUUID(), { mode: 'new', party, consent: true, contextToken: prep.contextToken, occurrence: shown });
  source.publish({ ...source.read(), rides: source.read().rides.map(r => ({ ...r, startsAt: shown.startsAt, endsAt: shown.endsAt })) });
  assert.equal((await service.memberWait.mine('rider', 'event')).wait?.state, 'waiting');
  source.publish({ ...source.read(), rides: source.read().rides.map(r => ({ ...r, endsAt: '2026-11-08T03:00:00.123457Z' })) });
  assert.equal((await service.memberWait.mine('rider', 'event')).wait?.reason, 'event_changed');
});

for (const hasEnd of [false, true]) test('changing an occurrence end from ' + (hasEnd ? 'an instant to null' : 'null to an instant') + ' retires consent', async () => {
  const { source, service, ctx } = fixture();
  source.publish(signUpCharity(ctx('tre'), 'event', party));
  const end = '2026-11-08T03:00:00.000Z';
  function setEnd(endsAt: string | null) {
    source.publish({ ...source.read(), rides: source.read().rides.map(r => ({ ...r, endsAt })) });
  }
  setEnd(hasEnd ? end : null);
  const displayed = (await service.memberWait.context('rider', 'event', 'new')).context!;
  const intent = { mode: 'new' as const, party, consent: true as const, contextToken: displayed.contextToken, occurrence: displayed.occurrence };
  await service.memberWait.join('rider', 'event', randomUUID(), intent);
  setEnd(hasEnd ? null : end);
  assert.equal((await service.memberWait.mine('rider', 'event')).wait?.reason, 'event_changed');
});
