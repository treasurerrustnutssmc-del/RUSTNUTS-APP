import assert from 'node:assert/strict';
import test from 'node:test';
import { afterRideFor } from '../domain/afterRide';
import { melbourneDate } from '../domain/rides';
import { buildDemoData } from './demoData';
import { demoPastRides } from './chat/demoChatData';
import { myRideJobsDemoContext } from './myRideJobsDemoContext';
import { myRideJobsSelectedContext } from './myRideJobsSelected';
import { readMyRideJobsDemo } from './myRideJobsDemo';
import { createRideJobsDemo } from './rideJobsDemo';

const now = new Date('2026-12-03T02:00:00Z');
const data = buildDemoData(now);
const me = data.members.find(member => member.id === 'm-rusty')!;
const ctx = { me, data };
const rideId = 'r-past-1';

test('actual Lorne album fixture resolves locally without inventing facts or changing the main calendar', () => {
  assert.equal(data.rides.some(ride => ride.id === rideId), false, 'reproduces gallery/calendar source mismatch');
  const selected = myRideJobsDemoContext(ctx, now);
  assert.deepEqual(selected.data.rides.find(ride => ride.id === rideId), demoPastRides(now)[0]);
  assert.equal(afterRideFor(me, rideId, selected.data, melbourneDate(now.toISOString()))?.ride.title, 'Run to Lorne');
  assert.equal(afterRideFor(me, 'r-brag-3', selected.data, melbourneDate(now.toISOString()))?.ride.title, 'High Country run');
  assert.equal(data.rides.some(ride => ride.id === rideId), false);
  assert.equal(selected.me, me); assert.equal(selected.data.members, data.members);
});

test('canonical ride overrides its fallback fixture and arbitrary missing IDs remain missing', () => {
  const canonical = { ...demoPastRides(now)[0], title: 'Changed Lorne record', cancelledAt: now.toISOString() };
  const selected = myRideJobsDemoContext({ ...ctx, data: { ...data, rides: [...data.rides, canonical] } }, now);
  assert.deepEqual(selected.data.rides.filter(ride => ride.id === rideId), [canonical]);
  assert.equal(afterRideFor(me, rideId, selected.data, melbourneDate(now.toISOString())), null);
  assert.throws(() => myRideJobsSelectedContext(selected, 'made-up-id', null));
});

test('actual Lorne manager job reaches personal feed, existing checklist and completion using one store', () => {
  const expanded = myRideJobsDemoContext(ctx, now);
  const selected = myRideJobsSelectedContext(expanded, rideId, expanded.data.rides.find(ride => ride.id === rideId)!);
  const store = createRideJobsDemo(() => now.toISOString());
  const id = '77000000-0000-0000-0000-000000000091';
  store.save(selected, rideId, id, 0, { description: 'Return the cups from Lorne', assigneeId: me.id, dueOn: null, state: 'open' });
  const feed = readMyRideJobsDemo(store, ctx, {}, now);
  assert.equal(feed.items[0].rideId, rideId); assert.equal(feed.items[0].rideTitle, demoPastRides(now)[0].title);
  const job = store.list(selected, rideId)[0];
  store.complete(selected, rideId, job.id, job.version);
  assert.deepEqual(readMyRideJobsDemo(store, ctx, {}, now).items, []);
  assert.equal(store.list(selected, rideId)[0].state, 'done');
});

test('historical fixture never restores denied member authority or exposes another member’s job', () => {
  const expanded = myRideJobsDemoContext(ctx, now);
  const store = createRideJobsDemo(() => now.toISOString());
  const id = '77000000-0000-0000-0000-000000000092';
  store.save(expanded, rideId, id, 0, { description: 'Private assignment', assigneeId: me.id, dueOn: null, state: 'open' });
  const other = data.members.find(member => member.id === 'm-spanner')!;
  assert.deepEqual(readMyRideJobsDemo(store, { ...ctx, me: other }, {}, now).items, []);
  for (const change of [{ approval: 'suspended' as const }, { status: 'family' as const }]) {
    const denied = { ...ctx, data: { ...data, members: data.members.map(member => member.id === me.id ? { ...member, ...change } : member) } };
    const historical = myRideJobsDemoContext(denied, now);
    assert.throws(() => myRideJobsSelectedContext(historical, rideId, historical.data.rides.find(ride => ride.id === rideId)!));
    assert.throws(() => readMyRideJobsDemo(store, denied, {}, now));
  }
});
