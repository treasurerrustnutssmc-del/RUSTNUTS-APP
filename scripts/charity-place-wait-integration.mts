/** Paired-checkout proof: actual website transport -> site-api -> local PostgreSQL RPCs.
 * No network, hosted keys, browser control or real people. Run against a fresh synthetic database.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { handleSiteApi, type SiteApiDeps } from '../supabase/functions/_shared/siteApi';
import { readDecision, readWaitQueue } from '../supabase/functions/_shared/charityPlaceWait';

const database = process.argv[2] ?? '';
assert.match(database, /^charity_place_wait_[a-z0-9_]+$/, 'Use an isolated charity_place_wait_* database');
assert.ok(process.argv[3], 'Supply the paired website checkout');
const websiteRoot = resolve(process.argv[3]);
const host = process.env.PGHOST || '127.0.0.1';
assert.ok(['127.0.0.1', 'localhost', '::1'].includes(host) || (host.startsWith('/') && !host.includes(',')), 'Local PostgreSQL only');
const env: typeof process.env = { ...process.env, PGCLIENTENCODING: 'UTF8' };
delete env.PGSERVICE;
delete env.PGHOSTADDR;
const psql = process.env.PSQL || 'psql';
const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', process.env.PGPORT || '54329', '-U', 'postgres', '-d', database];
const q = (s: string) => "'" + s.replace(/'/g, "''") + "'";
const hash = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');
function sql(command: string): string {
  const result = spawnSync(psql, args, { input: command, encoding: 'utf8', env, windowsHide: true, timeout: 15_000 });
  if (result.error || result.status !== 0) {
    // Never print the SQL, generated bearer or submitted body.
    const message = result.stderr?.match(/ERROR:\s+([^\r\n]+)/)?.[1] ?? 'Local PostgreSQL command failed';
    throw new Error(message);
  }
  return result.stdout.trim();
}
const query = (command: string): unknown => JSON.parse(sql(command));
const empty = () => query("select jsonb_build_array((select count(*) from auth.users),(select count(*) from public.rides))");
assert.deepEqual(empty(), [0, 0], 'Use a fresh synthetic fixture database');
// A source-only export can carry the verified base separately. The hashes below identify the overlaid files.
function revision(cwd: string, exportBase?: string) {
  if (exportBase !== undefined) {
    assert.match(exportBase, /^[a-f0-9]{40}$/, 'Supply the full base revision for a source export');
    return exportBase;
  }
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', windowsHide: true }).trim();
}
const appRevision = revision(process.cwd(), process.env.TEST_APP_BASE_REVISION);
const websiteRevision = revision(websiteRoot, process.env.TEST_WEBSITE_BASE_REVISION);

// Named arguments exercise the deployed signatures and role grants. No table adapter substitutes for an RPC.
const signatures: Record<string, Record<string, string>> = {
  guest_charity_place_wait_context: { p_ride: 'uuid', p_token_hash: 'text', p_mode: 'text' },
  join_guest_charity_place_wait: { p_ride: 'uuid', p_request: 'uuid', p_token_hash: 'text', p_intent: 'jsonb' },
  withdraw_guest_charity_place_wait: { p_ride: 'uuid', p_request: 'uuid', p_token_hash: 'text', p_version: 'integer', p_operation: 'uuid' },
  guest_charity_pass_state_v2: { p_ride: 'uuid', p_token_hash: 'text' },
  guest_event_pass_state: { p_ride: 'uuid', p_token_hash: 'text' },
  book_guest_event_pass: { p_ride: 'uuid', p_request: 'uuid', p_token_hash: 'text', p_signup: 'jsonb' },
  charity_place_wait_queue: { p_ride: 'uuid', p_cursor: 'jsonb', p_confirmed_cursor: 'jsonb', p_check: 'uuid' },
  promote_charity_place_wait: { p_ride: 'uuid', p_request: 'uuid', p_version: 'integer', p_operation: 'uuid' },
};
function rpc(name: string, values: Record<string, unknown>, actor?: string) {
  const signature = signatures[name];
  assert.ok(signature, 'Unexpected fixture RPC');
  assert.deepEqual(Object.keys(values).sort(), Object.keys(signature).sort(), 'RPC argument contract');
  const call = Object.entries(values).map(([key, value]) => {
    const type = signature[key];
    return `${key} => ${value === null ? 'null' : q(type === 'jsonb' ? JSON.stringify(value) : String(value))}::${type}`;
  }).join(',');
  try {
    const data = query(`begin; set local role ${actor ? 'authenticated' : 'service_role'}; ${actor ? `set local request.jwt.claim.sub=${q(actor)};` : ''}
      select coalesce(to_jsonb(public.${name}(${call})), 'null'::jsonb); commit;`);
    return { data, error: null };
  } catch (error) {
    return { data: null, error: { message: error instanceof Error ? error.message : 'Fixture RPC failed' } };
  }
}
const unreachable = async (): Promise<never> => { throw new Error('Unexpected website service'); };
const deps: SiteApiDeps = {
  guestPass: { hash: async token => hash(token), rpc: async (name, values) => rpc(name, values) },
  listSponsors: unreachable, listRides: unreachable, signLogo: unreachable, enquire: unreachable,
  listCharityRides: unreachable, listParticipationEvents: unreachable, websiteSignup: unreachable,
  listDocuments: unreachable, listNews: unreachable, countVisit: unreachable, listPhotos: unreachable, signPhoto: unreachable,
};
const origin = 'https://treasurerrustnutssmc-del.github.io';
const calls: { path: string; digest: string; status: number }[] = [];
let loseReply: string | null = null;
const fetchLocal: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const path = url.pathname.slice('/functions/v1/site-api'.length);
  assert.equal(url.pathname, '/functions/v1/site-api' + path);
  assert.ok(path.startsWith('/guest-pass/'));
  assert.equal(init?.method, 'POST');
  assert.equal(init?.cache, 'no-store');
  assert.equal(init?.credentials, 'omit');
  assert.equal(init?.referrerPolicy, 'no-referrer');
  assert.equal(init?.redirect, 'error');
  assert.equal(typeof init?.body, 'string');
  const raw = init.body as string;
  const reply = await handleSiteApi({ path, method: 'POST', origin, body: JSON.parse(raw) }, deps);
  assert.equal(reply.headers['cache-control'], 'no-store');
  assert.equal(reply.headers['access-control-allow-origin'], origin);
  calls.push({ path, digest: hash(raw), status: reply.status });
  if (loseReply === path && reply.status === 200) { loseReply = null; throw new Error('Synthetic lost acknowledgement'); }
  return Response.json(reply.body, { status: reply.status, headers: reply.headers });
};
const website = await import(pathToFileURL(join(websiteRoot, 'app/guest-pass.js')).href);
const manager = randomUUID(), member = randomUUID(), rides: string[] = [];
const addresses = { join: 'paired-a-' + manager + '@example.invalid', withdraw: 'paired-b-' + manager + '@example.invalid',
  helper: 'paired-helper-' + manager + '@example.invalid' };
const ownedIntakes = 'email_digest in (' + Object.values(addresses).map(value => q(hash(value))).join(',') + ')';
const checks: string[] = [];
const pass = (name: string) => { checks.push(name); console.log('PASS ' + name); };
const party = (email: string) => ({ name: 'Synthetic visitor', email, phone: '', riding: true, pillion: true,
  guests: 0, guestNames: '', job: '', notes: '' });
function makeRide(allDay = false) {
  const ride = randomUUID(); rides.push(ride);
  sql(`insert into public.rides(id,source,title,website,category,starts_at,all_day) values(${q(ride)},'app','Synthetic paired journey',true,'west',
    ${allDay ? "((now() at time zone 'Australia/Melbourne')::date+8)::timestamp at time zone 'Australia/Melbourne'" : "now()+interval '7 days'"},${allDay});
    insert into public.charity_rides(ride_id,cause,jobs,places,website) values(${q(ride)},'Synthetic cause',array['BBQ'],1,true);
    set request.jwt.claim.sub=${q(member)}; set role authenticated;
    select public.sign_up_charity(${q(ride)},true,false,0,'',null,''); reset role;`);
  return ride;
}
function cap(ride: string, places: number) { sql(`update public.charity_rides set places=${places} where ride_id=${q(ride)}`); }
function queue(ride: string, check: string | null = null) {
  const result = rpc('charity_place_wait_queue', { p_ride: ride, p_cursor: null, p_confirmed_cursor: null, p_check: check }, manager);
  assert.equal(result.error, null);
  const page = readWaitQueue(result.data, { cursor: null, confirmedCursor: null, check });
  assert.ok(page, 'Strict queue projection');
  return page;
}
function promote(ride: string, request: string, operation = randomUUID()) {
  const result = rpc('promote_charity_place_wait', { p_ride: ride, p_request: request, p_version: 1, p_operation: operation }, manager);
  assert.equal(result.error, null);
  const decision = readDecision(result.data, { requestId: request, operationId: operation, kind: 'promote' });
  assert.ok(decision, 'Strict promotion receipt');
  return decision;
}
function count(ride: string) {
  return query(`select jsonb_build_array((select count(*) from public.charity_signups where ride_id=${q(ride)}),
    (select count(*) from public.website_signups where ride_id=${q(ride)}),
    (select coalesce(sum(riding::integer+pillion::integer+guests),0) from
      (select riding,pillion,guests from public.charity_signups where ride_id=${q(ride)} union all
       select riding,pillion,guests from public.website_signups where ride_id=${q(ride)}) all_bookings))`);
}

try {
  sql(`insert into auth.users(id) values(${q(manager)}),(${q(member)});
    insert into public.members(id,chapter_id,full_name,status,approval)
    select x,id,'Synthetic participant','full','approved' from public.chapters cross join unnest(array[${q(manager)}::uuid,${q(member)}::uuid]) x where slug='west';
    insert into public.positions(member_id,chapter_id,role,started_on) select ${q(manager)},id,'ride_committee',current_date-2 from public.chapters where slug='west';`);
  const ride = makeRide();
  const pending = website.createWaitPass(ride, fetchLocal);
  assert.ok(await pending.beginWait('new'));
  loseReply = '/guest-pass/wait';
  await assert.rejects(pending.submitWait(party(addresses.join), true));
  assert.equal(pending.pendingWait, 'wait');
  await pending.retryWait();
  const joins = calls.filter(c => c.path === '/guest-pass/wait');
  assert.equal(joins.length, 2); assert.equal(joins[0].digest, joins[1].digest);
  assert.deepEqual(count(ride), [1, 0, 1]);
  let remembered: unknown;
  assert.equal(pending.remember({ save(value: unknown) { remembered = value; return true; } }), true);
  assert.deepEqual(Object.keys(remembered as object).sort(), ['expiresAt', 'reference', 'rideId', 'token', 'version']);
  const restored = website.restorePass(remembered, fetchLocal);
  const waiting = await restored.stateV2();
  assert.equal(waiting.kind, 'waitingPass'); assert.equal(waiting.wait.state, 'waiting');
  assert.equal(Object.hasOwn(waiting, 'pass'), false);
  const request = queue(ride)!.items[0].request.id;
  const decision = randomUUID();
  assert.equal(promote(ride, request, decision)!.outcome, 'full');
  cap(ride, 3);
  assert.equal(promote(ride, request, decision)!.outcome, 'full');
  assert.deepEqual(count(ride), [1, 0, 1]);
  assert.equal(promote(ride, request)!.outcome, 'promoted');
  const booked = await restored.stateV2();
  assert.equal(booked.kind, 'booking'); assert.equal(booked.pass.status, 'reserved');
  assert.equal(booked.pass.bikePlaces, 2); assert.equal(booked.wait.state, 'promoted');
  assert.equal(queue(ride, request)!.check.state, 'present');
  assert.deepEqual(count(ride), [1, 1, 3]);
  assert.equal((await restored.state()).status, 'reserved');
  pass('website exact lost-join retry, private recovery, full decision replay and deliberate whole-party promotion');

  sql(`delete from public.website_signups where ride_id=${q(ride)}`);
  assert.equal((await restored.stateV2()).pass.status, 'removed');
  assert.deepEqual(query(`select jsonb_build_array(count(*),bool_and(ever_booked)) from private.guest_event_passes where ride_id=${q(ride)}`), [1, true]);
  assert.equal(queue(ride, request)!.check.state, 'absent');
  pass('removed promoted booking retains ever-booked pass history without current booking proof');

  cap(ride, 1);
  const withdrawal = website.createWaitPass(ride, fetchLocal);
  assert.ok(await withdrawal.beginWait('new'));
  await withdrawal.submitWait(party(addresses.withdraw), true);
  await withdrawal.stateV2();
  loseReply = '/guest-pass/wait-withdraw';
  await assert.rejects(withdrawal.withdrawWait());
  assert.equal(withdrawal.pendingWait, 'wait-withdraw');
  await withdrawal.retryWait();
  const withdrawals = calls.filter(c => c.path === '/guest-pass/wait-withdraw');
  assert.equal(withdrawals.length, 2); assert.equal(withdrawals[0].digest, withdrawals[1].digest);
  assert.equal((await withdrawal.stateV2()).wait.state, 'withdrawn');
  assert.deepEqual(count(ride), [1, 0, 1]);
  pass('website withdrawal retries its exact command after committed lost acknowledgement');

  const helperRide = makeRide(true);
  const helper = website.createPass(helperRide, { ...party(addresses.helper), riding: false, pillion: false, job: 'BBQ', notes: 'Original helper note' }, fetchLocal);
  await helper.book();
  assert.equal((await helper.stateV2()).pass.helperJob, 'BBQ');
  const before = query(`select jsonb_build_object('id',id,'email',email,'job',job,'notes',notes,'created',created_at) from public.website_signups where ride_id=${q(helperRide)}`);
  assert.ok(await helper.beginWait('helper'));
  await helper.submitWait({ riding: true, pillion: false, guests: 1 }, true);
  assert.equal((await helper.stateV2()).kind, 'booking');
  const helperRequest = queue(helperRide)!.items[0].request.id;
  cap(helperRide, 3);
  assert.equal(promote(helperRide, helperRequest)!.outcome, 'promoted');
  const after = query(`select jsonb_build_object('id',id,'email',email,'job',job,'notes',notes,'created',created_at) from public.website_signups where ride_id=${q(helperRide)}`);
  assert.deepEqual(after, before);
  assert.equal((await helper.stateV2()).pass.bikePlaces, 2);
  assert.deepEqual(count(helperRide), [1, 1, 3]);
  pass('all-day event ordinary helper upgrade preserves its original signup and job');
} finally {
  if (rides.length) sql(`delete from public.rides where id in (${rides.map(q).join(',')})`);
  sql(`delete from auth.users where id in (${q(manager)},${q(member)})`);
  // Intake evidence outlives the ride. Clean up only the addresses unique to this run.
  sql(`delete from private.charity_wait_intakes where ${ownedIntakes}`);
  assert.equal(sql(`select count(*) from private.charity_wait_intakes where ${ownedIntakes}`), '0', 'Admission fixture cleanup');
  assert.equal(sql(`select count(*) from auth.users where id in (${q(manager)},${q(member)})`), '0', 'Member fixture cleanup');
  if (rides.length) assert.equal(sql(`select count(*) from public.rides where id in (${rides.map(q).join(',')})`), '0', 'Ride fixture cleanup');
}
const files = [
  ['website', 'app/guest-pass.js'], ['website', 'app/guest-pass-recovery.js'], ['website', 'app/site-api.js'],
  ['app', 'supabase/functions/_shared/siteApi.ts'], ['app', 'supabase/functions/_shared/guestPassEndpoint.ts'],
  ['app', 'supabase/functions/_shared/charityPlaceWait.ts'], ['app', 'supabase/migrations/20271101320000_charity_place_waitlist.sql'],
];
console.log(JSON.stringify({ checks: checks.length, app: appRevision, website: websiteRevision,
  sourceHashes: Object.fromEntries(files.map(([project, file]) => [project + '/' + file, hash(readFileSync(join(project === 'app' ? process.cwd() : websiteRoot, file)))])),
  coverage: 'Local PostgreSQL roles/RPCs and actual website transport through site-api; no HTTP hosting, browser layout or installed device coverage.' }));
