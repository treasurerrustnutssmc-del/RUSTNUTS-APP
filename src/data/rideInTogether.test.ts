import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { club, member, ride } from '../domain/stage4.testkit';
import type { RideInContext, RideInOffer } from '../domain/rideInTogether';
import type { Database } from './database.types';
import { createRideInData } from './rideInTogetherData';

const start = new Date('2026-11-07T06:00:00Z');
const departure = '2026-11-07T09:00:00.000Z';
const requests = [1, 2, 3, 4].map(n => '326d4d74-64e9-46b4-b13c-' + String(n).padStart(12, '0'));
const run = ride('r-west');
const ctx: RideInContext = { me: member('host'), ride: run, data: club() };
const guest = { ...ctx, me: member('guest') };
const other = { ...ctx, me: member('other') };
const secondRide = { ...ctx, ride: ctx.data.rides[1] };

function demo() {
  let session = start;
  let clock = start;
  const data = createRideInData({
    session: () => session, clock: () => clock,
    client: () => { throw new Error('Demo reached the live club.'); },
  });
  return { ...data, newSession() { session = new Date(start); }, advance(date: string) { clock = new Date(date); } };
}

test('a demo host and guest can arrange a ride, leave and call it off without altering club records', async () => {
  const api = demo();
  const original = structuredClone(ctx.data);
  const id = await api.offerRideIn(true, ctx, requests[0], '  Station \t', departure);
  assert.equal(id, requests[0]);
  await Promise.all([api.setRideInJoined(true, guest, id, true), api.setRideInJoined(true, guest, id, true)]);
  assert.deepEqual(await api.listRideIns(true, guest), [{ id, hostId: 'host', place: 'Station', departsAt: departure, cancelledAt: null, guests: ['guest'] }]);
  await assert.rejects(api.setRideInJoined(true, ctx, id, true));
  await assert.rejects(api.cancelRideIn(true, guest, id));
  await api.setRideInJoined(true, guest, id, false);
  await api.setRideInJoined(true, guest, id, false);
  await api.setRideInJoined(true, guest, id, true);
  await api.cancelRideIn(true, ctx, id);
  await api.cancelRideIn(true, ctx, id);
  for (const person of [ctx, guest]) assert.ok((await api.listRideIns(true, person))[0].cancelledAt);
  assert.deepEqual(await api.listRideIns(true, other), []);
  await assert.rejects(api.setRideInJoined(true, other, id, true));
  await api.setRideInJoined(true, guest, id, true); // Retry a previously successful join.
  await api.setRideInJoined(true, guest, id, false);
  assert.deepEqual(await api.listRideIns(true, guest), []);
  assert.deepEqual(ctx.data, original);
});

test('demo retries preserve the original offer, one future offer per host and ride, sessions reset', async () => {
  const api = demo();
  const create = (request: string, place = 'Servo') => api.offerRideIn(true, ctx, request, place, departure);
  const [a, b] = await Promise.all([create(requests[0]), create(requests[0], ' Servo ')]);
  assert.equal(a, b);
  assert.equal(await create(requests[0].toUpperCase()), a);
  await assert.rejects(create(requests[0], 'Library'));
  await assert.rejects(create(requests[1]));
  await assert.rejects(api.offerRideIn(true, other, requests[0], 'Servo', departure));
  await assert.rejects(api.offerRideIn(true, secondRide, requests[0], 'Servo', departure));
  await assert.rejects(api.setRideInJoined(true, secondRide, a, true));
  assert.deepEqual(await api.listRideIns(true, secondRide), []);
  await api.cancelRideIn(true, ctx, a);
  const c = await create(requests[1]);
  assert.equal(await create(requests[0]), a);
  assert.notEqual(c, a);
  api.newSession();
  assert.deepEqual(await api.listRideIns(true, ctx), []);
});

test('demo rejects unavailable rides and ineligible viewers and enforces time at every tap', async () => {
  const api = demo();
  await assert.rejects(api.offerRideIn(true, ctx, requests[0], ' ', departure));
  await assert.rejects(api.offerRideIn(true, ctx, requests[0], 'Station', run.startsAt));
  const id = await api.offerRideIn(true, ctx, requests[0], 'Station', departure);
  for (const me of [null, member('guest', { status: 'family' }), member('guest', { approval: 'suspended' })]) {
    await assert.rejects(api.listRideIns(true, { ...ctx, me }));
    await assert.rejects(api.setRideInJoined(true, { ...ctx, me }, id, true));
  }
  const cancelled = { ...ctx, data: club({ rides: [{ ...run, cancelledAt: start.toISOString() }] }) };
  await assert.rejects(api.setRideInJoined(true, { ...cancelled, me: guest.me }, id, true));
  api.advance(departure);
  await assert.rejects(api.setRideInJoined(true, guest, id, true));
  assert.equal((await api.listRideIns(true, other))[0].id, id);
  assert.equal(await api.offerRideIn(true, ctx, requests[0], 'Station', departure), id);
  assert.equal(await api.offerRideIn(true, ctx, requests[1], 'Hall', '2026-11-07T10:00:00Z'), requests[1]);
});

test('a member can join more than one offer and deep links cannot change a different ride’s offer in demo', async () => {
  const api = demo();
  const first = await api.offerRideIn(true, ctx, requests[0], 'Station', departure);
  const second = await api.offerRideIn(true, other, requests[1], 'Library', departure);
  await api.setRideInJoined(true, guest, first, true);
  await api.setRideInJoined(true, guest, second, true);
  const missing = { message: 'No such ride or ride-in.' };
  await assert.rejects(api.cancelRideIn(true, secondRide, first), missing);
  await assert.rejects(api.setRideInJoined(true, { ...secondRide, me: guest.me }, first, false), missing);
  assert.ok((await api.listRideIns(true, guest)).every(offer => offer.guests.includes('guest')));
});

test('only the host sees all guest IDs; an unassociated caller cannot identify a cancelled offer by writing', async () => {
  const api = demo();
  const bystander = { ...ctx, me: member('bystander') };
  const id = await api.offerRideIn(true, ctx, requests[0], 'Station', departure);
  await api.setRideInJoined(true, guest, id, true);
  await api.setRideInJoined(true, other, id, true);
  for (const cancelled of [false, true]) {
    if (cancelled) await api.cancelRideIn(true, ctx, id);
    assert.deepEqual((await api.listRideIns(true, ctx))[0].guests, ['guest', 'other']);
    assert.deepEqual((await api.listRideIns(true, guest))[0].guests, ['guest']);
    assert.deepEqual((await api.listRideIns(true, other))[0].guests, ['other']);
    const available = await api.listRideIns(true, bystander);
    if (cancelled) assert.deepEqual(available, []);
    else assert.deepEqual(available[0].guests, []);
  }
  for (const inaccessible of [id, requests[1]]) {
    const missing = { message: 'No such ride or ride-in.' };
    await assert.rejects(api.setRideInJoined(true, bystander, inaccessible, true), missing);
    await assert.rejects(api.setRideInJoined(true, bystander, inaccessible, false), missing);
    await assert.rejects(api.cancelRideIn(true, bystander, inaccessible), missing);
  }
  await api.setRideInJoined(true, guest, id, false);
  await assert.rejects(api.setRideInJoined(true, guest, id, false), { message: 'No such ride or ride-in.' });
});

test('live calls use typed ride-in RPCs, preserve member-facing refusals and never touch the demo', async () => {
  const calls: unknown[] = [];
  const row: RideInOffer = { id: requests[0], hostId: 'host', place: 'Station', departsAt: departure, cancelledAt: null, guests: [] };
  let error: { code: string; message: string } | null = null;
  const client = { rpc: async (name: string, args: unknown) => {
    calls.push([name, args]);
    return { data: name === 'list_ride_ins' ? [row] : name === 'offer_ride_in' ? row.id : null, error };
  } };
  const api = createRideInData({
    client: () => client as unknown as SupabaseClient<Database>, clock: () => start,
    session: () => { throw new Error('Live call reached the demo.'); },
  });
  assert.deepEqual(await api.listRideIns(false, ctx), [row]);
  assert.equal(await api.offerRideIn(false, ctx, row.id, 'Station', departure), row.id);
  await api.setRideInJoined(false, guest, row.id, true);
  await api.setRideInJoined(false, guest, row.id, false);
  await api.cancelRideIn(false, ctx, row.id);
  assert.deepEqual(calls, [
    ['list_ride_ins', { p_ride: run.id }],
    ['offer_ride_in', { p_ride: run.id, p_request: row.id, p_place: 'Station', p_departs_at: departure }],
    ['set_ride_in_joined', { p_ride: run.id, p_offer: row.id, p_joined: true }],
    ['set_ride_in_joined', { p_ride: run.id, p_offer: row.id, p_joined: false }],
    ['cancel_ride_in', { p_ride: run.id, p_offer: row.id }],
  ]);
  error = { code: 'P0001', message: 'That meet-up has already left.' };
  await assert.rejects(api.setRideInJoined(false, guest, row.id, true), /already left/);
  error = { code: 'PGRST202', message: 'Schema cache details' };
  await assert.rejects(api.listRideIns(false, ctx), /isn’t available yet/);
});
