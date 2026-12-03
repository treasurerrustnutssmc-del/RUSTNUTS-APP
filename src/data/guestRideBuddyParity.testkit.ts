/** Synthetic shared parity only: real demo pass service and real role-scoped public RPCs. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { addDays } from '../domain/dates';
import { publicGuestEvents } from '../domain/guestCharity';
import type { RideInOffer } from '../domain/rideInTogether';
import type { ClubData, Member, Ride } from '../domain/types';
import type { WebsiteSignupInput } from '../domain/websiteSignups';
import type { GuestRideBuddy } from '../../supabase/functions/_shared/guestRideBuddy';
import { bookGuestPlace } from './charityActions';
import { createDemoGuestPass } from './guestEventPassDemo';
import type { GuestPassCredential } from './guestPassCredentials';
import type { ParityCase } from './parityFixture.testkit';

const id = (n: number) => `2b000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rideId = id(1), offerId = id(2), publication = id(3);
const request = id(4), secondRequest = id(5), staleSelection = id(6);
const pass = id(7), secondPass = id(8);
const token = 'b1'.repeat(32), secondToken = 'b2'.repeat(32);
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const firstName = 'Visitor A', secondName = 'Visitor B', updatedName = 'Updated visitor';
const booking: WebsiteSignupInput = { name: 'Private booking A', email: 'buddy-parity-a@example.invalid', phone: 'Private phone',
  riding: true, pillion: true, guests: 0, guestNames: '', job: null, notes: 'Private booking notes' };
const secondBooking: WebsiteSignupInput = { ...booking, name: 'Private booking B', email: 'buddy-parity-b@example.invalid' };

async function demoFixture(c: ParityCase, base: ClubData, today: string) {
  const now = today + 'T00:00:00.000Z';
  const ride: Ride = { id: rideId, source: 'app', website: true, title: 'Synthetic Buddy parity',
    startsAt: addDays(today, 3) + 'T12:00:00.000Z', endsAt: null, allDay: false, location: null,
    notes: null, category: 'west', cancelledAt: null };
  let data: ClubData = { ...base, rides: [...base.rides, ride],
    members: base.members.map(member => member.id === c.as && c.actorApproval
      ? { ...member, approval: c.actorApproval as Member['approval'] } : member),
    charityRides: [...(base.charityRides ?? []), { rideId, cause: 'Synthetic cause', about: '', closesOn: null, jobs: [], places: 20, website: true }],
  };
  const host = data.members.find(member => member.id === 'spanner')!;
  const organiser = data.members.find(member => member.id === 'torque')!;
  const actor = data.members.find(member => member.id === c.as) ?? null;
  const offer: RideInOffer = { id: offerId, hostId: host.id, place: 'Synthetic public station',
    departsAt: addDays(today, 2) + 'T12:00:00.000Z', cancelledAt: null, guests: [] };
  let generation = 100, booked = 200;
  const api = createDemoGuestPass({ data: () => data, now: () => now, hash: async value => hash(value),
    generation: () => id(++generation), offers: async () => [offer],
    book: async (eventId, input) => {
      const next = bookGuestPlace({ data, me: null, today, now }, eventId, input);
      const saved = next.websiteSignups!.at(-1)!;
      const bookingId = id(++booked);
      data = { ...next, websiteSignups: next.websiteSignups!.map(row => row.id === saved.id ? { ...row, id: bookingId } : row) };
      return bookingId;
    },
  });
  const credential = (requestId: string, secret: string): GuestPassCredential => ({ version: 1, rideId, requestId,
    token: secret, payloadFingerprint: hash('synthetic') });
  const first = credential(pass, token), second = credential(secondPass, secondToken);
  await api.book(first, booking);
  await api.book(second, secondBooking);
  await api.propose(host, rideId, offer, publication, 'Synthetic host', 'At the sign');
  await api.approve(organiser, rideId, publication);
  assert.equal((await api.state(first))!.buddy, undefined, 'Booking alone must not start Buddy');
  return { api, first, second, host, organiser, actor, now, get data() { return data; } };
}

function assertBuddy(buddy: GuestRideBuddy | undefined, selection: string, status?: 'requested' | 'offered' | 'confirmed' | 'ended', second = false) {
  assert.deepEqual(buddy, { publication, selection, ...(status ? { status } : {}),
    ...(status && status !== 'ended' ? { request: second ? secondRequest : request } : {}) });
}

/** Return the actual service refusal unchanged; state assertions must never masquerade as refusals. */
export async function guestRideBuddyParityAnswer(c: ParityCase, data: ClubData, today = '2026-12-03'): Promise<string | null> {
  const h = await demoFixture(c, data, today);
  const state = (second = false) => h.api.state(second ? h.second : h.first);
  const join = (second = false, changed = false) => h.api.join(second ? h.second : h.first, publication, true,
    changed ? updatedName : second ? secondName : firstName, changed ? 1 : 2);
  const ask = (selection: string, second = false, consent = true) => h.api.buddy.request(second ? h.second : h.first,
    { publication, selection, request: second ? secondRequest : request, consent: consent as true });
  const review = () => h.api.buddy.review(h.host, rideId);
  const snapshot = async () => ({ first: (await state())!.buddy, second: (await state(true))!.buddy, review: await review() });
  const bookingsBefore = structuredClone(h.data.websiteSignups);
  const capacityBefore = publicGuestEvents(h.data, h.now, new Set(), rideId)[0].placesLeft;
  if (c.joined !== false) await join();
  const initialSelection = (await state())!.buddy?.selection ?? staleSelection;
  if (c.joined !== false) assertBuddy((await state())!.buddy, initialSelection);

  const seeded = c.action !== 'guestRideBuddyRequest';
  if (seeded) {
    await ask(initialSelection);
    assertBuddy((await state())!.buddy, initialSelection, 'requested');
  }
  if ((c.action === 'guestRideBuddyConfirm' && !c.beforeOffer) ||
    ['guestRideBuddyCancel', 'guestRideBuddySelectionChange', 'guestRideBuddySlot'].includes(String(c.action))) {
    await h.api.buddy.offer(h.host, rideId, request, null, true);
    assertBuddy((await state())!.buddy, initialSelection, 'offered');
  }
  if (c.action === 'guestRideBuddyCancel' || c.action === 'guestRideBuddySelectionChange') {
    await h.api.buddy.confirm(h.organiser, rideId, request, null);
    assertBuddy((await state())!.buddy, initialSelection, 'confirmed');
  }
  if (c.changedSelection) {
    await join(false, true);
    const changed = (await state())!.buddy!;
    assert.notEqual(changed.selection, initialSelection);
    assertBuddy(changed, changed.selection!, 'ended');
  }
  if (c.action === 'guestRideBuddySlot') {
    await join(true);
    await ask((await state(true))!.buddy!.selection!, true);
  }
  const before = await snapshot();
  let failure: Error | null = null;
  try {
    if (c.action === 'guestRideBuddyRequest' || c.action === 'guestRideBuddyRetry') {
      await ask(c.staleSelection ? staleSelection : c.changedSelection ? before.first!.selection! : initialSelection, false, c.consent !== false);
    } else if (c.action === 'guestRideBuddyOffer') {
      await h.api.buddy.offer(h.actor, rideId, request, null, c.consent !== false);
    } else if (c.action === 'guestRideBuddyConfirm') {
      await h.api.buddy.confirm(h.actor, rideId, request, null);
    } else if (c.action === 'guestRideBuddyCancel') {
      await h.api.buddy.cancel(h.first, request);
    } else if (c.action === 'guestRideBuddySelectionChange') {
      await join(false, true);
    } else if (c.action === 'guestRideBuddySlot') {
      await h.api.buddy.offer(h.actor, rideId, secondRequest, null, true);
    } else {
      assert.fail(`Unknown Buddy parity action: ${String(c.action)}`);
    }
  } catch (error) {
    if (error instanceof assert.AssertionError || !(error instanceof Error)) throw error;
    failure = error;
  }
  const after = await snapshot();
  if (failure) assert.deepEqual(after, before, 'Refused Buddy actions must preserve the accepted state');
  else if (c.action === 'guestRideBuddyRequest' || c.action === 'guestRideBuddyRetry') {
    assertBuddy(after.first, initialSelection, 'requested');
    if (seeded) assert.deepEqual(after, before, 'Same-request retry must not duplicate or modify an introduction');
  } else if (c.action === 'guestRideBuddyConfirm') {
    assertBuddy(after.first, initialSelection, 'confirmed');
  } else if (c.action === 'guestRideBuddyOffer') {
    assertBuddy(after.first, initialSelection, 'offered');
  } else if (c.action === 'guestRideBuddyCancel' || c.action === 'guestRideBuddySelectionChange') {
    const currentSelection = after.first!.selection!;
    assertBuddy(after.first, currentSelection, 'ended');
    if (c.action === 'guestRideBuddySelectionChange') assert.notEqual(currentSelection, initialSelection);
    else await h.api.buddy.cancel(h.first, request);
    await ask(initialSelection);
    assert.deepEqual(await snapshot(), after, 'Retrying old consent must never revive an ended introduction');
  }
  for (const row of after.review) {
    assert.deepEqual(Object.keys(row).sort(), ['displayName', 'people', 'publication', 'request', 'status']);
    assert.ok(row.request === request || row.request === secondRequest);
    assert.equal(row.publication, publication);
    assert.equal(row.displayName, row.request === secondRequest ? secondName : firstName);
    assert.equal(row.people, 2);
    assert.equal(row.status, row.request === secondRequest ? after.second?.status : after.first?.status);
  }
  assert.equal(after.review.length, Number(!!after.first?.request) + Number(!!after.second?.request));
  assert.ok([after.first, after.second].filter(buddy => buddy?.status === 'offered' || buddy?.status === 'confirmed').length <= 1,
    'A host has one offered/confirmed slot');
  assert.deepEqual(h.data.websiteSignups, bookingsBefore, 'Buddy must not edit the guest bookings');
  assert.equal(publicGuestEvents(h.data, h.now, new Set(), rideId)[0].placesLeft, capacityBefore);
  assert.equal(JSON.stringify(await state()).includes('Private'), false, 'Guest pass projection must not disclose private booking fields');
  return failure?.message ?? null;
}

type Ports = { id: (kind: string, key: string) => string; q: (value: unknown) => string };

/** Real bookings, with synthetic approved meet-up parents as in the lifecycle fixture. */
export function guestRideBuddyCaseSetup(c: ParityCase, { id: memberId, q }: Ports): string[] {
  const rows = [
    'set local plpgsql.check_asserts = on;',
    `insert into public.rides(id,source,website,title,starts_at,category)
      values('${rideId}','app',true,'Synthetic Buddy parity',clock_timestamp()+interval '3 days','west');`,
    `insert into public.charity_rides(ride_id,cause,jobs,places,website)
      values('${rideId}','Synthetic cause',array[]::text[],20,true);`,
    `insert into private.ride_in_offers(id,ride_id,host_id,place,departs_at)
      values('${offerId}','${rideId}',${memberId('m', 'spanner')},'Synthetic public station',clock_timestamp()+interval '2 days');`,
    `insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text,approved_at,approved_by)
      select '${publication}','${rideId}',id,host_id,'Synthetic host',place,departs_at,'At the sign',clock_timestamp(),${memberId('m', 'torque')}
      from private.ride_in_offers where id='${offerId}';`,
    'set local role service_role;',
    `select public.book_guest_event_pass('${rideId}','${pass}','${hash(token)}',${q(JSON.stringify(booking))}::jsonb);`,
    `select public.book_guest_event_pass('${rideId}','${secondPass}','${hash(secondToken)}',${q(JSON.stringify(secondBooking))}::jsonb);`,
    'reset role;',
  ];
  if (c.actorApproval && c.as) rows.push(`update public.members set approval=${q(c.actorApproval)} where id=${memberId('m', c.as)};`);
  return rows;
}

export function guestRideBuddyCaseCall(c: ParityCase, { id: memberId, q }: Ports): string {
  return `pg_temp.guest_ride_buddy_case(${q(JSON.stringify(c))}::jsonb,${c.as ? memberId('m', c.as) : 'null'},${memberId('m', 'spanner')},${memberId('m', 'torque')})`;
}

/**
 * Invoker-only test helpers explicitly use the production RPC roles: service_role for the
 * endpoint's guest-pass calls, authenticated plus the fixture member for member calls.
 * No EXECUTE grant on a production function is changed and no refusal is normalised.
 */
export const guestRideBuddyParityFunctions = `
create function pg_temp.guest_buddy_guest(op text,second boolean default false,fields jsonb default '{}') returns jsonb language plpgsql as $$
declare
  previous_role text:=current_user;answer jsonb;
  token_hash text:=case when second then '${hash(secondToken)}' else '${hash(token)}' end;
  request_id uuid:=coalesce((fields->>'request')::uuid,case when second then '${secondRequest}'::uuid else '${request}'::uuid end);
begin
  set local role service_role;
  if op='state' then answer:=public.guest_event_pass_state('${rideId}',token_hash);
  elsif op='join' then
    perform public.set_guest_meetup_joined('${rideId}',token_hash,'${publication}',true,
      coalesce(fields->>'displayName',case when second then '${secondName}' else '${firstName}' end),coalesce((fields->>'people')::int,2));
  elsif op='request' then
    perform public.request_guest_ride_buddy('${rideId}',token_hash,'${publication}',(fields->>'selection')::uuid,request_id,
      coalesce((fields->>'consent')::boolean,true));
  elsif op='cancel' then perform public.cancel_guest_ride_buddy('${rideId}',token_hash,request_id);
  else raise exception 'Unknown Buddy guest operation: %',op;
  end if;
  perform set_config('role',previous_role,true);
  return answer;
exception when others then
  perform set_config('role',previous_role,true);
  raise;
end $$;

create function pg_temp.guest_buddy_member(actor uuid,op text,second boolean default false,consent boolean default true) returns jsonb language plpgsql as $$
declare
  previous_role text:=current_user;previous_actor text:=current_setting('request.jwt.claim.sub',true);answer jsonb;
  request_id uuid:=case when second then '${secondRequest}'::uuid else '${request}'::uuid end;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
  if op='review' then answer:=public.guest_ride_buddy_review('${rideId}');
  elsif op='offer' then perform public.offer_guest_ride_buddy('${rideId}',request_id,null,consent);
  elsif op='confirm' then perform public.confirm_guest_ride_buddy('${rideId}',request_id,null);
  else raise exception 'Unknown Buddy member operation: %',op;
  end if;
  perform set_config('request.jwt.claim.sub',coalesce(previous_actor,''),true);
  perform set_config('role',previous_role,true);
  return answer;
exception when others then
  perform set_config('request.jwt.claim.sub',coalesce(previous_actor,''),true);
  perform set_config('role',previous_role,true);
  raise;
end $$;

create function pg_temp.guest_buddy_assert(buddy jsonb,selection uuid,status text default null,second boolean default false) returns void language plpgsql as $$
declare expected jsonb:=jsonb_build_object('publication','${publication}','selection',selection);
begin
  if status is not null then expected:=expected||jsonb_build_object('status',status);end if;
  if status is not null and status<>'ended' then
    expected:=expected||jsonb_build_object('request',case when second then '${secondRequest}' else '${request}' end);
  end if;
  assert buddy=expected,'Buddy projection differs or contains unexpected fields';
end $$;

create function pg_temp.guest_buddy_snapshot(host uuid) returns jsonb language sql as $$
  select jsonb_build_object('first',pg_temp.guest_buddy_guest('state')->'buddy',
    'second',pg_temp.guest_buddy_guest('state',true)->'buddy','review',pg_temp.guest_buddy_member(host,'review'));
$$;

create function pg_temp.guest_ride_buddy_case(c jsonb,actor uuid,host uuid,organiser uuid) returns void language plpgsql as $$
declare
  action text:=c->>'action';initial_selection uuid;current_selection uuid;second_selection uuid;
  first_state jsonb;second_state jsonb;bookings_before jsonb;capacity_before jsonb;
  before_state jsonb;after_state jsonb;review_row jsonb;refusal text;guest_status text;expected_reviews int;
begin
  first_state:=pg_temp.guest_buddy_guest('state');second_state:=pg_temp.guest_buddy_guest('state',true);
  assert first_state is not null and second_state is not null,'Synthetic guest booking missing';
  assert not(first_state ? 'buddy'),'Booking alone started Buddy';
  bookings_before:=jsonb_build_array(first_state->'booking',second_state->'booking');
  capacity_before:=public.guest_charity_events('${rideId}')->0->'placesLeft';
  if coalesce((c->>'joined')::boolean,true) then
    perform pg_temp.guest_buddy_guest('join');
    initial_selection:=(pg_temp.guest_buddy_guest('state')->'buddy'->>'selection')::uuid;
    perform pg_temp.guest_buddy_assert(pg_temp.guest_buddy_guest('state')->'buddy',initial_selection);
  else initial_selection:='${staleSelection}';end if;
  if action<>'guestRideBuddyRequest' then
    perform pg_temp.guest_buddy_guest('request',false,jsonb_build_object('selection',initial_selection));
    perform pg_temp.guest_buddy_assert(pg_temp.guest_buddy_guest('state')->'buddy',initial_selection,'requested');
  end if;
  if (action='guestRideBuddyConfirm' and not coalesce((c->>'beforeOffer')::boolean,false))
    or action in ('guestRideBuddyCancel','guestRideBuddySelectionChange','guestRideBuddySlot') then
    perform pg_temp.guest_buddy_member(host,'offer');
    perform pg_temp.guest_buddy_assert(pg_temp.guest_buddy_guest('state')->'buddy',initial_selection,'offered');
  end if;
  if action in ('guestRideBuddyCancel','guestRideBuddySelectionChange') then
    perform pg_temp.guest_buddy_member(organiser,'confirm');
    perform pg_temp.guest_buddy_assert(pg_temp.guest_buddy_guest('state')->'buddy',initial_selection,'confirmed');
  end if;
  if coalesce((c->>'changedSelection')::boolean,false) then
    perform pg_temp.guest_buddy_guest('join',false,'{"displayName":"${updatedName}","people":1}');
    current_selection:=(pg_temp.guest_buddy_guest('state')->'buddy'->>'selection')::uuid;
    assert current_selection<>initial_selection,'RSVP edit retained the old consent generation';
    perform pg_temp.guest_buddy_assert(pg_temp.guest_buddy_guest('state')->'buddy',current_selection,'ended');
  end if;
  if action='guestRideBuddySlot' then
    perform pg_temp.guest_buddy_guest('join',true);
    second_selection:=(pg_temp.guest_buddy_guest('state',true)->'buddy'->>'selection')::uuid;
    perform pg_temp.guest_buddy_guest('request',true,jsonb_build_object('selection',second_selection));
    perform pg_temp.guest_buddy_assert(pg_temp.guest_buddy_guest('state',true)->'buddy',second_selection,'requested',true);
  end if;
  before_state:=pg_temp.guest_buddy_snapshot(host);
  -- Keep accepted setup outside this exception block, so a refusal can be checked for side effects.
  begin
    if action in ('guestRideBuddyRequest','guestRideBuddyRetry') then
      perform pg_temp.guest_buddy_guest('request',false,jsonb_build_object('selection',
        case when coalesce((c->>'staleSelection')::boolean,false) then '${staleSelection}'::uuid
          when coalesce((c->>'changedSelection')::boolean,false) then current_selection else initial_selection end,
        'consent',coalesce((c->>'consent')::boolean,true)));
    elsif action='guestRideBuddyOffer' then
      perform pg_temp.guest_buddy_member(actor,'offer',false,coalesce((c->>'consent')::boolean,true));
    elsif action='guestRideBuddyConfirm' then perform pg_temp.guest_buddy_member(actor,'confirm');
    elsif action='guestRideBuddyCancel' then perform pg_temp.guest_buddy_guest('cancel');
    elsif action='guestRideBuddySelectionChange' then
      perform pg_temp.guest_buddy_guest('join',false,'{"displayName":"${updatedName}","people":1}');
    elsif action='guestRideBuddySlot' then perform pg_temp.guest_buddy_member(actor,'offer',true);
    else raise exception 'Unknown Buddy parity action: %',action;
    end if;
  exception when sqlstate 'P0001' then refusal:=sqlerrm;
  end;
  after_state:=pg_temp.guest_buddy_snapshot(host);
  if refusal is not null then assert after_state=before_state,'Refused Buddy operation changed accepted state';
  elsif action in ('guestRideBuddyRequest','guestRideBuddyRetry') then
    perform pg_temp.guest_buddy_assert(after_state->'first',initial_selection,'requested');
    if action='guestRideBuddyRetry' then assert after_state=before_state,'Same request retry changed or duplicated an introduction';end if;
  elsif action='guestRideBuddyConfirm' then perform pg_temp.guest_buddy_assert(after_state->'first',initial_selection,'confirmed');
  elsif action='guestRideBuddyOffer' then perform pg_temp.guest_buddy_assert(after_state->'first',initial_selection,'offered');
  elsif action in ('guestRideBuddyCancel','guestRideBuddySelectionChange') then
    current_selection:=(after_state->'first'->>'selection')::uuid;
    perform pg_temp.guest_buddy_assert(after_state->'first',current_selection,'ended');
    if action='guestRideBuddySelectionChange' then assert current_selection<>initial_selection,'RSVP edit retained old consent';
    else perform pg_temp.guest_buddy_guest('cancel');end if;
    perform pg_temp.guest_buddy_guest('request',false,jsonb_build_object('selection',initial_selection));
    assert pg_temp.guest_buddy_snapshot(host)=after_state,'Terminal retry revived or changed the ended introduction';
  end if;
  for review_row in select value from jsonb_array_elements(after_state->'review') loop
    assert review_row->>'request' in ('${request}','${secondRequest}'),'Review returned an unrelated request';
    guest_status:=case when review_row->>'request'='${secondRequest}' then after_state->'second'->>'status' else after_state->'first'->>'status' end;
    assert review_row=jsonb_build_object('request',review_row->>'request','publication','${publication}',
      'status',guest_status,'displayName',case when review_row->>'request'='${secondRequest}' then '${secondName}' else '${firstName}' end,'people',2),
      'Member review differs from guest state or contains private/unapproved recognition fields';
  end loop;
  expected_reviews:=(after_state->'first'->>'request' is not null)::int+(after_state->'second'->>'request' is not null)::int;
  assert jsonb_array_length(after_state->'review')=expected_reviews,'Member review duplicated or lost an introduction';
  assert (select count(*) from jsonb_array_elements(jsonb_build_array(after_state->'first',after_state->'second')) b
    where b->>'status' in ('offered','confirmed'))<=1,'Host received more than one offered/confirmed slot';
  first_state:=pg_temp.guest_buddy_guest('state');second_state:=pg_temp.guest_buddy_guest('state',true);
  assert jsonb_build_array(first_state->'booking',second_state->'booking')=bookings_before,'Buddy changed guest bookings';
  assert public.guest_charity_events('${rideId}')->0->'placesLeft' is not distinct from capacity_before,'Buddy changed event capacity';
  assert first_state::text not like '%Private%','Guest pass disclosed private booking fields';
  if refusal is not null then raise exception '%',refusal;end if;
end $$;
grant execute on function pg_temp.guest_buddy_guest(text,boolean,jsonb),pg_temp.guest_buddy_member(uuid,text,boolean,boolean),
  pg_temp.guest_buddy_assert(jsonb,uuid,text,boolean),pg_temp.guest_buddy_snapshot(uuid),
  pg_temp.guest_ride_buddy_case(jsonb,uuid,uuid,uuid) to authenticated,service_role;
`;
