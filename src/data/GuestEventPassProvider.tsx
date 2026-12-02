import type { SupabaseClient } from '@supabase/supabase-js';
import React, { createContext, useContext, useLayoutEffect, useState } from 'react';
import type { GuestMeetupReview, GuestPassState } from '../domain/guestEventPass';
import type { RideInOffer } from '../domain/rideInTogether';
import type { WebsiteSignupInput } from '../domain/websiteSignups';
import { useClub } from './ClubStore';
import { SUPABASE_URL } from './config';
import { createGuestEventPassApi } from './guestEventPassApi';
import { createDemoGuestPass } from './guestEventPassDemo';
import { createGuestPassController } from './guestPassController';
import { createGuestPassVault, type GuestPassCredential } from './guestPassCredentials';
import { indexedGuestPassStorage } from './guestPassIndex';
import { canRememberGuestPass, guestPassCrypto, guestPassStorage } from './guestPassPlatform';
import { listRideIns } from './rideInTogether';
import { demoSession } from './reviewMode';
import { friendlyError, supabase } from './supabase';
import { createGuestHostRecognitionApi } from './guestHostRecognitionApi';
import type { RecognitionPhoto, RecognitionReview, RecognitionLink } from '../domain/guestHostRecognition';

interface ContextValue {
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
  // A stable service input, read only by asynchronous actions, never while constructing the API.
  const [source] = useState(() => clubSource(club));
  const [api] = useState(() => createPassApi(club.isDemo, source.read));
  useLayoutEffect(() => { source.update(club); api.sourceChanged(); }, [club, source, api]);
  return <Context.Provider value={api}>{children}</Context.Provider>;
}
export function useGuestEventPass() { const value = useContext(Context); if (!value) throw new Error('Guest event pass provider missing'); return value; }

function clubSource(initial: ReturnType<typeof useClub>) {
  let current = initial;
  return { read: () => current, update: (next: typeof initial) => { current = next; } };
}

function createPassApi(isDemo: boolean, read: () => ReturnType<typeof useClub>): ContextValue & { sourceChanged(): void } {
    const live = createGuestEventPassApi(SUPABASE_URL);
    const liveRecognition = createGuestHostRecognitionApi(SUPABASE_URL, async () => (await supabase().auth.getSession()).data.session?.access_token ?? null);
    const demo = createDemoGuestPass({
      data: () => read().data, now: () => new Date().toISOString(), hash: guestPassCrypto.sha256,
      book: async (rideId, input: WebsiteSignupInput) => {
        const id = await read().bookGuestPlace(rideId, input);
        if (!id) throw new Error('Couldn’t confirm the demo booking.');
        return id;
      },
      offers: async rideId => {
        const data = read().data; const ride = data.rides.find(r => r.id === rideId);
        const reader = data.members.find(m => m.approval === 'approved' && m.status !== 'family');
        return ride && reader ? listRideIns(true, { data, ride, me: reader }) : [];
      },
    });
    const transport = isDemo ? demo : live;
    const index = !isDemo && guestPassStorage ? indexedGuestPassStorage(guestPassStorage) : null;
    const controller = createGuestPassController(createGuestPassVault(index?.storage), guestPassCrypto, transport);
    async function credential(rideId: string) {
      const found = await controller.credential(rideId);
      if (!found) throw new Error('This event pass is unavailable.');
      return found;
    }
    async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
      const result = await (supabase() as unknown as SupabaseClient).rpc(name, args);
      if (result.error) throw friendlyError(result.error);
      return result.data as T;
    }
    return {
      sourceChanged: () => { if (isDemo) demo.sourceChanged(); },
      photo: async (rideId, publication, version, media) => transport.photo(await credential(rideId), publication, version, media),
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
      known: async () => [...new Set([...controller.known(), ...(index ? await index.list() : [])])],
      reserve: controller.reserve, credential: controller.credential, forget: controller.forget,
      state: async rideId => { const c = await controller.credential(rideId); return c ? transport.state(c) : null; },
      join: async (rideId, id, joined, displayName, people) => transport.join(await credential(rideId), id, joined, displayName, people),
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
}
