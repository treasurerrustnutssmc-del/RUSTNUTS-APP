// Standalone synthetic PostgreSQL integration test. Every blocked case identifies
// its actual blocking backend before allowing either transaction to finish.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { canonicalHubBedWaitlistJoin, type HubBedWaitlistJoin, type HubBedWaitlistAction } from '../domain/hubBedWaitlist';
import { hubBedWaitlistOwnFromJson, hubBedWaitlistPageFromJson, hubBedWaitlistRequestFromJson,
  hubBedWaitlistReceiptFromJson, hubBedWaitlistOperationFromJson } from './hubBedWaitlistApi';

const database = process.argv[2];
if (!/^hub_bed_waitlist_[a-z0-9_]+$/.test(database ?? '')) throw Error('Use an isolated hub_bed_waitlist_* test database.');
const host = process.env.PGHOST || '127.0.0.1';
if (!['127.0.0.1', 'localhost', '::1'].includes(host) && !(host.startsWith('/') && !host.includes(','))) throw Error('Local loopback or Unix socket only.');
const psql = process.env.PSQL || 'psql';
// Never allow libpq service, host-address or multi-host overrides to redirect an isolated test.
const env: NodeJS.ProcessEnv = { ...process.env, PGCLIENTENCODING: 'UTF8' };
delete env.PGSERVICE; delete env.PGHOSTADDR;
const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', process.env.PGPORT || '54329', '-U', 'postgres', '-d', database];
const dbArgs = (db: string) => [...args.slice(0, -1), db];
const sql = (command: string, db = database) => execFileSync(psql, dbArgs(db), {
  input: command, encoding: 'utf8', windowsHide: true, env, timeout: 60_000, maxBuffer: 8 * 1024 * 1024,
}).trim();
const q = (s: string) => "'" + s.replace(/'/g, "''") + "'";
const json = (v: unknown) => q(JSON.stringify(v)) + '::jsonb';
const as = (id: string) => 'reset role;set request.jwt.claim.sub=' + q(id) + ';set role authenticated;';
const ids: string[] = [], rides: string[] = [];
const clients: ReturnType<typeof spawn>[] = [];
const trace = 'bed_' + randomUUID().slice(0, 8);
const tryFunction = `create function pg_temp.try_call(cmd text) returns jsonb language plpgsql as $f$
  declare v jsonb; context_text text; begin execute cmd into v; return jsonb_build_object('ok',v);
  exception when deadlock_detected then
    get stacked diagnostics context_text=pg_exception_context;
    return jsonb_build_object('error',sqlerrm,'code',sqlstate,'context',context_text);
  when others then return jsonb_build_object('error',sqlerrm,'code',sqlstate); end $f$`;

function session(db = database) {
  const child = spawn(psql, dbArgs(db), { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env });
  clients.push(child);
  let stdout = '', stderr = '';
  let waiting: { marker: string; resolve: (value: string) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> } | undefined;
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    stdout += chunk;
    if (!waiting || !stdout.includes(waiting.marker)) return;
    const { resolve, marker, timer } = waiting;
    waiting = undefined; clearTimeout(timer);
    const at = stdout.indexOf(marker), value = stdout.slice(0, at).trim();
    stdout = stdout.slice(at + marker.length).trimStart();
    resolve(value);
  });
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.on('exit', code => {
    if (waiting) { clearTimeout(waiting.timer); waiting.reject(Error(`psql ${code}: ${stderr}`)); waiting = undefined; }
  });
  return { query(command: string) { return new Promise<string>((resolve, reject) => {
    assert.equal(waiting, undefined);
    const marker = 'done_' + randomUUID();
    waiting = { marker, resolve, reject, timer: setTimeout(() => { child.kill(); reject(Error('psql timed out: ' + stderr)); }, 20_000) };
    child.stdin.write(command + ";select '" + marker + "';\n");
  }); } };
}
type Session = ReturnType<typeof session>;
type Attempt = { error?: string; code?: string; context?: string; ok?: unknown };
const tryCall = async (s: Session, command: string): Promise<Attempt> => JSON.parse(await s.query('select pg_temp.try_call(' + q(command) + ')'));
const pass = (label: string) => console.log('PASS ' + label);
const expectError = (v: Attempt, code: string, error: string) => assert.deepEqual(v, { code, error });
function person(manager = false, acting = false) {
  const id = randomUUID(); ids.push(id);
  sql(`insert into auth.users(id,email,email_confirmed_at) values('${id}','${id}@example.invalid',now());
    insert into public.members(id,chapter_id,full_name,status,approval) select '${id}',id,'Synthetic bed racer','full','approved'
      from public.chapters where slug='west';` + (manager ? `insert into public.positions(member_id,chapter_id,role,acting_until,acting_why)
        select '${id}',id,'ride_committee',${acting ? "private.club_date()+1,'Synthetic cover'" : 'null,null'} from public.chapters where slug='west'` : ''));
  return id;
}
function ride(deadline = "clock_timestamp()+interval '10 days'") {
  const id = randomUUID(); rides.push(id);
  sql(`insert into public.rides(id,source,category,title,starts_at) values('${id}','app','west','Synthetic bed race',${deadline});
    insert into public.ride_hubs(ride_id,members_only,beds) values('${id}',false,1)`);
  return id;
}
const own = (u: string, r: string) => hubBedWaitlistOwnFromJson(JSON.parse(sql(as(u) + `select public.hub_bed_waitlist_state('${r}')`)), r);
function intent(u: string, r: string): HubBedWaitlistJoin {
  const state = own(u, r);
  assert.ok(state.eventGeneration && state.registration);
  return { requestId: randomUUID(), expectedEvent: state.eventGeneration, expectedRegistration: state.registration.generation,
    pillion: true, shareWith: ' Sam ', notes: ' 🛏 X ', consent: true };
}
const action = (i: HubBedWaitlistJoin): HubBedWaitlistAction => ({ requestId: i.requestId, operationId: randomUUID(), expectedVersion: 1 });
const join = (r: string, i: HubBedWaitlistJoin) => `select public.join_hub_bed_waitlist('${r}',${json(i)})`;
const promote = (r: string, a: HubBedWaitlistAction) => `select public.promote_hub_bed_waitlist('${r}',${json(a)})`;
const withdraw = (r: string, a: HubBedWaitlistAction) => `select public.withdraw_hub_bed_waitlist('${r}',${json(a)})`;
const lockRide = (r: string) => `select id from public.rides where id='${r}' for no key update`;
const beds = (r: string, n: number) => `update public.ride_hubs set beds=${n} where ride_id='${r}'`;
const occupied = (r: string) => Number(sql(`select coalesce(sum(1+pillion::int),0) from public.hub_registrations where ride_id='${r}' and staying='group' and withdrawn_at is null`));
const pushes = (i: HubBedWaitlistJoin) => Number(sql(`select count(*) from private.push_outbox where dedupe_key='hub-bed-promotion:${i.requestId}'`));
const checkReceipt = (u: string, r: string, a: HubBedWaitlistAction) => hubBedWaitlistOperationFromJson(
  JSON.parse(sql(as(u) + `select public.hub_bed_waitlist_operation('${r}','${a.operationId}')`)), r, a.operationId);
function waitForBeds(u: string, r: string) {
  const i = intent(u, r);
  assert.equal(hubBedWaitlistRequestFromJson(JSON.parse(sql(as(u) + join(r, i))), r, i.requestId).state, 'waiting');
  assert.equal(sql(`select fingerprint from private.hub_bed_requests where id='${i.requestId}'`),
    createHash('sha256').update(canonicalHubBedWaitlistJoin(u, r, i)).digest('hex'));
  return i;
}
async function observed(waiter: string, holder: string, db = database, finished?: () => boolean) {
  const until = Date.now() + 8_000;
  while (Date.now() < until) {
    if (finished?.()) return false;
    if (sql(`select exists(select 1 from pg_stat_activity w join pg_stat_activity b on b.pid=any(pg_blocking_pids(w.pid))
      where w.datname=current_database() and w.application_name=${q(trace + waiter)} and w.wait_event_type='Lock' and b.application_name=${q(trace + holder)})`, db) === 't') return true;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw Error('Expected an actual PostgreSQL lock wait from ' + waiter + ' on ' + holder);
}

function blockedOrFinished(waiter: string, holder: string, query: Promise<string>, db = database) {
  let finished = false;
  void query.then(() => { finished = true; }, () => { finished = true; });
  return observed(waiter, holder, db, () => finished);
}

async function deployment() {
  // A pristine database lets the real migration compete against the old public
  // wrappers. Its temporary DDL hook stops installation at CREATE TRIGGER,
  // immediately after the backfills, without modifying the migration text.
  const db = 'hub_bed_waitlist_deploy_' + randomUUID().replace(/-/g, '');
  const root = resolve(__dirname, '../../supabase');
  const migration = '20271101310000_hub_bed_waitlist.sql';
  const u = randomUUID(), m = randomUUID(), registered = randomUUID(), opened = randomUUID();
  const previous = readdirSync(resolve(root, 'migrations')).filter(file => file.endsWith('.sql') && file < migration).sort();
  const contents = (path: string) => readFileSync(resolve(root, path), 'utf8');
  sql('create database ' + db + ' template template0');
  try {
    const prerequisites = ['tests/supabase_stub.sql', ...previous.map(file => 'migrations/' + file), 'tests/test_defaults.sql'];
    sql("set client_min_messages='error';\n" + prerequisites.map(contents).join('\n'), db);
    sql(`insert into auth.users(id,email,email_confirmed_at) values ('${u}','owner@example.invalid',now()),('${m}','manager@example.invalid',now());
      insert into public.members(id,chapter_id,full_name,status,approval)
        select v.id,c.id,'Synthetic deployment member','full','approved' from public.chapters c
        cross join (values('${u}'::uuid),('${m}'::uuid)) v(id) where c.slug='west';
      insert into public.positions(member_id,chapter_id,role) select '${m}',id,'ride_committee' from public.chapters where slug='west';
      insert into public.rides(id,source,category,title,starts_at) select v.id,'app','west','Synthetic deployment ride',now()+interval '10 days'
        from (values('${registered}'::uuid),('${opened}'::uuid)) v(id);
      insert into public.ride_hubs(ride_id,members_only,beds) values('${registered}',false,1);
      create function public.hub_bed_deploy_barrier() returns event_trigger language plpgsql as $f$
      begin
        if current_setting('application_name')=${q(trace + 'installer')} then perform pg_advisory_xact_lock(42612,4); end if;
      end $f$;
      create event trigger hub_bed_deploy_barrier on ddl_command_start when tag in ('CREATE TRIGGER')
        execute function public.hub_bed_deploy_barrier();`, db);
    const gate = session(db), installer = session(db), booking = session(db), settings = session(db);
    for (const [s, name] of [[gate, 'gate'], [installer, 'installer'], [booking, 'book'], [settings, 'hub']] as const) {
      await s.query('set application_name=' + q(trace + name));
    }
    await gate.query('begin;select pg_advisory_xact_lock(42612,4)');
    const installing = installer.query(contents('migrations/' + migration));
    await observed('installer', 'gate', db);
    const firstBooking = booking.query(as(u) + `select public.register_hub('${registered}','day',false,null,null)`);
    const firstHub = settings.query(as(m) + `select public.save_hub('${opened}',false,null,1,null,null)`);
    const waits = await Promise.all([
      blockedOrFinished('book', 'installer', firstBooking, db),
      blockedOrFinished('hub', 'installer', firstHub, db),
    ]);
    await gate.query('commit'); await Promise.all([installing, firstBooking, firstHub]);
    const history = JSON.parse(sql(`select jsonb_build_array(
      exists(select 1 from public.hub_registrations where ride_id='${registered}' and member_id='${u}'),
      private.hub_bed_generation('${registered}','${u}') is not null,
      exists(select 1 from public.ride_hubs where ride_id='${opened}'),
      exists(select 1 from private.hub_bed_events where ride_id='${opened}'))`, db));
    assert.deepEqual(history, [true, true, true, true], 'canonical booking, registration generation, canonical hub, event generation');
    const bookingState = hubBedWaitlistOwnFromJson(JSON.parse(sql(as(u) + `select public.hub_bed_waitlist_state('${registered}')`, db)), registered);
    const hubState = hubBedWaitlistOwnFromJson(JSON.parse(sql(as(u) + `select public.hub_bed_waitlist_state('${opened}')`, db)), opened);
    assert.ok(bookingState.registration?.generation && bookingState.registration.booking?.staying === 'day');
    assert.ok(hubState.eventGeneration && hubState.registration?.generation === null);
    assert.deepEqual(waits, [true, true]);
    pass('migration fences first ordinary registration and new hub through both backfills and trigger installation');
  } finally {
    // The generated name is scoped above and CREATE succeeded before entering
    // this block; no other database can be targeted by cleanup.
    for (const child of clients) child.kill();
    sql('drop database ' + db + ' with (force)');
  }
}

async function main() {
  await deployment();
  const first = session(), second = session(), third = session();
  try {
    for (const [s, name] of [[first, 'A'], [second, 'B'], [third, 'C']] as const) {
      await s.query('set application_name=' + q(trace + name) + ';' + tryFunction);
    }
    const u = person(), m = person(true), otherManager = person(true), competitor = person();
    // Leave the first transaction open until pg_blocking_pids identifies its backend.
    async function race(hold: string, who: string, call: string, beforeCommit?: () => Promise<unknown>) {
      await first.query('reset role;begin;' + hold);
      await second.query(as(who));
      const pending = tryCall(second, call);
      await observed('B', 'A');
      if (beforeCommit) await beforeCommit();
      await first.query('commit');
      return await pending;
    }
    let r = ride(), i = waitForBeds(u, r), a = action(i);
    sql(beds(r, 2));
    let result = await race(as(competitor) + `select public.register_hub('${r}','group',false,null,null)`, m, promote(r, a));
    assert.equal(hubBedWaitlistReceiptFromJson(result.ok, r, 'promote', a).outcome, 'capacity_unavailable');
    assert.equal(occupied(r), 1); assert.equal(own(u, r).request.state, 'waiting'); assert.equal(pushes(i), 0);
    pass('ordinary registration takes the last required bed before promotion');

    r = ride(); i = waitForBeds(u, r); a = action(i); sql(beds(r, 2));
    result = await race(as(m) + promote(r, a), competitor, `select public.register_hub('${r}','group',false,null,null)`);
    assert.equal(result.error, 'The group booking is full.'); assert.equal(occupied(r), 2); assert.equal(pushes(i), 1);
    pass('promotion obtains the two beds before ordinary registration');

    r = ride(); i = waitForBeds(u, r); a = action(i); sql(beds(r, 2));
    const rival = action(i);
    result = await race(as(m) + promote(r, a), otherManager, promote(r, rival));
    expectError(result, '40001', 'HUB_WAITLIST_CHANGED');
    assert.equal(occupied(r), 2); assert.equal(pushes(i), 1); assert.ok('state' in checkReceipt(otherManager, r, rival));
    const saved = checkReceipt(m, r, a); assert.ok('outcome' in saved && saved.outcome === 'promoted');
    assert.deepEqual(hubBedWaitlistReceiptFromJson(JSON.parse(sql(as(m) + promote(r, a))), r, 'promote', a), saved);
    pass('two managers and an exact retry produce one request transition, booking and outbox record');

    r = ride(); i = waitForBeds(u, r); a = action(i);
    const secondParty = waitForBeds(competitor, r), secondAttempt = action(secondParty);
    sql(beds(r, 2));
    result = await race(as(m) + promote(r, a), otherManager, promote(r, secondAttempt));
    assert.equal(hubBedWaitlistReceiptFromJson(result.ok, r, 'promote', secondAttempt).outcome, 'capacity_unavailable');
    assert.equal(occupied(r), 2); assert.equal(pushes(i), 1); assert.equal(pushes(secondParty), 0);
    assert.equal(own(competitor, r).request.state, 'waiting'); assert.equal(own(u, r).request.state, 'promoted');
    pass('two different waiting parties compete for the last two beds; only the first whole party fits');

    r = ride(); i = waitForBeds(u, r); a = action(i); sql(beds(r, 2));
    result = await race(as(m) + `select public.save_hub('${r}',false,null,1,null,null)`, otherManager, promote(r, a));
    assert.equal(hubBedWaitlistReceiptFromJson(result.ok, r, 'promote', a).outcome, 'capacity_unavailable');
    assert.equal(occupied(r), 0); assert.equal(own(u, r).request.state, 'waiting'); assert.equal(pushes(i), 0);
    pass('ordinary settings shrink capacity before promotion; no partial allocation');

    r = ride(); i = intent(u, r);
    const different = { ...i, requestId: randomUUID() };
    result = await race(as(u) + join(r, i), u, join(r, different));
    const decision = hubBedWaitlistRequestFromJson(result.ok, r, different.requestId);
    assert.ok(decision.state === 'not_joined' && decision.reason === 'already_waiting');
    const page = hubBedWaitlistPageFromJson(JSON.parse(sql(as(m) + `select public.hub_bed_waitlist_review('${r}')`)), r);
    assert.deepEqual(page.items.map(item => item.request.id), [i.requestId]); assert.equal(occupied(r), 0);
    pass('two owner keys serialize into one active request; SQL queue matches strict live parser');

    r = ride(); i = waitForBeds(u, r);
    const unrelated = ride(), copiedKey = { ...intent(competitor, unrelated), requestId: i.requestId };
    await first.query(`reset role;begin;select id from private.hub_bed_requests where id='${i.requestId}' for update`);
    await second.query(as(competitor) + "set lock_timeout='800ms'");
    expectError(await tryCall(second, join(unrelated, copiedKey)), '22023', 'HUB_WAITLIST_CONFLICT');
    await first.query('commit'); await second.query('reset lock_timeout');
    pass('cross-ride UUID collision does not lock a foreign request outside its ride/booking hierarchy');

    for (const firstWins of ['withdraw', 'promote']) {
      r = ride(); i = waitForBeds(u, r); a = action(i); const b = action(i); sql(beds(r, 2));
      if (firstWins === 'withdraw') result = await race(as(u) + withdraw(r, a), m, promote(r, b));
      else result = await race(as(m) + promote(r, a), u, withdraw(r, b));
      expectError(result, '40001', 'HUB_WAITLIST_CHANGED');
      assert.equal(own(u, r).request.state, firstWins === 'withdraw' ? 'withdrawn' : 'promoted');
      assert.equal(occupied(r), firstWins === 'withdraw' ? 0 : 2); assert.equal(pushes(i), firstWins === 'withdraw' ? 0 : 1);
      pass(firstWins + ' wins withdrawal/promotion overlap');
    }

    for (const mutation of ['update', 'delete']) {
      r = ride(); sql(as(u) + `select public.register_hub('${r}','camping',false,'old',null)`);
      i = waitForBeds(u, r); a = action(i); sql(beds(r, 2));
      const row = ` where ride_id='${r}' and member_id='${u}'`;
      const change = mutation === 'update' ? 'update public.hub_registrations set notes=notes' : 'delete from public.hub_registrations';
      result = await race(lockRide(r) + ';' + change + row, m, promote(r, a));
      expectError(result, '40001', 'HUB_WAITLIST_CHANGED');
      const state = own(u, r); assert.ok(state.request.state === 'closed' && state.request.reason === 'registration_changed');
      assert.notEqual(state.registration?.generation, i.expectedRegistration); assert.equal(occupied(r), 0);
      pass('ride-locked direct ' + mutation + ' rotates generation before promotion');

      // Additional booking-row-first overlap: the raw writer has a row lock but
      // has not fired its AFTER trigger. A promotion holding the request first
      // would deadlock here when the raw UPDATE/DELETE tries to close it.
      r = ride(); sql(as(u) + `select public.register_hub('${r}','camping',false,'old',null)`);
      i = waitForBeds(u, r); a = action(i); sql(beds(r, 2));
      const rawRow = ` where ride_id='${r}' and member_id='${u}'`;
      result = await race('select member_id from public.hub_registrations' + rawRow + ' for update', m, promote(r, a),
        () => first.query(change + rawRow));
      expectError(result, '40001', 'HUB_WAITLIST_CHANGED');
      assert.equal(occupied(r), 0); assert.ok('state' in checkReceipt(m, r, a));
      pass('raw booking row lock and AFTER ' + mutation + ' trigger terminate without request/booking inversion');
    }

    r = ride(); i = waitForBeds(u, r); a = action(i);
    result = await race(as(m) + `select public.save_hub('${r}',false,null,2,null,null)`, otherManager, promote(r, a));
    assert.equal(hubBedWaitlistReceiptFromJson(result.ok, r, 'promote', a).outcome, 'promoted'); assert.equal(occupied(r), 2);
    pass('promotion re-reads the ordinary settings transaction’s enlarged capacity');

    r = ride(); i = waitForBeds(u, r); a = action(i); sql(beds(r, 2));
    result = await race(`update public.members set approval='suspended' where id='${u}'`, m, promote(r, a));
    expectError(result, '40001', 'HUB_WAITLIST_CHANGED'); assert.equal(occupied(r), 0); assert.ok('state' in checkReceipt(m, r, a));
    const lost = own(u, r); assert.ok(lost.request.state === 'closed' && lost.request.reason === 'ineligible' && lost.registration === null);
    sql(`update public.members set approval='approved' where id='${u}'`);
    pass('target suspension commits while fresh promotion waits on the member row');

    for (const firstWriter of ['member', 'hub']) {
      r = ride(); i = waitForBeds(u, r);
      const downgrade = `update public.members set status='supporter' where id='${u}'`;
      const tighten = as(m) + `select public.save_hub('${r}',true,null,1,null,null)`;
      await first.query('reset role;begin;' + (firstWriter === 'member' ? downgrade : tighten));
      const pending = second.query('reset role;' + (firstWriter === 'member' ? tighten : downgrade));
      // Let both transactions finish even if a regression removes the wait.
      const blocked = await blockedOrFinished('B', 'A', pending);
      await first.query('commit'); await pending;
      const fields = JSON.parse(sql(`select jsonb_build_array(state,version,reason,notes,share_with)
        from private.hub_bed_requests where id='${i.requestId}'`));
      assert.deepEqual(fields, ['closed', 2, 'ineligible', null, null]);
      assert.equal(blocked, true);
      sql(`update public.members set status='full' where id='${u}'`);
      const historical = own(u, r).request;
      assert.ok(historical.state === 'closed' && historical.reason === 'ineligible' && historical.version === 2);
      assert.deepEqual(JSON.parse(sql(as(u) + join(r, i))), historical);
      assert.equal(hubBedWaitlistPageFromJson(JSON.parse(sql(as(m) + `select public.hub_bed_waitlist_review('${r}')`)), r).items.length, 0);
      pass(firstWriter + ' first: concurrent downgrade and tightening close once, strip notes and cannot revive');
    }

    for (const removal of ['hub', 'auth', 'member']) {
      const pendingOwner = person(); r = ride();
      sql(as(pendingOwner) + `select public.register_hub('${r}','own',false,null,null)`);
      i = waitForBeds(pendingOwner, r);
      const sourceChange = removal === 'hub'
        ? `update public.members set status='supporter' where id='${pendingOwner}'`
        : as(m) + `select public.save_hub('${r}',true,null,1,null,null)`;
      await first.query('reset role;begin;' + sourceChange);
      const deletion = removal === 'hub' ? `delete from public.ride_hubs where ride_id='${r}'`
        : removal === 'auth' ? `delete from auth.users where id='${pendingOwner}'`
        : `delete from public.members where id='${pendingOwner}'`;
      const removing = second.query('reset role;' + deletion); await observed('B', 'A');
      await first.query('commit'); await removing;
      if (removal === 'auth') {
        assert.equal(sql(`select count(*) from private.hub_bed_requests where owner_id='${pendingOwner}'`), '0');
        assert.equal(sql(`select count(*) from private.hub_bed_registration_generations where owner_id='${pendingOwner}'`), '0');
      } else {
        const after = own(pendingOwner, r);
        assert.ok(after.request.state === 'closed' && after.request.version === 2 &&
          after.request.reason === (removal === 'hub' ? 'parent_removed' : 'ineligible'));
        assert.equal(after.registration, null);
        assert.deepEqual(JSON.parse(sql(as(pendingOwner) + join(r, i))), after.request);
      }
      assert.equal(sql(`select count(*) from public.hub_registrations where ride_id='${r}'`), '0');
      pass(removal + ' removal waiting on eligibility reconciliation preserves the terminal reason or erases the lifetime');
    }

    // A physical member delete can null rides.created_by through its existing FK.
    // Hold the normal save_hub ride lock first, then let the FK actually wait.
    const author = person(); r = ride(); i = waitForBeds(author, r);
    sql(`update public.rides set created_by='${author}' where id='${r}'`);
    await first.query('reset role;begin;' + lockRide(r));
    const deletingAuthor = second.query(`reset role;delete from public.members where id='${author}'`);
    await observed('B', 'A'); await first.query(as(m));
    const changeSettings = `select 'null'::jsonb from public.save_hub('${r}',true,null,3,'new rooms','new plan')`;
    assert.deepEqual(await tryCall(first, changeSettings), { ok: null });
    await first.query('commit'); await deletingAuthor;
    const afterDelete = own(author, r).request;
    assert.ok(afterDelete.state === 'closed' && afterDelete.reason === 'ineligible' && afterDelete.version === 2);
    assert.deepEqual(JSON.parse(sql(`select jsonb_build_array(members_only,beds,accommodation,notes)
      from public.ride_hubs where ride_id='${r}'`)), [true, 3, 'new rooms', 'new plan']);
    pass('physical deletion waits for its ride-author FK while members-only settings commit without a refusal');

    // The member's author FK waits on an already locked ride. None of these
    // ride-side actions can depend on a request lock held by that DELETE.
    async function authoredRemoval(cause: 'deadline' | 'schedule' | 'ride', booked: boolean) {
      const waitingAuthor = person(), targetRide = ride();
      if (booked) sql(as(waitingAuthor) + `select public.register_hub('${targetRide}','camping',false,null,'retained booking')`);
      const request = waitForBeds(waitingAuthor, targetRide);
      sql(`update public.rides set created_by='${waitingAuthor}' where id='${targetRide}'`);
      if (cause === 'deadline') sql(`begin;alter table public.ride_hubs disable trigger hub_bed_hub_saved;
        update public.ride_hubs set closes_on=private.club_date()-1 where ride_id='${targetRide}';
        alter table public.ride_hubs enable trigger hub_bed_hub_saved;commit`);
      await first.query("reset role;set deadlock_timeout='150ms';begin;" + lockRide(targetRide));
      await second.query("reset role;set deadlock_timeout='5s'");
      const removing = tryCall(second, `delete from public.members where id='${waitingAuthor}' returning 'null'::jsonb`);
      await observed('B', 'A');
      let command: string;
      if (cause === 'deadline') {
        await first.query(as(m));
        command = `select 'null'::jsonb from public.save_hub('${targetRide}',false,null,3,null,null)`;
      } else {
        const mutation = cause === 'schedule' ? "update public.rides set starts_at=starts_at+interval '1 hour'" : 'delete from public.rides';
        command = mutation + ` where id='${targetRide}' returning 'null'::jsonb`;
      }
      const source = await tryCall(first, command);
      await first.query('commit');
      assert.deepEqual(await removing, { ok: null });
      let reason = { deadline: 'registrations_closed', schedule: 'event_changed', ride: 'parent_removed' }[cause];
      if (booked && cause === 'ride' && source.code === '40P01') {
        // The original hub and member FKs can both delete the same canonical
        // booking. A pre-feature database reproduces this exact SQL path.
        assert.match(source.context ?? '', /DELETE FROM ONLY "public"\."hub_registrations"/);
        assert.doesNotMatch(source.context ?? '', /hub_bed_(close|finish|requests|members_removed)/);
        assert.deepEqual(await tryCall(first, command), { ok: null });
        reason = 'ineligible';
      } else {
        assert.deepEqual(source, { ok: null });
      }
      assert.deepEqual(JSON.parse(sql(`select jsonb_build_array(state,version,reason,notes,share_with)
        from private.hub_bed_requests where id='${request.requestId}'`)), ['closed', 2, reason, null, null]);
      if (cause === 'ride') assert.equal(sql(`select count(*) from public.rides where id='${targetRide}'`), '0');
      pass(`${booked ? 'booked' : 'unbooked'} author removal and ${cause}: ${reason}; canonical writes and terminal cleanup verified`);
    }
    for (const booked of [false, true]) {
      for (const cause of ['deadline', 'schedule', 'ride'] as const) await authoredRemoval(cause, booked);
    }
    await first.query('reset role;reset deadlock_timeout'); await second.query('reset deadlock_timeout');

    const acting = person(true, true);
    r = ride(); i = waitForBeds(u, r); a = action(i); sql(beds(r, 2));
    await first.query(`reset role;begin;update public.positions set ended_on=private.club_date(),ended_reason='removed' where member_id='${acting}'`);
    await second.query(as(acting) + "set lock_timeout='3s'");
    result = await tryCall(second, promote(r, a));
    expectError(result, '40001', 'HUB_WAITLIST_CHANGED');
    // A blocking SHARE with a timeout could return the same SQLSTATE. Prove
    // it was NOWAIT by leaving a much longer timeout and timing a second call.
    await second.query("set lock_timeout='15s'");
    const began = Date.now();
    expectError(await tryCall(second, promote(r, a)), '40001', 'HUB_WAITLIST_CHANGED');
    assert.ok(Date.now() - began < 2500); await first.query('commit');
    expectError(await tryCall(second, promote(r, a)), '42501', 'HUB_WAITLIST_UNAVAILABLE');
    assert.ok('state' in checkReceipt(acting, r, a)); assert.equal(occupied(r), 0);
    pass('held-position writer gets immediate changed/no receipt; revoked acting manager fails fresh authority');

    r = ride("clock_timestamp()+interval '3 seconds'"); i = waitForBeds(u, r); a = action(i); sql(beds(r, 2));
    result = await race(lockRide(r), m, promote(r, a), () => first.query(`select pg_sleep_until(starts_at+interval '30 milliseconds') from public.rides where id='${r}'`));
    const closed = hubBedWaitlistReceiptFromJson(result.ok, r, 'promote', a);
    assert.equal(closed.outcome, 'closed'); assert.equal(closed.requestVersion, 2); assert.equal(occupied(r), 0);
    assert.deepEqual(checkReceipt(m, r, a), closed); assert.equal(pushes(i), 0);
    pass('real ride cutoff passes during an observed lock wait; action commits v2 closure and receipt');

    // Self-deletion's close_lapsed_acting holds positions before it requests
    // auth.users. Simulate the manager's first acquired auth lock, then invoke
    // the actual deletion and manager RPC while both transactions are live.
    const self = person(); r = ride(); i = waitForBeds(self, r); a = action(i); sql(beds(r, 2));
    await first.query(`reset role;begin;select id from auth.users where id='${self}' for key share;` + as(m));
    await second.query(as(self));
    const erased = tryCall(second, "select 'null'::jsonb from public.delete_my_account()");
    await observed('B', 'A');
    const collision = Date.now(); expectError(await tryCall(first, promote(r, a)), '40001', 'HUB_WAITLIST_CHANGED');
    assert.ok(Date.now() - collision < 2500); await first.query('commit'); assert.deepEqual(await erased, { ok: null });
    assert.ok('state' in checkReceipt(m, r, a)); assert.equal(occupied(r), 0);
    assert.equal(sql(`select count(*) from private.hub_bed_registration_generations where owner_id='${self}'`), '0');
    pass('actual self-deletion holds positions and waits for auth; manager NOWAIT abort releases auth without a deadlock');

    // Direct auth deletion owns auth first and waits for positions in forget_member.
    const direct = person(); r = ride(); i = waitForBeds(direct, r); a = action(i); sql(beds(r, 2));
    await first.query('reset role;begin;lock table private.held_positions in share mode');
    await second.query('reset role');
    const deleted = second.query(`delete from auth.users where id='${direct}'`);
    await observed('B', 'A'); await third.query(as(m)); const late = tryCall(third, promote(r, a));
    await observed('C', 'B'); await first.query('commit'); await deleted;
    expectError(await late, '42501', 'HUB_WAITLIST_UNAVAILABLE');
    assert.ok('state' in checkReceipt(m, r, a)); assert.equal(occupied(r), 0);
    assert.equal(sql(`select count(*) from private.hub_bed_registration_generations where owner_id='${direct}'`), '0');
    pass('actual direct auth deletion holds auth before positions; manager wakes to erased target and no receipt');

    r = ride(); i = waitForBeds(u, r); a = action(i); sql(beds(r, 2));
    await first.query('reset role;begin;' + lockRide(r));
    // Advance the synthetic session's Melbourne midnight to one second after
    // BEGIN. Every actual lock, transaction timestamp and wall-clock read is
    // real. Transactional replacement rolls back before the fresh RPC.
    await second.query(`reset role;begin;
      select set_config('test.hub_bed_clock_offset',(((private.club_date()+1)::timestamp at time zone 'Australia/Melbourne')
        - transaction_timestamp() - interval '1 second')::text,true);
      create or replace function private.club_date(at_time timestamptz default now()) returns date language sql stable set search_path='' as $f$
        select ((at_time+current_setting('test.hub_bed_clock_offset')::interval) at time zone 'Australia/Melbourne')::date
      $f$;` + as(m));
    const rolled = tryCall(second, promote(r, a)); await observed('B', 'A');
    await first.query("select pg_sleep(1.1);commit");
    expectError(await rolled, '40001', 'HUB_WAITLIST_CHANGED');
    await second.query('rollback'); assert.ok('state' in checkReceipt(m, r, a)); assert.equal(occupied(r), 0);
    assert.equal(hubBedWaitlistReceiptFromJson(JSON.parse(sql(as(m) + promote(r, a))), r, 'promote', a).outcome, 'promoted');
    assert.equal(occupied(r), 2); assert.equal(pushes(i), 1);
    pass('old transaction club day crosses synthetic Melbourne midnight during a real wait; fresh transaction reevaluates');

    // The permanent manager can review on both dates. Only the transaction's club
    // day changes. Reconciliation must undo even a closure it made before waiting.
    const [firstOwner, heldOwner] = [person(), person()].sort();
    r = ride();
    const firstRequest = waitForBeds(firstOwner, r), heldRequest = waitForBeds(heldOwner, r);
    sql(`begin;alter table public.ride_hubs disable trigger hub_bed_hub_saved;
      update public.ride_hubs set closes_on=private.club_date()-1 where ride_id='${r}';
      alter table public.ride_hubs enable trigger hub_bed_hub_saved;commit`);
    await first.query(`reset role;begin;update public.members set status='nomad' where id='${heldOwner}'`);
    await second.query(`reset role;begin;
      select set_config('test.hub_bed_clock_offset',(((private.club_date()+1)::timestamp at time zone 'Australia/Melbourne')
        - transaction_timestamp() - interval '2 seconds')::text,true);
      create or replace function private.club_date(at_time timestamptz default now()) returns date language sql stable set search_path='' as $f$
        select ((at_time+current_setting('test.hub_bed_clock_offset')::interval) at time zone 'Australia/Melbourne')::date
      $f$;` + as(m));
    const reviewing = tryCall(second, `select public.hub_bed_waitlist_review('${r}')`);
    await observed('B', 'A');
    const blockingPids = sql(`select w.pid||' waits for '||b.pid from pg_stat_activity w
      join pg_stat_activity b on b.pid=any(pg_blocking_pids(w.pid))
      join pg_locks l on l.pid=w.pid and l.granted and l.mode='RowExclusiveLock' and l.relation='private.hub_bed_requests'::regclass
      where w.datname=current_database() and w.application_name=${q(trace + 'B')} and b.application_name=${q(trace + 'A')}`);
    assert.match(blockingPids, /^\d+ waits for \d+$/);
    await first.query("select pg_sleep(2.1);commit");
    const reviewResult = await reviewing;
    const requestStates = `select jsonb_agg(jsonb_build_array(state,version) order by owner_id) from private.hub_bed_requests
      where id in ('${firstRequest.requestId}','${heldRequest.requestId}')`;
    const afterReview = JSON.parse(await second.query('reset role;' + requestStates));
    await second.query('rollback');
    expectError(reviewResult, '40001', 'HUB_WAITLIST_CHANGED');
    assert.deepEqual(afterReview, [['waiting', 1], ['waiting', 1]]);
    assert.deepEqual(JSON.parse(sql(requestStates)), afterReview);
    const freshReview = hubBedWaitlistPageFromJson(JSON.parse(sql(as(m) + `select public.hub_bed_waitlist_review('${r}')`)), r);
    assert.equal(freshReview.items.length, 0);
    assert.deepEqual(JSON.parse(sql(requestStates)), [['closed', 2], ['closed', 2]]);
    pass('permanent manager review rolls back both expiry closures across synthetic midnight during child reconciliation (' + blockingPids + ')');
  } finally {
    for (const child of clients) child.kill();
    if (rides.length) sql('delete from public.rides where id in (' + rides.map(q).join(',') + ')');
    if (ids.length) sql('delete from auth.users where id in (' + ids.map(q).join(',') + ')');
  }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
