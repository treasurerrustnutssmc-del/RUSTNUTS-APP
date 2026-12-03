import { isApprovedMember } from '../domain/access';
import { runsCharity } from '../domain/charity';
import { publicGuestEvents } from '../domain/guestCharity';
import { guestMeetupCurrent, guestMeetupJoinProblem, guestMeetupManagerProblem, guestPassExpiresAt, type GuestMeetupPublication, type GuestMeetupReview, type GuestPassReceipt, type GuestPassState } from '../domain/guestEventPass';
import { rideInDetailsProblem, type RideInOffer } from '../domain/rideInTogether';
import type { ClubData, Member } from '../domain/types';
import type { WebsiteSignupInput } from '../domain/websiteSignups';
import { guestMeetupFields } from '../../supabase/functions/_shared/guestEventPass';
import { canonicalGuestBooking, type GuestPassCredential } from './guestPassCredentials';
import { createDemoRecognition } from './guestHostRecognitionDemo';
import { guestRideBuddySelection, type GuestRideBuddyContext } from '../domain/guestRideBuddy';
import { guestRideBuddyExtension, guestRideBuddyId } from '../../supabase/functions/_shared/guestRideBuddy';
import { BUDDY_UNAVAILABLE, createDemoGuestRideBuddy, type BuddyGuard, type BuddyRequest } from './guestRideBuddyDemo';
interface Ports { data(): ClubData; now(): string; hash(text: string): Promise<string>; offers(rideId: string): Promise<RideInOffer[]>; book(rideId: string, input: WebsiteSignupInput): Promise<string>; generation?(): string }
interface Pass { requestId: string; receipt: GuestPassReceipt; tokenHash: string; payloadHash: string; signupId: string; revoked: boolean }
type DemoPublication = GuestMeetupPublication & { approvedBy: string | null };
export function createDemoGuestPass(ports: Ports) {
  const passes = new Map<string, Pass>();
  const publications = new Map<string, DemoPublication>();
  const rsvps = new Map<string, { id: string; displayName: string; people: number; generation?: string }>();
  const buddy = createDemoGuestRideBuddy();
  const erasedAccountIds = new Set<string>();
  const currentOffers = new Map<string, RideInOffer | undefined>();
  const currentRecognitions = new Map<string, string | undefined>();
  let selectionSequence = 0;
  let queue = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => { const pending = queue.then(work); queue = pending.then(() => {}, () => {}); return pending; };
  async function find(c: GuestPassCredential) {
    const hash = await ports.hash(c.token);
    return [...passes.values()].find(p => !p.revoked && p.receipt.rideId === c.rideId && Date.parse(p.receipt.expiresAt) > Date.parse(ports.now()) && p.tokenHash === hash) ?? null;
  }
  const signup = (p: Pass) => ports.data().websiteSignups?.find(s => s.rideId === p.receipt.rideId && s.id === p.signupId);
  async function current(p: GuestMeetupPublication) {
    sourceChanged();
    const offer = (await ports.offers(p.rideId)).find(o => o.id === p.offerId);
    currentOffers.set(p.id, offer);
    const valid = !erasedAccountIds.has(p.hostId) && guestMeetupCurrent(p, offer, ports.data(), ports.now());
    if (!valid) recognition.invalidate(p.id);
    buddy.reconcile(buddyContexts());
    return valid;
  }
  function member(me: Member | null) { if (!isApprovedMember(me)) throw new Error('Only approved members can do that.'); return me; }
  function organiser(me: Member | null, rideId: string) { const ride = ports.data().rides.find(r => r.id === rideId); return !!ride && runsCharity(me, ride, ports.data()); }
  function publication(id: string, rideId: string) { const p = publications.get(id); if (!p || p.rideId !== rideId) throw new Error('That guest meet-up is unavailable.'); return p; }
  const recognition = createDemoRecognition({ now: () => Date.parse(ports.now()),
    parent: async id => { const p = publications.get(id); return p ? { ...p, current: await current(p) } : null; },
    parents: () => [...publications.values()], organiser,
    memberExists: id => !erasedAccountIds.has(id) && ports.data().members.some(m => m.id === id),
    approveParent: (id, approver) => { const p = publications.get(id); if (p && !p.approved) { p.approved = true; p.approvedBy = approver; } },
  });
  // Observe source commits synchronously, so a loss/restoration between guest reads
  // cannot revive an earlier photo version. Offer checks still run in current().
  function sourceChanged() {
    const data = ports.data(), now = ports.now();
    recognition.invalidateMissingApprovers();
    for (const p of publications.values()) {
      if (p.approvedBy && (erasedAccountIds.has(p.approvedBy) || !data.members.some(m => m.id === p.approvedBy))) { p.approved = false; p.approvedBy = null; recognition.invalidate(p.id); }
      const snapshot = { id: p.offerId, hostId: p.hostId, place: p.place, departsAt: p.departsAt, cancelledAt: null, guests: [] };
      if (erasedAccountIds.has(p.hostId) || !guestMeetupCurrent(p, snapshot, data, now)) recognition.invalidate(p.id);
    }
    buddy.reconcile(buddyContexts());
  }
  function buddyContext(p: Pass): GuestRideBuddyContext {
    const own = rsvps.get(p.requestId);
    const parent = own ? publications.get(own.id) ?? null : null;
    const version = parent && currentRecognitions.get(parent.id);
    return { pass: { requestId: p.requestId, rideId: p.receipt.rideId, bookingId: p.signupId,
      expiresAt: p.receipt.expiresAt, revoked: p.revoked },
      selection: own?.generation ? { publication: own.id, generation: own.generation, displayName: own.displayName, people: own.people } : null,
      publication: parent, offer: parent ? currentOffers.get(parent.id) : undefined,
      ...(parent && version ? { publishedRecognition: { publication: parent.id, id: version } } : {}),
      erasedAccountIds, data: ports.data(), now: ports.now() };
  }
  function buddyContexts() { return [...passes.values()].map(buddyContext); }
  async function refreshBuddy(rideId: string) {
    sourceChanged();
    for (const p of publications.values()) if (p.rideId === rideId) {
      const version = await current(p) && p.approved ? await recognition.published(p.id) : undefined;
      currentRecognitions.set(p.id, version?.id);
    }
    sourceChanged();
  }
  function currentMember(me: Member | null) { return me && !erasedAccountIds.has(me.id) ? ports.data().members.find(m => m.id === me.id) ?? null : null; }
  function applyMember(me: Member | null, rideId: string, request: string,
    action: { kind: 'offer'; recognition: string | null; consent: boolean } | { kind: 'confirm'; expectedRecognition: string | null } | { kind: 'end' }, guard?: BuddyGuard) {
    return serial(async () => {
      guard?.(); await refreshBuddy(rideId); guard?.();
      const passId = buddy.passForRequest(request), p = passId ? passes.get(passId) : undefined;
      if (!p) throw new Error(BUDDY_UNAVAILABLE);
      buddy.decide(buddyContext(p), buddyContexts(), { ...action, rideId, request, actorId: currentMember(me)?.id ?? null });
    });
  }
  const buddyApi = {
    request: (c: GuestPassCredential, intent: BuddyRequest, guard?: BuddyGuard) => serial(async () => {
      guard?.(); const p = await find(c); await refreshBuddy(c.rideId); guard?.();
      if (!p) throw new Error(BUDDY_UNAVAILABLE);
      buddy.decide(buddyContext(p), buddyContexts(), { ...intent, kind: 'request' });
    }),
    cancel: (c: GuestPassCredential, request: string, guard?: BuddyGuard) => serial(async () => {
      guard?.(); const p = await find(c); await refreshBuddy(c.rideId); guard?.();
      if (!p) throw new Error(BUDDY_UNAVAILABLE);
      buddy.decide(buddyContext(p), buddyContexts(), { kind: 'cancel', request });
    }),
    review: async (me: Member | null, rideId: string, guard?: BuddyGuard) => {
      guard?.(); await refreshBuddy(rideId); guard?.();
      const actor = currentMember(me);
      if (!isApprovedMember(actor)) throw new Error(BUDDY_UNAVAILABLE);
      return buddy.review(buddyContexts(), rideId, actor.id);
    },
    offer: (me: Member | null, rideId: string, request: string, version: string | null, consent: boolean, guard?: BuddyGuard) =>
      applyMember(me, rideId, request, { kind: 'offer', recognition: version, consent }, guard),
    confirm: (me: Member | null, rideId: string, request: string, expectedRecognition: string | null, guard?: BuddyGuard) =>
      applyMember(me, rideId, request, { kind: 'confirm', expectedRecognition }, guard),
    end: (me: Member | null, rideId: string, request: string, guard?: BuddyGuard) => applyMember(me, rideId, request, { kind: 'end' }, guard),
    photo: async (c: GuestPassCredential, request: string, publicationId: string, version: string, media: string, guard?: BuddyGuard) => {
      async function authorized() {
        guard?.(); const p = await find(c); await refreshBuddy(c.rideId); guard?.();
        const current = p && buddy.project(buddyContext(p));
        if (!current || current.status !== 'confirmed' || current.request !== guestRideBuddyId(request) ||
          current.publication !== guestRideBuddyId(publicationId) || !current.recognition || current.recognition !== guestRideBuddyId(version)) throw new Error(BUDDY_UNAVAILABLE);
      }
      await authorized();
      const link = await recognition.guestPhoto(guestRideBuddyId(publicationId)!, guestRideBuddyId(version)!, guestRideBuddyId(media) ?? media);
      await authorized();
      return link;
    },
  };
  return {
    sourceChanged,
    accountErased: (id: string) => { erasedAccountIds.add(id); sourceChanged(); },
    buddy: buddyApi,
    recognition: { ...recognition,
      prepare: (...args: Parameters<typeof recognition.prepare>) => serial(() => recognition.prepare(...args)),
      propose: (...args: Parameters<typeof recognition.propose>) => serial(() => recognition.propose(...args)),
      approve: (...args: Parameters<typeof recognition.approve>) => serial(() => recognition.approve(...args)),
      withdraw: (...args: Parameters<typeof recognition.withdraw>) => serial(() => recognition.withdraw(...args)),
    },
    photo: async (c: GuestPassCredential, id: string, version: string, media: string) => {
      const pass = await find(c); const p = publication(id, c.rideId);
      if (!pass || !signup(pass) || !p.approved || !await current(p)) throw new Error('These guest photos are unavailable. Refresh and try again.');
      return recognition.guestPhoto(id, version, media);
    },
    book: (c: GuestPassCredential, input: WebsiteSignupInput) => serial(async () => {
      const tokenHash = await ports.hash(c.token); const payloadHash = await ports.hash(canonicalGuestBooking(input));
      const old = passes.get(c.requestId);
      if (old) {
        if (old.receipt.rideId !== c.rideId || old.tokenHash !== tokenHash || old.payloadHash !== payloadHash) throw new Error('That booking request cannot be reused.');
        if (!await find(c)) throw new Error('This event pass is unavailable.');
        return { ...old.receipt };
      }
      if ([...passes.values()].some(p => p.tokenHash === tokenHash)) throw new Error('That booking request cannot be reused.');
      const ride = ports.data().rides.find(r => r.id === c.rideId);
      const expiresAt = ride && guestPassExpiresAt(ride, ports.now());
      if (!expiresAt) throw new Error('This event pass is unavailable.');
      const receipt = { rideId: c.rideId, reference: '00000000-0000-4000-8000-' + (passes.size + 1).toString().padStart(12, '0'), expiresAt };
      const signupId = await ports.book(c.rideId, input); // Existing rules decide capacity and duplicates before anything is kept.
      passes.set(c.requestId, { requestId: c.requestId, receipt, tokenHash, payloadHash, signupId, revoked: false });
      return { ...receipt };
    }),
    state: async (c: GuestPassCredential): Promise<GuestPassState | null> => {
      sourceChanged();
      const p = await find(c); if (!p) return null;
      const s = signup(p); const event = publicGuestEvents(ports.data(), ports.now(), new Set(), c.rideId)[0] ?? null;
      const rows = [...publications.values()].filter(m => m.rideId === c.rideId);
      const open = s ? (await Promise.all(rows.map(async m => await current(m) && m.approved ? m : null))).filter((m): m is DemoPublication => !!m) : [];
      const own = rsvps.get(p.requestId);
      const state: GuestPassState = { ...p.receipt, booking: { status: s ? 'reserved' : 'removed', riding: s?.riding ?? false, pillion: s?.pillion ?? false,
        guests: s?.guests ?? 0, partySize: s ? 1 + Number(s.pillion) + s.guests : 0, job: s?.job ?? null }, eventStatus: event?.status ?? 'unavailable',
        event: event?.status === 'cancelled' || event?.status === 'postponed' ? null : event,
        meetups: (await Promise.all(open.map(async m => guestMeetupFields({ ...m, recognition: await recognition.published(m.id) })))).sort((a, b) => Date.parse(a.departsAt) - Date.parse(b.departsAt) || a.id.localeCompare(b.id)),
        meetup: own ? { id: own.id, displayName: own.displayName, people: own.people, status: open.some(m => m.id === own.id) ? 'joined' : 'unavailable' } : null };
      for (const card of state.meetups) currentRecognitions.set(card.id, card.recognition?.id);
      sourceChanged();
      return { ...state, ...guestRideBuddyExtension(buddy.project(buddyContext(p)), state, Date.parse(ports.now())) };
    },
    join: (c: GuestPassCredential, id: string, joined: boolean, displayName: string, people: number, guard?: BuddyGuard) => serial(async () => {
      const p = await find(c); if (!p) throw new Error('This event pass is unavailable.');
      guard?.();
      if (!joined) { if (rsvps.get(p.requestId)?.id === id) rsvps.delete(p.requestId); sourceChanged(); return; }
      const m = publication(id, c.rideId); const s = signup(p);
      const problem = guestMeetupJoinProblem(!!s && m.approved && await current(m), s ? 1 + Number(s.pillion) + s.guests : 0, displayName, people);
      guard?.();
      if (problem) throw new Error(problem);
      const own = rsvps.get(p.requestId);
      const previous = own?.generation ? { publication: own.id, generation: own.generation, displayName: own.displayName, people: own.people } : null;
      // Legacy demo publications can still use the ordinary pass without the optional UUID contract.
      const next = guestRideBuddyId(id) ? guestRideBuddySelection(previous, { publication: id, displayName, people },
        ports.generation?.() ?? `d0000000-0000-4000-8000-${String(++selectionSequence).padStart(12, '0')}`) : null;
      if (next === undefined) throw new Error(BUDDY_UNAVAILABLE);
      rsvps.set(p.requestId, { id, displayName: displayName.trim(), people, ...(next ? { generation: next.generation } : {}) });
      sourceChanged();
    }),
    propose: (me: Member | null, rideId: string, submitted: RideInOffer, id: string, hostName: string, contactText: string) => serial(async () => {
      member(me); const offer = (await ports.offers(rideId)).find(o => o.id === submitted.id);
      if (!offer || offer.hostId !== me!.id) throw new Error('Only the current host can offer this meet-up to guests.');
      if (![...hostName.trim()].length || [...hostName.trim()].length > 80 || [...contactText.trim()].length > 200) throw new Error('Enter a host name of 1 to 80 characters and contact guidance up to 200 characters.');
      const p: DemoPublication = { id, rideId, offerId: offer.id, hostId: me!.id, hostName: hostName.trim(), place: submitted.place,
        departsAt: submitted.departsAt, contactText: contactText.trim(), approved: false, approvedBy: null, withdrawn: false };
      if (!await current(p)) throw new Error('That guest meet-up is unavailable.');
      const problem = rideInDetailsProblem({ me, ride: ports.data().rides.find(r => r.id === rideId)!, data: ports.data() }, p.place, p.departsAt, new Date(ports.now()));
      if (problem) throw new Error(problem);
      const old = publications.get(id);
      if (old) {
        if (['rideId','offerId','hostId','hostName','place','departsAt','contactText'].some(k => old[k as keyof GuestMeetupPublication] !== p[k as keyof GuestMeetupPublication])) throw new Error('That meet-up request cannot be reused.');
        return id;
      }
      for (const row of publications.values()) if (row.offerId === offer.id) { row.withdrawn = true; recognition.invalidate(row.id); }
      publications.set(id, p); sourceChanged(); return id;
    }),
    approve: (me: Member | null, rideId: string, id: string) => serial(async () => {
      sourceChanged();
      member(me); if (!organiser(me, rideId)) throw new Error('Only the charity organisers can approve guest meet-ups.');
      const p = publication(id, rideId);
      const problem = guestMeetupManagerProblem('approve', me, ports.data().rides.find(r => r.id === rideId)!, ports.data(), p,
        (await ports.offers(rideId)).find(o => o.id === p.offerId), ports.now());
      if (problem) throw new Error(problem); if (!p.approved) { p.approved = true; p.approvedBy = me!.id; }
    }),
    withdraw: (me: Member | null, rideId: string, id: string) => serial(async () => {
      member(me); const p = publication(id, rideId);
      if (p.hostId !== me!.id && !organiser(me, rideId)) throw new Error('Only the host or charity organisers can withdraw this meet-up.'); p.withdrawn = true; recognition.invalidate(p.id); sourceChanged();
    }),
    review: async (me: Member | null, rideId: string): Promise<GuestMeetupReview[]> => {
      member(me); const rows = [...publications.values()].filter(p => p.rideId === rideId && (p.hostId === me!.id || organiser(me, rideId)));
      return Promise.all(rows.reverse().map(async p => ({ ...guestMeetupFields(p), offerId: p.offerId, hostId: p.hostId,
        status: !await current(p) ? 'unavailable' : p.approved ? 'approved' : 'pending' })));
    },
    attendees: async (me: Member | null, rideId: string, id: string) => {
      const p = publication(id, rideId); const offer = (await ports.offers(rideId)).find(o => o.id === p.offerId);
      if (!isApprovedMember(me) || !(organiser(me, rideId) || (p.hostId === me.id && offer?.hostId === me.id))) throw new Error('Only the host or charity organisers can see these guests.');
      return [...rsvps].flatMap(([request, own]) => { const pass = passes.get(request)!; return own.id === id && !pass.revoked && signup(pass) && Date.parse(pass.receipt.expiresAt) > Date.parse(ports.now()) ? [{ displayName: own.displayName, people: own.people }] : []; });
    },
    revoke: (me: Member | null, rideId: string, reference: string) => serial(async () => {
      member(me); if (!organiser(me, rideId)) throw new Error('Only the charity organisers can revoke event passes.');
      for (const p of passes.values()) if (p.receipt.rideId === rideId && p.receipt.reference === reference) p.revoked = true;
      sourceChanged();
    }),
  };
}
