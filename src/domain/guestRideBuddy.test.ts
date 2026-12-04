import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteMyAccount, endTerm } from '../data/demoActions';
import { FORMER_MEMBER } from './account';
import { club, member, ride } from './stage4.testkit';
import {
  decideGuestRideBuddy, guestRideBuddySelection, projectGuestRideBuddy,
  reconcileGuestRideBuddy, reviewGuestRideBuddy,
  type GuestRideBuddyContext, type GuestRideBuddyIntent, type GuestRideBuddyRow,
} from './guestRideBuddy';
import { publicGuestEvents } from './guestCharity';
import type { GuestPassState } from './guestEventPass';
import type { Member, WebsiteSignup } from './types';
import { guestRideBuddyDetails, readGuestRideBuddy } from '../../supabase/functions/_shared/guestRideBuddy';

const id = (value: number) => '00000000-0000-4000-8000-' + String(value).padStart(12, '0');
const [publication, otherPublication, selection, nextSelection, request, otherRequest, photo, newPhoto] =
  [1, 2, 3, 4, 5, 6, 7, 8].map(id);
const now = '2026-11-01T00:00:00Z';
const departsAt = '2026-11-07T20:00:00Z';
const expiresAt = '2026-11-16T00:00:00Z';
const event = ride('event');
const host = member('host');
const organiser = member('organiser');
const board = member('board');
const family = member('family', { status: 'family' });
const suspended = member('suspended', { approval: 'suspended' });
const offer = { id: 'offer', hostId: host.id, place: 'Public station', departsAt, cancelledAt: null, guests: [] };
const booking: WebsiteSignup = { id: 'booking', rideId: event.id, name: 'Booking identity', email: 'booker@example.test',
  phone: '555 0100', riding: false, pillion: false, guests: 1, guestNames: 'Young guest', job: 'Helper',
  notes: 'Booking notes', createdAt: now, updatedAt: now };
const charity = { rideId: event.id, cause: 'Good cause', about: '', jobs: ['Helper'], places: null, closesOn: null, website: true };
const seat = { id: 'organiser-seat', memberId: organiser.id, chapterId: null, role: 'charity_committee' as const,
  startedOn: '2025-01-01', endedOn: null };
const data = club({
  rides: [event], members: [host, organiser, board, family, suspended],
  positions: [seat, { ...seat, id: 'board-seat', memberId: board.id, chapterId: 'north', role: 'secretary' },
    { ...seat, id: 'family-seat', memberId: family.id }, { ...seat, id: 'suspended-seat', memberId: suspended.id }],
  charityRides: [charity], websiteSignups: [booking],
});
const card = { id: publication, hostName: 'Chosen host name', place: offer.place, departsAt, contactText: 'At the sign' };
const joined = { publication, generation: selection, displayName: 'Chosen adult name', people: 2 };
const context: GuestRideBuddyContext = {
  data, now, offer, erasedAccountIds: new Set<string>(),
  pass: { requestId: 'pass-request', rideId: event.id, bookingId: booking.id, expiresAt, revoked: false },
  publication: { ...card, rideId: event.id, offerId: offer.id, hostId: host.id, approved: true, approvedBy: organiser.id, withdrawn: false },
  selection: joined, publishedRecognition: { publication, id: photo },
};
const ask = { kind: 'request', request, publication, selection, consent: true } as const;
const offerWelcome = { kind: 'offer', request, rideId: event.id, actorId: host.id, consent: true, recognition: photo } as const;
const confirm = { kind: 'confirm', request, rideId: event.id, actorId: organiser.id, expectedRecognition: photo } as const;
const cancel = { kind: 'cancel', request } as const;
const end = { kind: 'end', request, rideId: event.id, actorId: host.id } as const;

function apply(ctx: GuestRideBuddyContext, rows: GuestRideBuddyRow[], intent: GuestRideBuddyIntent): GuestRideBuddyRow {
  const decision = decideGuestRideBuddy(ctx, rows, intent);
  assert.equal(decision.ok, true, JSON.stringify(decision));
  if (!decision.ok) throw new Error('Expected a permitted action');
  return decision.row;
}

const requested = () => apply(context, [], ask);
const offered = () => apply(context, [requested()], offerWelcome);
const confirmed = () => apply(context, [offered()], confirm);
const publicPhoto = { id: photo, description: 'Blue bike', portrait: { id: id(9), width: 800, height: 1000 },
  bike: { id: id(10), width: 1200, height: 800 } };
const passState: GuestPassState = { reference: id(11), rideId: event.id, expiresAt,
  booking: { status: 'reserved', riding: false, pillion: false, guests: 1, partySize: 2, job: 'Helper' },
  eventStatus: 'on', event: publicGuestEvents(data, now, new Set(), event.id)[0],
  meetups: [{ ...card, id: otherPublication, hostName: 'Other host', recognition: { ...publicPhoto, id: newPhoto } },
    { ...card, recognition: publicPhoto }],
  meetup: { id: publication, status: 'joined', displayName: joined.displayName, people: joined.people } };
const wire = { selection, publication, request, status: 'confirmed', recognition: photo } as const;

test('a joined helper booking can explicitly request, then only a host offer and organiser confirmation reveal the exact welcome', () => {
  assert.deepEqual(projectGuestRideBuddy(context, []), { selection, publication });
  const waiting = requested();
  assert.deepEqual(projectGuestRideBuddy(context, [waiting]), { selection, publication, request, status: 'requested' });
  assert.equal(decideGuestRideBuddy(context, [waiting], confirm).ok, false);
  const accepted = apply(context, [waiting], offerWelcome);
  assert.deepEqual(projectGuestRideBuddy(context, [accepted]), { selection, publication, request, status: 'offered' });
  const welcome = apply(context, [accepted], confirm);
  assert.deepEqual(projectGuestRideBuddy(context, [welcome]), wire);
  const closed = apply(context, [welcome], end);
  assert.deepEqual(projectGuestRideBuddy(context, [closed]), { selection, publication, status: 'ended' });
  assert.equal(reviewGuestRideBuddy(context, closed, event.id, host.id), undefined);
});

test('guest and host must each explicitly confirm adult participation in their own action', () => {
  for (const consent of [false, undefined, null, 1, 'true']) {
    assert.equal(decideGuestRideBuddy(context, [], { ...ask, consent }).ok, false);
    assert.equal(decideGuestRideBuddy(context, [requested()], { ...offerWelcome, consent }).ok, false);
  }
});

test('an official-start-only visitor cannot request a welcome from a published but unselected card', () => {
  const noSelection = { ...context, selection: null };
  assert.equal(decideGuestRideBuddy(noSelection, [], ask).ok, false);
  assert.equal(projectGuestRideBuddy(noSelection, []), undefined);
  assert.equal(readGuestRideBuddy(wire, { ...passState, meetup: null }, Date.parse(now)), undefined);
});

test('member review and actions require the current host or charity organiser for the exact ride', () => {
  const row = requested();
  const review = { request, publication, status: 'requested', displayName: 'Chosen adult name', people: 2 };
  assert.deepEqual(reviewGuestRideBuddy(context, row, event.id, host.id), review);
  assert.deepEqual(reviewGuestRideBuddy(context, row, event.id, organiser.id), review);
  for (const actorId of [null, 'ordinary-member', board.id, family.id, suspended.id]) {
    assert.equal(reviewGuestRideBuddy(context, row, event.id, actorId), undefined);
    assert.equal(decideGuestRideBuddy(context, [row], { ...offerWelcome, actorId }).ok, false);
    assert.equal(decideGuestRideBuddy(context, [offered()], { ...confirm, actorId }).ok, false);
    assert.equal(decideGuestRideBuddy(context, [row], { ...end, actorId }).ok, false);
  }
  assert.equal(reviewGuestRideBuddy(context, row, 'another-ride', organiser.id), undefined);
  assert.equal(decideGuestRideBuddy(context, [row], { ...offerWelcome, actorId: organiser.id }).ok, false);
  assert.equal(decideGuestRideBuddy(context, [offered()], { ...confirm, actorId: host.id }).ok, false);
  assert.equal(decideGuestRideBuddy(context, [offered()], { ...confirm, rideId: 'another-ride' }).ok, false);
  assert.equal(apply(context, [row], { ...end, actorId: organiser.id }).status, 'ended');
});

test('even a host who runs charity must explicitly offer before separately confirming', () => {
  const dual = { ...context, data: { ...data, positions: [{ ...seat, memberId: host.id }] } };
  const ownConfirmation = { ...confirm, actorId: host.id };
  assert.equal(decideGuestRideBuddy(dual, [requested()], ownConfirmation).ok, false);
  assert.equal(apply(dual, [offered()], ownConfirmation).status, 'confirmed');
});

test('a host can reserve only one slot per event until the existing offer ends', () => {
  const otherBooking = { ...booking, id: 'second-booking' };
  const second = { ...context, pass: { ...context.pass, requestId: 'second-pass', bookingId: otherBooking.id },
    data: { ...data, websiteSignups: [booking, otherBooking] } };
  const firstPending = requested();
  const secondPending = apply(second, [firstPending], { ...ask, request: otherRequest });
  const secondOffer = { ...offerWelcome, request: otherRequest };
  assert.equal(apply(second, [firstPending, secondPending], secondOffer).status, 'offered');
  for (const current of [offered(), confirmed(), { ...offered(), publication: otherPublication }]) {
    assert.equal(decideGuestRideBuddy(second, [current, secondPending], secondOffer).ok, false);
  }
  assert.equal(apply(second, [{ ...offered(), rideId: 'different-event' }, secondPending], secondOffer).status, 'offered');
  assert.equal(apply(second, [apply(context, [offered()], cancel), secondPending], secondOffer).status, 'offered');
});

test('RSVP generation stays for identical save and changes when name, count, publication or existence changes', () => {
  const { generation: _generation, ...values } = joined;
  assert.deepEqual(guestRideBuddySelection(joined, { ...values, displayName: ' Chosen adult name ' }, nextSelection), joined);
  for (const changed of [{ ...values, displayName: 'Different name' }, { ...values, people: 1 }, { ...values, publication: otherPublication }]) {
    assert.deepEqual(guestRideBuddySelection(joined, changed, nextSelection), { ...changed, generation: nextSelection });
  }
  assert.equal(guestRideBuddySelection(joined, null, nextSelection), null);
  assert.deepEqual(guestRideBuddySelection(null, values, nextSelection), { ...values, generation: nextSelection });
});

test('a material RSVP change cannot reuse the generation that an existing introduction accepted', () => {
  const acceptedGeneration = id(0).slice(0, -1) + 'a';
  const previous = { ...joined, generation: acceptedGeneration };
  for (const changed of [{ ...joined, displayName: 'Different adult' }, { ...joined, people: 1 },
    { ...joined, publication: otherPublication }]) {
    for (const reused of [acceptedGeneration, acceptedGeneration.toUpperCase()]) {
      assert.equal(guestRideBuddySelection(previous, changed, reused), undefined);
    }
  }
  assert.strictEqual(guestRideBuddySelection(previous, joined, acceptedGeneration), previous);
});

test('selection creation refuses invalid publication or generation references', () => {
  for (const generation of ['', 'not-a-generation']) {
    assert.equal(guestRideBuddySelection(null, joined, generation), undefined);
    assert.equal(guestRideBuddySelection(joined, { ...joined, people: 1 }, generation), undefined);
  }
  assert.equal(guestRideBuddySelection(null, { ...joined, publication: 'not-a-publication' }, nextSelection), undefined);
  assert.equal(guestRideBuddySelection(joined, null, 'unused-for-leaving'), null);
});

test('the pass owns one active request and exact terminal retries cannot affect a replacement', () => {
  const row = requested();
  assert.strictEqual(apply(context, [row], ask), row);
  assert.equal(decideGuestRideBuddy(context, [row], { ...ask, request: otherRequest }).ok, false);
  assert.equal(decideGuestRideBuddy(context, [row], { ...ask, publication: otherPublication }).ok, false);
  const changed = { ...context, selection: { ...joined, generation: nextSelection } };
  const tombstone = reconcileGuestRideBuddy(row, changed);
  assert.equal(tombstone.status, 'ended');
  assert.strictEqual(reconcileGuestRideBuddy(tombstone, context), tombstone);
  assert.equal(decideGuestRideBuddy(changed, [], ask).ok, false);
  assert.strictEqual(apply(changed, [tombstone], ask), tombstone);
  assert.equal(decideGuestRideBuddy(changed, [tombstone], { ...ask, selection: nextSelection }).ok, false);
  const replacement = apply(changed, [tombstone], { ...ask, request: otherRequest, selection: nextSelection });
  assert.strictEqual(apply(changed, [tombstone, replacement], cancel), tombstone);
  assert.equal(decideGuestRideBuddy(changed, [tombstone, replacement], offerWelcome).ok, false);
  assert.equal(decideGuestRideBuddy(changed, [tombstone, replacement], confirm).ok, false);
  assert.deepEqual(projectGuestRideBuddy(changed, [tombstone, replacement]),
    { selection: nextSelection, publication, request: otherRequest, status: 'requested' });
});

test('another pass cannot cancel, replay, project or review through a guessed row binding', () => {
  const foreign = { ...context, pass: { ...context.pass, requestId: 'another-pass' } };
  const row = confirmed();
  assert.deepEqual(decideGuestRideBuddy(foreign, [row], cancel), decideGuestRideBuddy(foreign, [], cancel));
  assert.equal(decideGuestRideBuddy(foreign, [row], ask).ok, false);
  assert.deepEqual(projectGuestRideBuddy(foreign, [row]), { selection, publication });
  assert.equal(reviewGuestRideBuddy(foreign, row, event.id, organiser.id), undefined);
});

test('source eligibility losses permanently end an introduction and expose no past assignment details', () => {
  const row = confirmed();
  const without = (id: string) => ({ ...data, members: data.members.filter(m => m.id !== id) });
  const cases: GuestRideBuddyContext[] = [
    { ...context, pass: { ...context.pass, revoked: true } },
    { ...context, pass: { ...context.pass, expiresAt: now } },
    { ...context, pass: { ...context.pass, bookingId: null } },
    { ...context, data: { ...data, websiteSignups: [{ ...booking, rideId: 'another-ride' }] } },
    { ...context, data: { ...data, charityRides: [{ ...charity, website: false }] } },
    { ...context, data: { ...data, rides: [{ ...event, cancelledAt: now }] } },
    { ...context, data: { ...data, rideCalls: [{ rideId: event.id, state: 'postponed', reason: '', newDay: null, calledBy: organiser.id, calledAt: now }] } },
    { ...context, data: without(host.id) },
    { ...context, data: without(organiser.id) },
    { ...context, data: { ...data, members: data.members.map(m => m.id === host.id ? { ...m, approval: 'suspended' } : m) } },
    { ...context, publication: { ...context.publication!, approvedBy: null } },
    { ...context, publication: { ...context.publication!, withdrawn: true } },
    { ...context, offer: { ...offer, place: 'Changed meeting place' } },
    { ...context, now: departsAt },
    { ...context, selection: null },
  ];
  for (const invalid of cases) {
    const ended = reconcileGuestRideBuddy(row, invalid);
    assert.equal(ended.status, 'ended');
    const publicValue = projectGuestRideBuddy(invalid, [row]);
    assert.ok(publicValue === undefined || JSON.stringify(publicValue) === '{"status":"ended"}');
    assert.equal(reviewGuestRideBuddy(invalid, row, event.id, organiser.id), undefined);
    assert.deepEqual(projectGuestRideBuddy(context, [ended]), { selection, publication, status: 'ended' });
  }
});

function demoContext(ctx: GuestRideBuddyContext, me: Member) {
  return { data: ctx.data, me, today: '2026-11-01', now: ctx.now };
}

function eraseAccount(ctx: GuestRideBuddyContext, me: Member): GuestRideBuddyContext {
  const after = deleteMyAccount(demoContext(ctx, me));
  const tombstone = after.members.find(member => member.id === me.id);
  assert.equal(tombstone?.fullName, FORMER_MEMBER);
  assert.equal(tombstone?.approval, 'declined');
  return { ...ctx, data: after, erasedAccountIds: new Set([...ctx.erasedAccountIds, me.id]) };
}

const secondOrganiser = member('second-organiser');
const secondSeat = { ...seat, id: 'second-organiser-seat', memberId: secondOrganiser.id };
const separateOrganisers: GuestRideBuddyContext = {
  ...context,
  data: { ...data, members: [...data.members, secondOrganiser], positions: [...data.positions, secondSeat] },
};
const confirmBySecond = { ...confirm, actorId: secondOrganiser.id };

test('losing organiser authority revokes current management but keeps an earlier valid confirmation', () => {
  const changed = { ...context, data: endTerm(demoContext(context, organiser), seat.id) };
  const row = confirmed();
  assert.strictEqual(reconcileGuestRideBuddy(row, changed), row);
  assert.equal(reviewGuestRideBuddy(changed, row, event.id, organiser.id), undefined);
  assert.deepEqual(projectGuestRideBuddy(changed, [row]), wire);
});

test('ordinary approval loss and a matching display name preserve earlier organiser decisions', () => {
  const welcome = apply(separateOrganisers, [offered()], confirmBySecond);
  const changed: GuestRideBuddyContext = {
    ...separateOrganisers,
    data: {
      ...separateOrganisers.data,
      members: separateOrganisers.data.members.map(m => {
        if (m.id === organiser.id) return { ...m, approval: 'declined' };
        if (m.id === secondOrganiser.id) return { ...m, fullName: FORMER_MEMBER };
        return m;
      }),
    },
  };
  assert.strictEqual(reconcileGuestRideBuddy(welcome, changed), welcome);
  assert.deepEqual(projectGuestRideBuddy(changed, [welcome]), wire);
  assert.equal(reviewGuestRideBuddy(changed, welcome, event.id, organiser.id), undefined);
  assert.equal(reviewGuestRideBuddy(changed, welcome, event.id, secondOrganiser.id)?.status, 'confirmed');
});

test('the publication approver’s demo account erasure closes the introduction even after restoring the roster', () => {
  const welcome = apply(separateOrganisers, [offered()], confirmBySecond);
  const steppedDown = { ...separateOrganisers, data: endTerm(demoContext(separateOrganisers, organiser), seat.id) };
  assert.deepEqual(projectGuestRideBuddy(steppedDown, [welcome]), wire);

  const erased = eraseAccount(steppedDown, organiser);
  const restored = { ...erased, data: separateOrganisers.data };
  for (const ctx of [erased, restored]) {
    assert.deepEqual(projectGuestRideBuddy(ctx, [welcome]), { status: 'ended' });
    assert.equal(reviewGuestRideBuddy(ctx, welcome, event.id, host.id), undefined);
    assert.equal(decideGuestRideBuddy(ctx, [], ask).ok, false);
  }

  const terminal = reconcileGuestRideBuddy(welcome, erased);
  assert.equal(terminal.status, 'ended');
  assert.strictEqual(apply(restored, [terminal], ask), terminal);
  const reapproved = { ...restored, publication: { ...context.publication!, approvedBy: secondOrganiser.id } };
  assert.strictEqual(apply(reapproved, [terminal], ask), terminal);
  assert.equal(apply(reapproved, [terminal], { ...ask, request: otherRequest }).status, 'requested');
});

test('the confirmer’s demo account erasure ends the exact request while the publication stays eligible', () => {
  const welcome = apply(separateOrganisers, [offered()], confirmBySecond);
  const steppedDown = { ...separateOrganisers, data: endTerm(demoContext(separateOrganisers, secondOrganiser), secondSeat.id) };
  assert.deepEqual(projectGuestRideBuddy(steppedDown, [welcome]), wire);

  const erased = eraseAccount(steppedDown, secondOrganiser);
  const restored = { ...erased, data: separateOrganisers.data };
  for (const ctx of [erased, restored]) {
    assert.deepEqual(projectGuestRideBuddy(ctx, [welcome]), { selection, publication, status: 'ended' });
    assert.equal(reviewGuestRideBuddy(ctx, welcome, event.id, organiser.id), undefined);
  }

  const terminal = reconcileGuestRideBuddy(welcome, erased);
  assert.equal(terminal.status, 'ended');
  assert.strictEqual(reconcileGuestRideBuddy(terminal, restored), terminal);
  assert.strictEqual(apply(restored, [terminal], ask), terminal);
  assert.equal(decideGuestRideBuddy(restored, [terminal], { ...confirm, expectedRecognition: null }).ok, false);
  assert.equal(apply(restored, [terminal], { ...ask, request: otherRequest }).status, 'requested');
});

test('the host’s demo account erasure keeps the publication ineligible after restoring the host', () => {
  const welcome = confirmed();
  const erased = eraseAccount(context, host);
  const terminal = reconcileGuestRideBuddy(welcome, erased);
  assert.equal(terminal.status, 'ended');
  assert.deepEqual(projectGuestRideBuddy(erased, [welcome]), { status: 'ended' });

  const restored = { ...erased, data };
  assert.deepEqual(projectGuestRideBuddy(restored, [welcome]), { status: 'ended' });
  assert.strictEqual(apply(restored, [terminal], ask), terminal);
  assert.equal(decideGuestRideBuddy(restored, [], { ...ask, request: otherRequest }).ok, false);
  assert.equal(decideGuestRideBuddy(restored, [requested()], offerWelcome).ok, false);
});

test('an erased organiser cannot review or act after their approved roster row is restored', () => {
  const steppedDown = { ...separateOrganisers, data: endTerm(demoContext(separateOrganisers, secondOrganiser), secondSeat.id) };
  const erased = eraseAccount(steppedDown, secondOrganiser);
  const restored = { ...erased, data: separateOrganisers.data };
  const accepted = offered();
  assert.deepEqual(projectGuestRideBuddy(restored, [accepted]), { selection, publication, request, status: 'offered' });
  assert.equal(reviewGuestRideBuddy(restored, accepted, event.id, secondOrganiser.id), undefined);
  assert.equal(decideGuestRideBuddy(restored, [accepted], confirmBySecond).ok, false);
  assert.equal(decideGuestRideBuddy(restored, [accepted], { ...end, actorId: secondOrganiser.id }).ok, false);
  assert.equal(apply(restored, [accepted], confirm).status, 'confirmed');
});

test('only an offered exact current photo can be confirmed and later withdrawal leaves a name-only welcome', () => {
  const nameOffer = apply(context, [requested()], { ...offerWelcome, recognition: null });
  assert.equal(apply(context, [nameOffer], { ...confirm, expectedRecognition: null }).status, 'confirmed');
  assert.equal(decideGuestRideBuddy(context, [nameOffer], confirm).ok, false);
  assert.equal(decideGuestRideBuddy(context, [requested()], { ...offerWelcome, recognition: newPhoto }).ok, false);
  assert.equal(decideGuestRideBuddy({ ...context, publishedRecognition: { publication: otherPublication, id: photo } },
    [requested()], offerWelcome).ok, false);
  const replacement = { ...context, publishedRecognition: { publication, id: newPhoto } };
  for (const photosChanged of [replacement, { ...context, publishedRecognition: undefined }]) {
    const oldOffer = offered();
    assert.equal(decideGuestRideBuddy(photosChanged, [oldOffer], confirm).ok, false);
    assert.equal(decideGuestRideBuddy(photosChanged, [oldOffer], { ...confirm, expectedRecognition: newPhoto }).ok, false);
    assert.deepEqual(reviewGuestRideBuddy(photosChanged, oldOffer, event.id, organiser.id),
      { request, publication, status: 'offered', displayName: 'Chosen adult name', people: 2 });
    const byName = apply(photosChanged, [oldOffer], { ...confirm, expectedRecognition: null });
    assert.deepEqual(projectGuestRideBuddy(photosChanged, [byName]), { selection, publication, request, status: 'confirmed' });
    assert.deepEqual(projectGuestRideBuddy(photosChanged, [confirmed()]), { selection, publication, request, status: 'confirmed' });
  }
});

test('reader accepts only the four scoped stages and generic ended, with exact public pointers', () => {
  for (const valid of [{ selection, publication }, { selection, publication, request, status: 'requested' },
    { selection, publication, request, status: 'offered' }, { selection, publication, request, status: 'confirmed' }, wire,
    { status: 'ended' }, { selection, publication, status: 'ended' }]) {
    assert.deepEqual(readGuestRideBuddy(valid, passState, Date.parse(now)), valid);
  }
  assert.deepEqual(readGuestRideBuddy({ status: 'ended' }, { ...passState, meetup: null }, Date.parse(now)), { status: 'ended' });
});

test('strict buddy input rejects extra fields, partial states, bad identifiers and mismatched references', () => {
  for (const value of [undefined, null, [], 'confirmed', {}, Object.create(wire),
    { ...wire, publication: otherPublication }, { ...wire, recognition: newPhoto }, { ...wire, selection: 'invalid' },
    { ...wire, recognition: null }, { ...wire, request: 123 }, { ...wire, status: 'cancelled' },
    { ...wire, status: 'offered' }, { ...wire, status: 'ended' }, { request, status: 'requested' }, { selection }, { publication },
    ...['memberId', 'hostId', 'guestName', 'bookingId', 'token', 'email', 'phone', 'child', 'declaration', 'place', 'portrait'].map(
      key => ({ ...wire, [key]: 'Unexpected private or unscoped value' }))]) {
    assert.equal(readGuestRideBuddy(value, passState, Date.parse(now)), undefined);
  }
});

test('reader suppresses buddy state when pass, event or selected card ceases to be current', () => {
  const invalidParents: GuestPassState[] = [
    { ...passState, eventStatus: 'finished' }, { ...passState, event: null }, { ...passState, event: { ...passState.event!, status: 'cancelled' } },
    { ...passState, event: { ...passState.event!, rideId: 'wrong-ride' } },
    { ...passState, booking: { ...passState.booking, status: 'removed' } }, { ...passState, expiresAt: now },
  ];
  for (const invalid of invalidParents) {
    assert.equal(readGuestRideBuddy(wire, invalid, Date.parse(now)), undefined);
    assert.equal(readGuestRideBuddy({ status: 'ended' }, invalid, Date.parse(now)), undefined);
  }
  for (const invalid of [
    { ...passState, meetup: { ...passState.meetup!, status: 'unavailable' as const } },
    { ...passState, meetups: [passState.meetups[0]] },
    { ...passState, meetups: [...passState.meetups, passState.meetups[1]] },
    { ...passState, meetups: [card] },
  ]) assert.equal(readGuestRideBuddy(wire, invalid, Date.parse(now)), undefined);
  assert.equal(readGuestRideBuddy(wire, passState, Date.parse(departsAt)), undefined);
});

test('confirmed details use the matching approved card and copy only public fields', () => {
  const dirtyPass = { ...passState, meetups: [passState.meetups[0], { ...card, hostId: host.id,
    recognition: { ...publicPhoto, hidden: 'recognition secret',
      portrait: { ...publicPhoto.portrait, rawToken: 'private capability' } } }] };
  assert.deepEqual(guestRideBuddyDetails(wire, dirtyPass, Date.parse(now)),
    { hostName: card.hostName, place: card.place, departsAt, recognition: publicPhoto });
  assert.deepEqual(guestRideBuddyDetails({ selection, publication, request, status: 'confirmed' }, dirtyPass, Date.parse(now)),
    { hostName: card.hostName, place: card.place, departsAt });
  assert.equal(guestRideBuddyDetails({ selection, publication, request, status: 'offered' }, dirtyPass, Date.parse(now)), undefined);
});


const idWithLetter = (letter: string) => id(0).slice(0, -1) + letter;

test('UUID case cannot reopen a terminal request or change its immutable selection', () => {
  const requestId = idWithLetter('a');
  const generationId = idWithLetter('b');
  const publicationId = idWithLetter('c');
  const ctx = { ...context, selection: { ...joined, generation: generationId, publication: publicationId },
    publication: { ...context.publication!, id: publicationId } };
  const intent = { ...ask, request: requestId, selection: generationId, publication: publicationId };
  const pending = apply(ctx, [], intent);
  const terminal = apply(ctx, [pending], { ...cancel, request: requestId });
  assert.strictEqual(apply(ctx, [terminal], { ...intent, request: requestId.toUpperCase() }), terminal);
  assert.equal(apply(ctx, [pending], { ...cancel, request: requestId.toUpperCase() }).status, 'ended');
  const replay = { ...intent, request: requestId.toUpperCase(), selection: generationId.toUpperCase(), publication: publicationId.toUpperCase() };
  assert.strictEqual(apply(ctx, [terminal], replay), terminal);
  assert.equal(decideGuestRideBuddy(ctx, [terminal], { ...replay, selection: nextSelection }).ok, false);
  assert.equal(apply(ctx, [], replay).request, requestId);
});

test('reassigned booking projects its own history and prior request IDs stay consumed', () => {
  const replacementBooking = { ...booking, id: 'replacement-booking' };
  const ctx = { ...context, data: { ...data, websiteSignups: [replacementBooking] },
    pass: { ...context.pass, bookingId: replacementBooking.id }, selection: { ...joined, generation: nextSelection } };
  const old = confirmed();
  const terminal = reconcileGuestRideBuddy(old, ctx);
  assert.equal(terminal.status, 'ended');
  for (const unrelated of [old, terminal, { ...terminal, bookingId: replacementBooking.id, rideId: 'another-ride' }]) {
    assert.deepEqual(projectGuestRideBuddy(ctx, [unrelated]), { selection: nextSelection, publication });
  }
  assert.equal(projectGuestRideBuddy({ ...ctx, selection: null }, [terminal]), undefined);
  assert.equal(decideGuestRideBuddy(ctx, [terminal], { ...ask, selection: nextSelection }).ok, false);
  assert.equal(decideGuestRideBuddy(ctx, [terminal], cancel).ok, false);
  const fresh = apply(ctx, [terminal], { ...ask, request: otherRequest, selection: nextSelection });
  assert.deepEqual(projectGuestRideBuddy(ctx, [terminal, fresh]),
    { selection: nextSelection, publication, request: otherRequest, status: 'requested' });
});

test('case variants address the same selected publication and exact recognition version', () => {
  const publicationId = idWithLetter('c');
  const versionId = idWithLetter('d');
  const ctx = { ...context, selection: { ...joined, publication: publicationId.toUpperCase() },
    publication: { ...context.publication!, id: publicationId }, publishedRecognition: { publication: publicationId.toUpperCase(), id: versionId } };
  const row = apply(ctx, [], { ...ask, publication: publicationId.toUpperCase() });
  const accepted = apply(ctx, [row], { ...offerWelcome, recognition: versionId.toUpperCase() });
  const welcome = apply(ctx, [accepted], { ...confirm, expectedRecognition: versionId.toUpperCase() });
  assert.deepEqual(projectGuestRideBuddy(ctx, [welcome]), { ...wire, publication: publicationId, recognition: versionId });
  const save = guestRideBuddySelection({ ...joined, publication: publicationId },
    { ...joined, publication: publicationId.toUpperCase() }, nextSelection);
  assert.equal(save?.generation, selection);
  const parent = { ...card, id: publicationId.toUpperCase(), recognition: { ...publicPhoto, id: versionId.toUpperCase() } };
  const pass = { ...passState, meetups: [parent], meetup: { ...passState.meetup!, id: publicationId } };
  const dto = { ...wire, publication: publicationId.toUpperCase(), recognition: versionId.toUpperCase() };
  assert.deepEqual(readGuestRideBuddy(dto, pass, Date.parse(now)), { ...wire, publication: publicationId, recognition: versionId });
  assert.equal(readGuestRideBuddy(dto, { ...pass, meetups: [parent, { ...parent, id: publicationId }] }, Date.parse(now)), undefined);
});

test('exact recognition pointers still require a 1–120 character description', () => {
  for (const description of ['', '  ', 'x'.repeat(121)]) {
    const invalid = { ...passState, meetups: [{ ...card, recognition: { ...publicPhoto, description } }] };
    assert.equal(readGuestRideBuddy(wire, invalid, Date.parse(now)), undefined);
  }
  const description = '🏍'.repeat(120);
  const valid = { ...passState, meetups: [{ ...card, recognition: { ...publicPhoto, description } }] };
  assert.deepEqual(readGuestRideBuddy(wire, valid, Date.parse(now)), wire);
});

test('the two photos must have distinct UUID identities even if their spelling differs', () => {
  const mediaId = idWithLetter('f');
  const invalid = { ...passState, meetups: [{ ...card, recognition: { ...publicPhoto,
    portrait: { ...publicPhoto.portrait, id: mediaId }, bike: { ...publicPhoto.bike, id: mediaId.toUpperCase() } } }] };
  assert.equal(readGuestRideBuddy(wire, invalid, Date.parse(now)), undefined);
});

