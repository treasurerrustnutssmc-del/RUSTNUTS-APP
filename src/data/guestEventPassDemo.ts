import { isApprovedMember } from '../domain/access';
import { runsCharity } from '../domain/charity';
import { publicGuestEvents } from '../domain/guestCharity';
import { guestMeetupCurrent, guestMeetupJoinProblem, guestMeetupManagerProblem, guestPassExpiresAt, type GuestMeetupPublication, type GuestMeetupReview, type GuestPassReceipt, type GuestPassState } from '../domain/guestEventPass';
import { rideInDetailsProblem, type RideInOffer } from '../domain/rideInTogether';
import type { ClubData, Member } from '../domain/types';
import type { WebsiteSignupInput } from '../domain/websiteSignups';
import { guestMeetupFields } from '../../supabase/functions/_shared/guestEventPass';
import { canonicalGuestBooking, type GuestPassCredential } from './guestPassCredentials';
interface Ports { data(): ClubData; now(): string; hash(text: string): Promise<string>; offers(rideId: string): Promise<RideInOffer[]>; book(rideId: string, input: WebsiteSignupInput): Promise<string> }
interface Pass { requestId: string; receipt: GuestPassReceipt; tokenHash: string; payloadHash: string; signupId: string; revoked: boolean }
export function createDemoGuestPass(ports: Ports) {
  const passes = new Map<string, Pass>();
  const publications = new Map<string, GuestMeetupPublication>();
  const rsvps = new Map<string, { id: string; displayName: string; people: number }>();
  let queue = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => { const pending = queue.then(work); queue = pending.then(() => {}, () => {}); return pending; };
  async function find(c: GuestPassCredential) {
    const hash = await ports.hash(c.token);
    return [...passes.values()].find(p => !p.revoked && p.receipt.rideId === c.rideId && Date.parse(p.receipt.expiresAt) > Date.parse(ports.now()) && p.tokenHash === hash) ?? null;
  }
  const signup = (p: Pass) => ports.data().websiteSignups?.find(s => s.rideId === p.receipt.rideId && s.id === p.signupId);
  async function current(p: GuestMeetupPublication) {
    return guestMeetupCurrent(p, (await ports.offers(p.rideId)).find(o => o.id === p.offerId), ports.data(), ports.now());
  }
  function member(me: Member | null) { if (!isApprovedMember(me)) throw new Error('Only approved members can do that.'); return me; }
  function organiser(me: Member | null, rideId: string) { const ride = ports.data().rides.find(r => r.id === rideId); return !!ride && runsCharity(me, ride, ports.data()); }
  function publication(id: string, rideId: string) { const p = publications.get(id); if (!p || p.rideId !== rideId) throw new Error('That guest meet-up is unavailable.'); return p; }
  return {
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
      const p = await find(c); if (!p) return null;
      const s = signup(p); const event = publicGuestEvents(ports.data(), ports.now(), new Set(), c.rideId)[0] ?? null;
      const rows = [...publications.values()].filter(m => m.rideId === c.rideId);
      const open = s ? (await Promise.all(rows.map(async m => m.approved && await current(m) ? m : null))).filter((m): m is GuestMeetupPublication => !!m) : [];
      const own = rsvps.get(p.requestId);
      return { ...p.receipt, booking: { status: s ? 'reserved' : 'removed', riding: s?.riding ?? false, pillion: s?.pillion ?? false,
        guests: s?.guests ?? 0, partySize: s ? 1 + Number(s.pillion) + s.guests : 0, job: s?.job ?? null }, eventStatus: event?.status ?? 'unavailable',
        event: event?.status === 'cancelled' || event?.status === 'postponed' ? null : event,
        meetups: open.map(guestMeetupFields).sort((a, b) => Date.parse(a.departsAt) - Date.parse(b.departsAt) || a.id.localeCompare(b.id)),
        meetup: own ? { ...own, status: open.some(m => m.id === own.id) ? 'joined' : 'unavailable' } : null };
    },
    join: (c: GuestPassCredential, id: string, joined: boolean, displayName: string, people: number) => serial(async () => {
      const p = await find(c); if (!p) throw new Error('This event pass is unavailable.');
      if (!joined) { if (rsvps.get(p.requestId)?.id === id) rsvps.delete(p.requestId); return; }
      const m = publication(id, c.rideId); const s = signup(p);
      const problem = guestMeetupJoinProblem(!!s && m.approved && await current(m), s ? 1 + Number(s.pillion) + s.guests : 0, displayName, people);
      if (problem) throw new Error(problem);
      rsvps.set(p.requestId, { id, displayName: displayName.trim(), people });
    }),
    propose: (me: Member | null, rideId: string, submitted: RideInOffer, id: string, hostName: string, contactText: string) => serial(async () => {
      member(me); const offer = (await ports.offers(rideId)).find(o => o.id === submitted.id);
      if (!offer || offer.hostId !== me!.id) throw new Error('Only the current host can offer this meet-up to guests.');
      if (![...hostName.trim()].length || [...hostName.trim()].length > 80 || [...contactText.trim()].length > 200) throw new Error('Enter a host name of 1 to 80 characters and contact guidance up to 200 characters.');
      const p: GuestMeetupPublication = { id, rideId, offerId: offer.id, hostId: me!.id, hostName: hostName.trim(), place: submitted.place,
        departsAt: submitted.departsAt, contactText: contactText.trim(), approved: false, withdrawn: false };
      if (!await current(p)) throw new Error('That guest meet-up is unavailable.');
      const problem = rideInDetailsProblem({ me, ride: ports.data().rides.find(r => r.id === rideId)!, data: ports.data() }, p.place, p.departsAt, new Date(ports.now()));
      if (problem) throw new Error(problem);
      const old = publications.get(id);
      if (old) {
        if (['rideId','offerId','hostId','hostName','place','departsAt','contactText'].some(k => old[k as keyof GuestMeetupPublication] !== p[k as keyof GuestMeetupPublication])) throw new Error('That meet-up request cannot be reused.');
        return id;
      }
      for (const row of publications.values()) if (row.offerId === offer.id) row.withdrawn = true;
      publications.set(id, p); return id;
    }),
    approve: (me: Member | null, rideId: string, id: string) => serial(async () => {
      member(me); if (!organiser(me, rideId)) throw new Error('Only the charity organisers can approve guest meet-ups.');
      const p = publication(id, rideId);
      const problem = guestMeetupManagerProblem('approve', me, ports.data().rides.find(r => r.id === rideId)!, ports.data(), p,
        (await ports.offers(rideId)).find(o => o.id === p.offerId), ports.now());
      if (problem) throw new Error(problem); p.approved = true;
    }),
    withdraw: (me: Member | null, rideId: string, id: string) => serial(async () => {
      member(me); const p = publication(id, rideId);
      if (p.hostId !== me!.id && !organiser(me, rideId)) throw new Error('Only the host or charity organisers can withdraw this meet-up.'); p.withdrawn = true;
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
    }),
  };
}
