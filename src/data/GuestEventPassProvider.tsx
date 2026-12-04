import type { SupabaseClient } from '@supabase/supabase-js';
import React, { createContext, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { GuestMeetupReview, GuestPassState } from '../domain/guestEventPass';
import type { RideInOffer } from '../domain/rideInTogether';
import type { WebsiteSignupInput } from '../domain/websiteSignups';
import { useClub } from './ClubStore';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config';
import { createGuestEventPassApi, GuestPassRefusal } from './guestEventPassApi';
import { runsCharity } from '../domain/charity';
import { melbourneDate } from '../domain/rides';
import { settleActing } from '../domain/acting';
import { CHARITY_WAIT_UNAVAILABLE } from '../domain/charityPlaceWait';
import { CharityPlaceWaitContext, CharityPlaceWaitRuntime, type CharityPlaceWaitRuntimeValue } from './charityPlaceWaitContext';
import { createCharityPlaceWaitPending } from './charityPlaceWaitPending';
import { createCharityPlaceWaitApi, type CharityPlaceWaitRpc } from './charityPlaceWaitApi';
import { liveSessionIdFromAccessToken } from './liveSessionIdentity';
import { createDemoGuestPass } from './guestEventPassDemo';
import { createGuestPassController } from './guestPassController';
import { createGuestPassVault, type GuestPassCredential, type GuestPassProof } from './guestPassCredentials';
import { indexedGuestPassStorage } from './guestPassIndex';
import { canRememberGuestPass, guestPassCrypto, guestPassStorage } from './guestPassPlatform';
import { listRideIns } from './rideInTogether';
import { demoSession } from './reviewMode';
import { accountAuthStorage, friendlyError, supabase } from './supabase';
import { createGuestHostRecognitionApi } from './guestHostRecognitionApi';
import type { RecognitionPhoto, RecognitionReview, RecognitionLink } from '../domain/guestHostRecognition';
import { isApprovedMember } from '../domain/access';
import { readGuestRideBuddyReview, type GuestRideBuddyReview } from '../../supabase/functions/_shared/guestRideBuddy';
import { BUDDY_UNAVAILABLE, type BuddyGuard, type BuddyRequest } from './guestRideBuddyDemo';
import { DemoHomeSafeLifetime, LiveHomeSafeLifetime } from './homeSafeLifetime';
import { homeSafeTransport } from './homeSafeLive';
import { DemoGuestPassSource } from './demoGuestPassSource';

type Controller = ReturnType<typeof createGuestPassController>;
interface ContextValue extends Pick<Controller, 'beginWait'|'submitWait'|'withdrawWait'|'stateV2'|'pendingActions'|'retryPending'|'discardWaitPreparation'|
  'ordinaryBookingPending'|'retryOrdinaryBooking'> {
  buddy: {
    request(rideId: string, intent: BuddyRequest): Promise<void>;
    cancel(rideId: string, request: string): Promise<void>;
    photo(rideId: string, request: string, publication: string, recognition: string, media: string): Promise<RecognitionLink>;
    review(rideId: string): Promise<GuestRideBuddyReview[]>;
    offer(rideId: string, request: string, recognition: string | null, consent: boolean): Promise<void>;
    confirm(rideId: string, request: string, expectedRecognition: string | null): Promise<void>;
    end(rideId: string, request: string): Promise<void>;
  };
  photo(rideId: string, publication: string, recognition: string, media: string): Promise<RecognitionLink>;
  recognition: {
    prepare(publication: string, request: string, kind: 'portrait' | 'bike', bytes: Uint8Array): Promise<RecognitionPhoto>;
    propose(publication: string, request: string, portrait: string, bike: string, description: string, consent: boolean): Promise<void>;
    review(rideId: string): Promise<RecognitionReview[]>;
    approve(publication: string, recognition: string): Promise<void>;
    withdraw(publication: string, recognition: string): Promise<void>;
    photo(publication: string, recognition: string, media: string): Promise<RecognitionLink>;
  };
  canRemember: boolean;
  known(): Promise<string[]>;
  reserve: ReturnType<typeof createGuestPassController>['reserve'];
  credential(rideId: string): Promise<GuestPassCredential | null>;
  forget(rideId: string): Promise<void>;
  state(rideId: string): Promise<GuestPassState | null>;
  join(rideId: string, id: string, joined: boolean, displayName: string, people: number): Promise<void>;
  review(rideId: string): Promise<GuestMeetupReview[]>;
  propose(rideId: string, offer: RideInOffer, request: string, hostName: string, contactText: string): Promise<void>;
  approve(rideId: string, id: string): Promise<void>;
  withdraw(rideId: string, id: string): Promise<void>;
  attendees(rideId: string, id: string): Promise<{ displayName: string; people: number }[]>;
  revoke(rideId: string, reference: string): Promise<void>;
}
const Context = createContext<ContextValue | null>(null);
export function GuestEventPassProvider({ children }: { children: React.ReactNode }) {
  const { isDemo } = useClub();
  return <PassSession key={`${isDemo}:${isDemo ? demoSession.now().getTime() : 'live'}`}>{children}</PassSession>;
}
function PassSession({ children }: { children: React.ReactNode }) {
  const club = useClub();
  const demoLifetime = useContext(DemoHomeSafeLifetime), liveLifetime = useContext(LiveHomeSafeLifetime);
  const lifetime = club.isDemo ? demoLifetime : liveLifetime;
  const demoSource = useContext(DemoGuestPassSource);
  const runtime = useContext(CharityPlaceWaitRuntime);
  // A stable service input, read only by asynchronous actions, never while constructing the API.
  const [source] = useState(() => clubSource(club));
  const [api] = useState(() => createPassApi(club.isDemo, source.read, lifetime, demoSource, runtime));
  useLayoutEffect(() => { source.update(club); api.sourceChanged(); }, [club, source, api]);
  useLayoutEffect(() => {
    api.activate();
    const stop = lifetime?.onErase(id => api.accountErased(id));
    const stopSource = demoSource?.subscribe(api.sourceChanged);
    return () => { stop?.(); stopSource?.(); api.dispose(); };
  }, [api, lifetime, demoSource]);
  const incarnation = useSyncExternalStore(lifetime?.subscribeIdentity ?? (() => () => {}), api.session, api.session);
  const scoped = useMemo(() => {
    const current = () => api.session() === incarnation && !(runtime?.demo && incarnation === null);
    const stale = () => Promise.resolve({ status: 'superseded' } as const);
    const wait = api.memberWait;
    const member: typeof wait = {
      beginWait: (...args) => current() ? wait.beginWait(...args) : stale(),
      submitWait: (...args) => current() ? wait.submitWait(...args) : stale(),
      withdrawWait: (...args) => current() ? wait.withdrawWait(...args) : stale(),
      promoteWait: (...args) => current() ? wait.promoteWait(...args) : stale(),
      mine: (...args) => current() ? wait.mine(...args) : stale(),
      queue: (...args) => current() ? wait.queue(...args) : stale(),
      retryPending: (...args) => current() ? wait.retryPending(...args) : stale(),
      pendingActions: ride => current() ? wait.pendingActions(ride) : [],
    };
    function bound<Args extends unknown[], Result>(operation: (...args: Args) => Promise<Result>) {
      return async (...args: Args) => {
        const assertCurrent = () => { if (!current()) throw new Error('Your account or event pass changed. Refresh and try again.'); };
        assertCurrent();
        const result = await operation(...args);
        assertCurrent();
        return result;
      };
    }
    const original = api.guest;
    const guest: ContextValue = {
      canRemember: original.canRemember,
      ordinaryBookingPending: ride => current() && original.ordinaryBookingPending(ride),
      retryOrdinaryBooking: bound(original.retryOrdinaryBooking),
      known: async () => { if (!current()) return []; const rides = await original.known(); return current() ? rides : []; },
      credential: async ride => {
        if (!current()) return null;
        const credential = await original.credential(ride);
        return current() && credential ? { ...credential } : null;
      },
      state: async ride => { if (!current()) return null; const value = await original.state(ride); return current() ? value : null; },
      reserve: bound(original.reserve), forget: bound(original.forget), photo: bound(original.photo), join: bound(original.join),
      review: bound(original.review), propose: bound(original.propose), approve: bound(original.approve), withdraw: bound(original.withdraw),
      attendees: bound(original.attendees), revoke: bound(original.revoke),
      buddy: { request: bound(original.buddy.request), cancel: bound(original.buddy.cancel), photo: bound(original.buddy.photo),
        review: bound(original.buddy.review), offer: bound(original.buddy.offer), confirm: bound(original.buddy.confirm), end: bound(original.buddy.end) },
      recognition: { prepare: bound(original.recognition.prepare), propose: bound(original.recognition.propose), review: bound(original.recognition.review),
        approve: bound(original.recognition.approve), withdraw: bound(original.recognition.withdraw), photo: bound(original.recognition.photo) },
      beginWait: (...args) => current() ? api.guest.beginWait(...args) : stale(),
      submitWait: (...args) => current() ? api.guest.submitWait(...args) : stale(),
      withdrawWait: (...args) => current() ? api.guest.withdrawWait(...args) : stale(),
      stateV2: (...args) => current() ? api.guest.stateV2(...args) : stale(),
      retryPending: (...args) => current() ? api.guest.retryPending(...args) : stale(),
      pendingActions: ride => current() ? api.guest.pendingActions(ride) : [],
      discardWaitPreparation: (...args) => { if (current()) api.guest.discardWaitPreparation(...args); },
    };
    return { member,guest };
  }, [api,incarnation,runtime]);
  return <CharityPlaceWaitContext.Provider value={scoped.member}><Context.Provider value={scoped.guest}>{children}</Context.Provider></CharityPlaceWaitContext.Provider>;
}
export function useGuestEventPass() { const value = useContext(Context); if (!value) throw new Error('Guest event pass provider missing'); return value; }

function clubSource(initial: ReturnType<typeof useClub>) {
  let current = initial;
  return { read: () => current, update: (next: typeof initial) => { current = next; } };
}

type PassLifetime = React.ContextType<typeof DemoHomeSafeLifetime> | React.ContextType<typeof LiveHomeSafeLifetime>;
function createPassApi(isDemo: boolean, read: () => ReturnType<typeof useClub>, lifetime: PassLifetime,
  demoSource: React.ContextType<typeof DemoGuestPassSource>, runtime: CharityPlaceWaitRuntimeValue | null): {
  guest: ContextValue;
  memberWait: ReturnType<typeof createCharityPlaceWaitPending>;
  session(): unknown;
  sourceChanged(): void; accountErased(id: string): void; activate(): void; dispose(): void;
} {
    const live = createGuestEventPassApi(SUPABASE_URL);
    const liveRecognition = createGuestHostRecognitionApi(SUPABASE_URL, async () => (await supabase().auth.getSession()).data.session?.access_token ?? null);
    const demoData = () => demoSource?.read() ?? read().data;
    const demo = runtime?.demo ?? createDemoGuestPass({
      data: demoData, now: () => new Date().toISOString(), hash: guestPassCrypto.sha256,
      book: async (rideId, input: WebsiteSignupInput) => {
        const id = await read().bookGuestPlace(rideId, input);
        if (!id) throw new Error('Couldn’t confirm the demo booking.');
        return id;
      },
      offers: async rideId => {
        const data = demoData(); const ride = data.rides.find(r => r.id === rideId);
        const reader = data.members.find(m => m.approval === 'approved' && m.status !== 'family');
        return ride && reader ? listRideIns(true, { data, ride, me: reader }) : [];
      },
    });
    const transport = isDemo ? demo : live;
    const index = !isDemo && guestPassStorage ? indexedGuestPassStorage(guestPassStorage) : null;
    const vault = createGuestPassVault(index?.storage);
    // The demo's completed ordinary passes belong to the device's guest journey across personas.
    // Incomplete attempts and wait-origin credentials stay in the controller's session vault.
    const ordinaryDemo = new Map<string, { credential: GuestPassCredential; valid(): boolean }>();
    function retainedOrdinary(ride: string) {
      const saved = ordinaryDemo.get(ride);
      if (saved?.valid()) return { ...saved.credential };
      ordinaryDemo.delete(ride);
      return null;
    }
    const demoVault: typeof vault = { ...vault,
      save: async (credential, remember, current) => {
        await vault.save(credential, remember, current);
        if (!credential.reference || !credential.expiresAt || (current && !current())) return;
        const snapshot = { ...credential };
        const valid = await demo.captureOrdinary(snapshot);
        if (valid() && (!current || current())) ordinaryDemo.set(snapshot.rideId, { credential: snapshot, valid });
      },
      load: async ride => {
        const local = await vault.load(ride);
        return local && !local.reference ? local : retainedOrdinary(ride);
      },
      forget: async ride => { ordinaryDemo.delete(ride); await vault.forget(ride); },
      known: () => [...new Set([...vault.known(), ...[...ordinaryDemo.keys()].filter(ride => retainedOrdinary(ride))])],
    };
    let active = true, revision = 0, previous = read(), previousRaw = demoSource?.read();
    const disposed = Symbol('disposed');
    const session = () => active ? runtime ? runtime.session() : lifetime?.identityRevision() ?? null : disposed;
    const controller = createGuestPassController(isDemo ? demoVault : vault, guestPassCrypto, transport, session);
    const rideRevisions = new Map<string, number>();
    const advance = (rideId: string) => { rideRevisions.set(rideId, (rideRevisions.get(rideId) ?? 0) + 1); };
    function begin(rideId: string): BuddyGuard {
      const source = read(), actor = source.me?.id ?? null, sourceRevision = revision;
      const sessionRevision = lifetime?.revision(), rideRevision = rideRevisions.get(rideId) ?? 0;
      const raw = demoSource?.read();
      return () => {
        const current = read();
        if (!active || sourceRevision !== revision || demoSource?.read() !== raw || current.data !== source.data || current.me?.id !== source.me?.id ||
          (lifetime && (lifetime.revision() !== sessionRevision || !lifetime.owns(actor))) ||
          (rideRevisions.get(rideId) ?? 0) !== rideRevision) throw new Error('Your account or event pass changed. Refresh and try again.');
      };
    }
    function actor() {
      const me = read().me;
      if (lifetime && 'currentMember' in lifetime) return lifetime.currentMember(me);
      if (lifetime && 'currentRecipient' in lifetime) return lifetime.currentRecipient(me ?? undefined) ?? null;
      return me;
    }
    async function guestBuddy<T>(rideId: string, write: boolean,
      operation: (credential: GuestPassProof, guard: BuddyGuard) => Promise<T>): Promise<T> {
      if (write) advance(rideId);
      const guard = begin(rideId); guard();
      const c = await credential(rideId, guard); guard();
      const result = await operation(c, guard); guard();
      return result;
    }
    async function memberBuddy<T>(rideId: string, write: boolean,
      operation: (me: NonNullable<ReturnType<typeof actor>>, guard: BuddyGuard) => Promise<T>): Promise<T> {
      if (write) advance(rideId);
      const guard = begin(rideId), me = actor(); guard();
      if (!isApprovedMember(me)) throw new Error(BUDDY_UNAVAILABLE);
      const result = await operation(me, guard); guard();
      return result;
    }
    async function ordinaryCredential(rideId: string) {
      const found = await controller.credential(rideId);
      return isDemo && found?.reference ? retainedOrdinary(rideId) : found;
    }
    async function passProof(rideId: string, guard: BuddyGuard) {
      const ordinary = await ordinaryCredential(rideId); guard();
      if (ordinary) return ordinary;
      const proof = await controller.proof(rideId); guard();
      return proof;
    }
    async function credential(rideId: string, guard: BuddyGuard) {
      const found = await passProof(rideId, guard);
      if (!found) throw new Error('This event pass is unavailable.');
      return found;
    }
    async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
      const result = await (supabase() as unknown as SupabaseClient).rpc(name, args);
      if (result.error) throw friendlyError(result.error);
      return result.data as T;
    }
    async function buddyRpc(ownerId: string, guard: BuddyGuard, name: string, args: Record<string, unknown>): Promise<unknown> {
      const storage = accountAuthStorage(), storageCurrent = storage.capture();
      const current = () => {
        guard(); storageCurrent();
        const me = actor();
        if (!isApprovedMember(me) || me.id !== ownerId) throw new Error(BUDDY_UNAVAILABLE);
      };
      current();
      const checked = await supabase().auth.getSession().catch(() => { throw new Error(BUDDY_UNAVAILABLE); });
      current();
      const session = checked.data.session;
      if (checked.error || !session?.access_token || session.user.id !== ownerId) throw new Error(BUDDY_UNAVAILABLE);
      const client = homeSafeTransport(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, session.access_token, headers => {
        current(); storage.assertBearer(headers);
      });
      const result = await client.rpc(name, args);
      current();
      if (result.error) throw friendlyError(result.error);
      return result.data;
    }
    const owner = () => runtime ? runtime.owner() : read().me?.id ?? null;
    const sourceTicket = () => runtime?.source() ?? demoSource?.read() ?? read().data;
    const allowed = (id: string, rideId: string, manager: boolean) => {
      const data = settleActing(runtime?.read() ?? demoData(),melbourneDate(new Date().toISOString()));
      const me = data.members.find(m => m.id === id) ?? null, ride = data.rides.find(r => r.id === rideId);
      return active && owner() === id && isApprovedMember(me) && !!ride && (!manager || runsCharity(me,ride,data));
    };
    const pinned: CharityPlaceWaitRpc = async (id,name,args,guard) => {
      const storage = accountAuthStorage(), stored = storage.capture(), captured = session();
      const identity = storage.sessionIdentity.capture(id);
      const same = () => { stored();
        if (!active || !identity() || session() !== captured || owner() !== id) throw new Error('Session changed.');
      };
      same(); guard?.();
      const result = await supabase().auth.getSession(); same(); guard?.();
      const auth = result.data.session;
      if (result.error) {
        const { name, status, code } = result.error;
        if (name === 'AuthSessionMissingError' || status === 401 || status === 403 ||
          code === 'session_not_found' || code === 'refresh_token_not_found' || code === 'refresh_token_already_used')
          throw new GuestPassRefusal(CHARITY_WAIT_UNAVAILABLE);
        throw new Error('Couldn’t check your session. Try again.');
      }
      if (!auth || auth.user.id !== id || !storage.sessionIdentity.matches(id,liveSessionIdFromAccessToken(auth.access_token)))
        throw new GuestPassRefusal(CHARITY_WAIT_UNAVAILABLE);
      const expired = () => !auth.expires_at || !Number.isFinite(auth.expires_at) || auth.expires_at * 1000 <= Date.now();
      const unexpired = () => { if (expired()) throw new GuestPassRefusal(CHARITY_WAIT_UNAVAILABLE); };
      unexpired();
      const client = homeSafeTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,auth.access_token,headers => {
        same(); unexpired(); guard?.(); storage.assertBearer(headers);
      });
      const response = await client.rpc(name,args);
      same();
      // The server may already have accepted the command at expiry. Preserve the exact journal then.
      if (expired()) {
        if (name === 'my_charity_place_wait' || name === 'charity_place_wait_queue' || name === 'charity_place_wait_context') unexpired();
        throw Error('Session expired during request.');
      }
      return response;
    };
    const memberWait = createCharityPlaceWaitPending(isDemo ? demo.memberWait : createCharityPlaceWaitApi(pinned), {
      session, source:sourceTicket, actor:owner, allowed, newId:() => { if (!runtime) throw Error('Waiting list source unavailable.'); return runtime.newId(); },
    });
    const captureFocus = (focus: () => boolean) => {
      const at = sourceTicket(), started = session();
      return () => active && focus() && session() === started && sourceTicket() === at;
    };
    const guest: ContextValue = {
      beginWait:(ride,mode,focus)=>controller.beginWait(ride,mode,captureFocus(focus)),
      submitWait:(ride,handle,party,consent,remember,focus)=>controller.submitWait(ride,handle,party,consent,remember,captureFocus(focus)),
      stateV2:(ride,focus)=>controller.stateV2(ride,captureFocus(focus)),
      withdrawWait:(ride,selection,focus)=>controller.withdrawWait(ride,selection,captureFocus(focus)),
      pendingActions:controller.pendingActions,
      retryPending:(ride,handle,focus)=>controller.retryPending(ride,handle,captureFocus(focus)),
      discardWaitPreparation:controller.discardWaitPreparation,
      buddy: {
        request: (rideId, intent) => guestBuddy(rideId, true, (c, guard) => isDemo
          ? demo.buddy.request(c, intent, guard) : live.buddyRequest(c, intent)),
        cancel: (rideId, request) => guestBuddy(rideId, true, (c, guard) => isDemo
          ? demo.buddy.cancel(c, request, guard) : live.buddyCancel(c, request)),
        photo: (rideId, request, publication, version, media) => guestBuddy(rideId, false, (c, guard) => isDemo
          ? demo.buddy.photo(c, request, publication, version, media, guard) : live.buddyPhoto(c, request, publication, version, media)),
        review: rideId => memberBuddy(rideId, false, async (me, guard) => {
          const value: unknown = isDemo ? await demo.buddy.review(me, rideId, guard)
            : await buddyRpc(me.id, guard, 'guest_ride_buddy_review', { p_ride: rideId });
          if (!Array.isArray(value)) throw new Error(BUDDY_UNAVAILABLE);
          const rows = value.map(readGuestRideBuddyReview);
          if (rows.some(row => !row) || new Set(rows.map(row => row?.request)).size !== rows.length) throw new Error(BUDDY_UNAVAILABLE);
          return rows as GuestRideBuddyReview[];
        }),
        offer: (rideId, request, version, consent) => memberBuddy(rideId, true, async (me, guard) => {
          if (isDemo) await demo.buddy.offer(me, rideId, request, version, consent, guard);
          else await buddyRpc(me.id, guard, 'offer_guest_ride_buddy', { p_ride: rideId, p_request: request, p_recognition: version, p_consent: consent });
        }),
        confirm: (rideId, request, expectedRecognition) => memberBuddy(rideId, true, async (me, guard) => {
          if (isDemo) await demo.buddy.confirm(me, rideId, request, expectedRecognition, guard);
          else await buddyRpc(me.id, guard, 'confirm_guest_ride_buddy', { p_ride: rideId, p_request: request, p_expected_recognition: expectedRecognition });
        }),
        end: (rideId, request) => memberBuddy(rideId, true, async (me, guard) => {
          if (isDemo) await demo.buddy.end(me, rideId, request, guard);
          else await buddyRpc(me.id, guard, 'end_guest_ride_buddy', { p_ride: rideId, p_request: request });
        }),
      },
      photo: (rideId, publication, version, media) => guestBuddy(rideId, false, c => transport.photo(c, publication, version, media)),
      recognition: {
        prepare: (publication, request, kind, bytes) => isDemo ? demo.recognition.prepare(read().me, publication, request, kind, bytes) : liveRecognition.prepare(publication, request, kind, bytes),
        propose: async (publication, request, portrait, bike, description, consent) => {
          if (isDemo) await demo.recognition.propose(read().me, publication, request, portrait, bike, description, consent);
          else await rpc('propose_guest_meetup_recognition', { p_publication: publication, p_request: request, p_portrait: portrait, p_bike: bike, p_description: description, p_consent: consent });
        },
        review: rideId => isDemo ? demo.recognition.review(read().me, rideId) : rpc('guest_meetup_recognition_review', { p_ride: rideId }),
        approve: async (publication, version) => {
          if (isDemo) await demo.recognition.approve(read().me, publication, version);
          else await rpc('approve_guest_meetup_recognition', { p_publication: publication, p_recognition: version });
        },
        withdraw: async (publication, version) => {
          if (isDemo) await demo.recognition.withdraw(read().me, publication, version);
          else await rpc('withdraw_guest_meetup_recognition', { p_publication: publication, p_recognition: version });
        },
        photo: (publication, version, media) => isDemo ? demo.recognition.memberPhoto(read().me, publication, version, media) : liveRecognition.read(publication, version, media),
      },
      canRemember: !isDemo && canRememberGuestPass,
      ordinaryBookingPending: controller.ordinaryBookingPending,
      retryOrdinaryBooking: (ride, focus) => controller.retryOrdinaryBooking(ride, captureFocus(focus)),
      known: async () => [...new Set([...controller.known(), ...(index ? await index.list() : [])])],
      reserve: controller.reserve, credential: ordinaryCredential,
      forget: async rideId => { advance(rideId); await controller.forget(rideId); },
      state: async rideId => {
        const guard = begin(rideId); guard(); const c = await passProof(rideId, guard); guard();
        const same = captureFocus(() => true);
        const state = c ? await transport.state(c) : null; guard();
        if (same() && c && (state?.booking?.status === 'reserved' || state?.booking?.status === 'removed')) controller.observeOrdinaryBooking(c, state);
        return state;
      },
      join: async (rideId, id, joined, displayName, people) => {
        advance(rideId); const guard = begin(rideId); const c = await credential(rideId, guard); guard();
        if (isDemo) await demo.join(c, id, joined, displayName, people, guard);
        else await live.join(c, id, joined, displayName, people);
        guard();
      },
      review: rideId => isDemo ? demo.review(read().me, rideId) : rpc('guest_meetup_review', { p_ride: rideId }),
      propose: async (rideId, offer, request, hostName, contactText) => {
        if (isDemo) await demo.propose(read().me, rideId, offer, request, hostName, contactText);
        else await rpc('propose_guest_meetup', { p_ride: rideId, p_offer: offer.id, p_request: request,
          p_host_name: hostName, p_place: offer.place, p_departs_at: offer.departsAt, p_contact_text: contactText });
      },
      approve: async (rideId, id) => { if (isDemo) await demo.approve(read().me, rideId, id); else await rpc('approve_guest_meetup', { p_ride: rideId, p_publication: id }); },
      withdraw: async (rideId, id) => { if (isDemo) await demo.withdraw(read().me, rideId, id); else await rpc('withdraw_guest_meetup', { p_ride: rideId, p_publication: id }); },
      attendees: (rideId, id) => isDemo ? demo.attendees(read().me, rideId, id) : rpc('guest_meetup_attendees', { p_ride: rideId, p_publication: id }),
      revoke: async (rideId, reference) => { if (isDemo) await demo.revoke(read().me, rideId, reference); else await rpc('revoke_guest_event_pass', { p_ride: rideId, p_reference: reference }); },
    };
    return {
      guest, memberWait, session,
      activate: () => { active = true; revision++; },
      dispose: () => { active = false; revision++; ordinaryDemo.clear(); controller.retireWaitLifetime(); },
      accountErased: id => { revision++; if (isDemo && !runtime?.demo) demo.accountErased(id); },
      sourceChanged: () => {
        const current = read(), raw = demoSource?.read();
        if (current.data !== previous.data || current.me !== previous.me || raw !== previousRaw) revision++;
        previous = current; previousRaw = raw;
        if (isDemo && !runtime?.demo) demo.sourceChanged();
      },
    };
}
