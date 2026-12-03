import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { buildDemoData } from './demoData';
import { createMyRideJobsAuthority } from './myRideJobsLive';
import { loadAfterRideSnapshot } from './afterRideSource';

const req = createRequire(import.meta.url);
const now = new Date('2026-12-03T02:00:00Z');
function substitute(name: string, exports: unknown) {
  const id = req.resolve(name);
  req.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}
substitute('./reviewMode', { demoSession: { now: () => now } });
substitute('./config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'synthetic' });
substitute('./supabase', { supabase: () => { throw new Error('Demo must never contact Supabase'); } });
const { createMyRideJobsSelectedSource } = req('./myRideJobsSelectedData') as typeof import('./myRideJobsSelectedData');
const { loadMyRideJobs } = req('./myRideJobs') as typeof import('./myRideJobs');
const { createAfterRideSource } = req('./afterRideData') as typeof import('./afterRideData');
const data = buildDemoData(now);
const me = data.members.find(member => member.id === 'm-rusty')!;
const ctx = { me, data };

test('real demo adapters carry Lorne album through hub, checklist, personal feed and completion', async () => {
  assert.equal(data.rides.some(ride => ride.id === 'r-past-1'), false);
  const authority = createMyRideJobsAuthority(); authority.update(me.id, 'approved', 'demo');
  const source = createMyRideJobsSelectedSource(true, me.id, 'r-past-1', authority.capture);
  const selected = await source.context(ctx);
  assert.equal(selected.data.rides[0].title, 'Run to Lorne');
  const id = '77000000-0000-0000-0000-000000000093';
  await source.save(selected, id, 0, { description: 'Collect the Lorne cups', assigneeId: me.id, dueOn: null, state: 'open' });
  const feed = await loadMyRideJobs(true, ctx, {}, authority.capture());
  assert.equal(feed.items[0].id, id); assert.equal(feed.items[0].rideTitle, 'Run to Lorne');
  const hub = await loadAfterRideSnapshot(createAfterRideSource(true, me.id, 'r-past-1', authority.capture), ctx, 'r-past-1', '2026-12-03', authority.capture());
  assert.equal(hub.model.ride.title, 'Run to Lorne'); assert.equal(hub.jobs[0].id, id);
  const job = (await source.list(selected))[0];
  await source.complete(selected, job.id, job.version);
  assert.deepEqual((await loadMyRideJobs(true, ctx, {}, authority.capture())).items, []);
  assert.equal((await source.list(selected))[0].state, 'done');
});

test('real selected demo source and hub reject wrong owners, denied authority and a late account switch', async () => {
  const authority = createMyRideJobsAuthority(); authority.update(me.id, 'approved', 'demo');
  const source = createMyRideJobsSelectedSource(true, me.id, 'r-past-1', authority.capture);
  await assert.rejects(source.context({ ...ctx, me: data.members.find(member => member.id === 'm-spanner')! }), /account changed/);
  await assert.rejects(source.context({ ...ctx, data: { ...data, members: data.members.map(member => member.id === me.id ? { ...member, approval: 'suspended' as const } : member) } }));
  const current = authority.capture();
  const pending = loadAfterRideSnapshot(createAfterRideSource(true, me.id, 'r-past-1', () => current), ctx, 'r-past-1', '2026-12-03', current);
  authority.update('m-spanner', 'approved', 'demo');
  await assert.rejects(pending);
  await assert.rejects(loadMyRideJobs(true, ctx, {}, current), /account changed/);
});
