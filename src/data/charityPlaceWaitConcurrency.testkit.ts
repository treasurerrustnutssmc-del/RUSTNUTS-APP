import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { encodeCharityPlaceContext } from '../domain/charityPlaceWait';
import { readAdmissionContextResult, readDecision, readOwnResult } from '../../supabase/functions/_shared/charityPlaceWait';

const database = process.argv[2] ?? '';
assert.match(database, /^charity_place_wait_[a-z0-9_]+$/, 'Use an isolated charity_place_wait_* database');
const host = process.env.PGHOST || '127.0.0.1';
assert.ok(['127.0.0.1', 'localhost', '::1'].includes(host) || (host.startsWith('/') && !host.includes(',')));
const psql = process.env.PSQL || 'psql';
const env: NodeJS.ProcessEnv = { ...process.env, PGCLIENTENCODING: 'UTF8' };
delete env.PGSERVICE;
delete env.PGHOSTADDR;
const dbArgs = (db: string) => ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', process.env.PGPORT || '54329', '-U', 'postgres', '-d', db];
const sql = (command: string) => execFileSync(psql, dbArgs(database), {
  input: command, encoding: 'utf8', windowsHide: true, env, timeout: 15_000,
}).trim();
const q = (s: string) => "'" + s.replace(/'/g, "''") + "'";
const json = (v: unknown) => q(JSON.stringify(v)) + '::jsonb';
const actor = (u: string) => 'set request.jwt.claim.sub=' + q(u) + ';';
const clients: ReturnType<typeof spawn>[] = [];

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
const prefix = 'charity_wait_' + randomUUID().slice(0, 8);
const attempt = (cmd: string) => `select pg_temp.try_wait(${q(cmd)})`;
type Result = { ok?: { outcome?: string }; code?: string; error?: string };
const marks: string[] = [];
function pass(name: string) { marks.push(name); console.log('PASS ' + name); }

async function observe(waiter: string, holder: string) {
  const until = Date.now() + 7_000;
  while (Date.now() < until) {
    if (sql(`select exists(select from pg_stat_activity w join pg_stat_activity h on h.pid=any(pg_blocking_pids(w.pid))
      where w.datname=current_database() and w.wait_event_type='Lock' and w.application_name=${q(prefix+waiter)}
      and h.application_name=${q(prefix+holder)})`) === 't') return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw Error('No observed PostgreSQL lock barrier for ' + waiter + ' behind ' + holder);
}
function person(manager = false) {
  const u=randomUUID();
  sql(`insert into auth.users(id) values('${u}'); insert into public.members(id,full_name,chapter_id,status,approval)
    select '${u}','Synthetic racer',id,'full','approved' from public.chapters where slug='west';` +
    (manager ? `insert into public.positions(member_id,chapter_id,role,started_on) select '${u}',id,'ride_committee',current_date-5 from public.chapters where slug='west'` : ''));
  return u;
}
function ride() {
  const r=randomUUID();
  sql(`insert into public.rides(id,title,category,source,website,starts_at) values('${r}','Synthetic capacity race','west','app',true,now()+interval '7 days');
    insert into public.charity_rides(ride_id,cause,jobs,places,website) values('${r}','Fixture',array['BBQ'],1,true)`);
  return r;
}
const signup = {riding:true,pillion:true,guests:0,guestNames:'',job:null,notes:''};
const guest = (email: string) => ({...signup,pillion:false,name:'Synthetic visitor',email,phone:''});
const cap = (r: string,n: number) => `update public.charity_rides set places=${n} where ride_id='${r}'`;
const prepare = (r: string,u: string,helper = false) => {
  const mode = helper ? 'helper' : 'new';
  const ctx = readAdmissionContextResult(JSON.parse(sql(actor(u)+`select public.charity_place_wait_context('${r}','${mode}')`)),mode)?.context;
  assert.ok(ctx);
  return {mode,occurrence:ctx.occurrence,contextToken:ctx.contextToken,consent:true,party:helper ? {riding:true,pillion:true,guests:0} : signup};
};
function pending(r: string,u: string,helper = false) {
  const req=randomUUID(), intent=prepare(r,u,helper);
  const join = `select public.join_charity_place_wait('${r}','${req}',${json(intent)})`;
  assert.deepEqual(JSON.parse(sql(actor(u)+join)),{requestId:req});
  return {req,join};
}
const decide = (r: string,req: string,kind='promote',op=randomUUID()) =>
  `select public.${kind}_charity_place_wait('${r}','${req}',1,'${op}')`;
const own = (r:string,u:string) => readOwnResult(JSON.parse(sql(actor(u)+`select public.my_charity_place_wait('${r}')`)));
async function blocked(a: Session,b: Session,first:string,second:string,afterBarrier='') {
  await a.query('begin;'+first);
  const pendingQuery=b.query(second);
  void pendingQuery.catch(()=>{});
  await observe('b','a');
  if (afterBarrier) await a.query(afterBarrier);
  await a.query('commit');
  return await pendingQuery;
}
async function midnightAuthority(a: Session,b: Session,manager: string) {
  const r=ride(), u=person(), {req}=pending(r,u), expiring=person(true), holder=person(true), otherChapter=person();
  const helper=randomUUID(), hash=randomUUID().replaceAll('-','').repeat(2);
  sql(cap(r,2)+`;update public.positions set acting_until=private.club_date(),acting_why='Fixture cover',
    covers=(select id from public.positions where member_id='${holder}' and ended_on is null) where member_id='${expiring}';
    insert into public.positions(member_id,chapter_id,role,started_on) select '${otherChapter}',id,'ride_committee',current_date-2 from public.chapters where slug='north'`);
  const receipt:{reference:string}=JSON.parse(sql(`select public.book_guest_event_pass('${r}','${helper}','${hash}',
    ${json({...guest(randomUUID()+'@example.invalid'),riding:false,job:'BBQ'})})`));
  assert.ok(JSON.parse(sql(actor(expiring)+`select public.charity_place_wait_queue('${r}')`)).items.length);
  assert.equal(sql(actor(holder)+`select private.charity_wait_manager('${r}')`),'f');
  const op=randomUUID();
  await a.query(`begin;select id from public.rides where id='${r}' for update`);
  // Shift the independently observed transaction and wall clocks by exactly the
  // same interval. The replacement calendar function exists only in B's test
  // transaction. The real database clocks continue advancing during its lock wait.
  await b.query(`begin;select set_config('test.charity_calendar_offset',(((private.club_date()+1)::timestamp at time zone 'Australia/Melbourne')
    - clock_timestamp() - interval '1 second')::text,true);
    create or replace function private.club_date(at_time timestamptz default now()) returns date language sql stable set search_path='' as $f$
      select ((at_time+current_setting('test.charity_calendar_offset')::interval) at time zone 'Australia/Melbourne')::date
    $f$;`+actor(manager));
  assert.equal(await b.query('select private.club_date()=private.club_date(clock_timestamp())'),'t');
  const decision=b.query(attempt(decide(r,req,'promote',op)));
  await observe('b','a');
  const crossed=Date.now()+4_000;
  while(sql(`select clock_timestamp()>(select xact_start+interval '1.5 seconds' from pg_stat_activity where application_name=${q(prefix+'b')})`)!=='t') {
   assert.ok(Date.now()<crossed,'database wall clock failed to cross the test midnight');
  }
  await a.query('commit');

  const result:Result=JSON.parse(await decision);
  assert.equal(result.ok?.outcome,'promoted','continuing manager lost authority crossing midnight');
  assert.equal(await b.query('select private.club_date()<private.club_date(clock_timestamp())'),'t');
  const queue=`select public.charity_place_wait_queue('${r}')`;
  assert.equal(JSON.parse(await b.query(queue)).check.state,'notRequested');
  const revoke=`select public.revoke_guest_event_pass('${r}','${receipt.reference}')`;
  assert.equal(JSON.parse(await b.query(actor(holder)+queue)).check.state,'notRequested','expired cover restores original holder duty');
  assert.equal((JSON.parse(await b.query(actor(otherChapter)+attempt(queue))) as Result).error,'This waiting-list request is unavailable.');
  await b.query(actor(expiring));
  assert.equal((JSON.parse(await b.query(attempt(queue))) as Result).error,'This waiting-list request is unavailable.');
  assert.equal((JSON.parse(await b.query(attempt(decide(r,req,'promote',randomUUID())))) as Result).error,'This waiting-list request is unavailable.');
  assert.equal((JSON.parse(await b.query(attempt(revoke))) as Result).error,'Only the charity organisers can revoke event passes.');
  await b.query(actor(manager)+revoke);
  assert.equal(await b.query(`select revoked_at is not null from private.guest_event_passes where request_id='${helper}'`),'t');
  await b.query('rollback');
  assert.equal(own(r,u)?.wait?.state,'waiting');
  pass('continuing and expiring effective duty across the same witnessed Melbourne midnight');
}


async function sweepBacklog(a:Session,b:Session) {
  const busy=ride(), free=ride(), u=person();
  for (const [r,n,days] of [[busy,105,3],[free,1,1]] as const) {
    sql(`insert into private.charity_wait_requests(id,ride_id,member_id,mode,fingerprint,joined_at,horizon,cutoff,state,decided_at)
      select gen_random_uuid(),'${r}','${u}','new','fixture',now()-interval '1 week',now()-interval '${days} days',
        now()-interval '${days} days','withdrawn',now()-interval '5 days' from generate_series(1,${n});
      insert into private.guest_event_passes(request_id,ride_id,token_hash,payload_hash,expires_at,origin,ever_booked)
      select gen_random_uuid(),'${r}',private.charity_wait_digest(gen_random_uuid()::text),repeat('f',64),
        now()-interval '${days} days','wait',false from generate_series(1,${n})`);
  }
  const counts=(r:string)=>sql(`select (select count(*) from private.charity_wait_requests where ride_id='${r}'),
    (select count(*) from private.guest_event_passes where ride_id='${r}')`);
  await a.query(`begin;select id from public.rides where id='${busy}' for update`);
  for (let i=0;i<3;i++) await b.query('select public.sweep_charity_place_waits()');
  assert.equal(counts(free),'0|0','older busy requests and orphan passes starved the unlocked ride');
  assert.equal(counts(busy),'105|105');
  await a.query('commit');
  for (let i=0;i<4;i++) await b.query('select public.sweep_charity_place_waits()');
  assert.equal(counts(busy),'0|0');
  pass('bounded request and orphan-pass sweeps advance past a 105-row busy prefix');
}

async function main() {
 const a=session(), b=session(), probe=session();
 for (const [s,label] of [[a,'a'],[b,'b'],[probe,'probe']] as const) {
  await s.query(`set application_name=${q(prefix+label)};set statement_timeout='12s';
   create function pg_temp.try_wait(cmd text) returns jsonb language plpgsql as $f$
   declare result jsonb; begin execute cmd into result; return jsonb_build_object('ok',result);
   exception when others then return jsonb_build_object('code',sqlstate,'error',sqlerrm); end $f$`);
 }
 const manager=person(true), secondManager=person(true);
 const focus=process.argv[3];
 if (focus==='midnight') return midnightAuthority(a,b,manager);
 if (focus==='sweep-backlog') return sweepBacklog(a,b);
 assert.equal(focus,undefined,'Unknown PostgreSQL scenario');
 await sweepBacklog(a,b);
 for (const source of ['member','website','booked guest']) {
  const r=ride(),u=person(),other=person(),{req}=pending(r,u);
  sql(cap(r,2));
  const email=randomUUID()+'@example.invalid';
  const first=source==='member' ? actor(other)+`select public.sign_up_charity('${r}',true,false,0,'',null,'')` :
   source==='website' ? `select public.website_signup('${r}','Fixture','${email}','',true,false,0,'',null,'')` :
   `select public.book_guest_event_pass('${r}','${randomUUID()}','${randomUUID().replaceAll('-','').repeat(2)}',${json(guest(email))})`;
  const decision=readDecision(JSON.parse(await blocked(a,b,first,actor(manager)+decide(r,req))));
  assert.equal(decision?.outcome,'full');
  assert.equal(sql(`select private.charity_wait_places('${r}')`),'1');
  assert.equal(own(r,u)?.wait?.state,'waiting');
  assert.equal(sql(`select count(*) from private.push_outbox where dedupe_key='charity-place-promotion:${req}'`),'0');
  pass('last whole party against '+source);
 }
 for (const firstKind of ['promote','withdraw']) {
  const r=ride(),u=person(),{req}=pending(r,u);
  sql(cap(r,2));
  const result=readDecision(JSON.parse(await blocked(a,b,actor(firstKind==='promote'?manager:u)+decide(r,req,firstKind),
    actor(secondManager)+decide(r,req))));
  assert.equal(result?.outcome,'changed');
  assert.equal(sql(`select private.charity_wait_places('${r}'),count(*) from private.push_outbox where dedupe_key='charity-place-promotion:${req}'`),
    firstKind==='promote'?'2|1':'0|0');
  assert.equal(sql(`select proposal is null and email is null from private.charity_wait_requests where id='${req}'`),'t');
  pass(firstKind==='promote'?'two managers':'withdraw versus promotion');
 }
 for (const change of ['edit','remove','schedule']) {
  const r=ride(),u=person();
  sql(actor(u)+`select public.sign_up_charity('${r}',false,false,0,'','BBQ','keep')`);
  const {req}=pending(r,u,true);
  sql(cap(r,2));
  const first=change==='schedule'?`select id from public.rides where id='${r}' for update;update public.rides set location='Moved' where id='${r}'`:
   actor(u)+(change==='edit'?`select public.sign_up_charity('${r}',false,false,0,'','BBQ','keep')`:`select public.withdraw_charity('${r}')`);
  const result=readDecision(JSON.parse(await blocked(a,b,first,actor(manager)+decide(r,req))));
  assert.equal(result?.outcome,'changed');
  assert.equal(own(r,u)?.wait?.state,'closed');
  assert.equal(sql(`select private.charity_wait_places('${r}')`),'0');
  pass(change+' versus promotion');
 }
 {
  const r=ride(),u=person(),req=randomUUID(),intent=prepare(r,u);
  const first=`select id from public.rides where id='${r}' for update;update public.charity_rides set jobs='{}' where ride_id='${r}';
    update public.charity_rides set jobs=array['BBQ'] where ride_id='${r}'`;
  const result:Result=JSON.parse(await blocked(a,b,first,actor(u)+attempt(`select public.join_charity_place_wait('${r}','${req}',${json(intent)})`)));
  assert.equal(result.error,'Your request has changed. Refresh to check it.');
  assert.equal(own(r,u)?.wait,null);
  pass('delayed first join behind committed ABA');
 }
 {
  const r=ride(),u=person(),organiser=person(true),{req}=pending(r,u);
  sql(cap(r,2));
  await a.query(`begin;update public.positions set ended_on=current_date where member_id='${organiser}'`);
  const result:Result=JSON.parse(await b.query(actor(organiser)+attempt(decide(r,req))));
  assert.equal(result.code,'55P03');
  await a.query('commit');
  const retry:Result=JSON.parse(await b.query(attempt(decide(r,req))));
  assert.equal(retry.error,'This waiting-list request is unavailable.');
  assert.equal(own(r,u)?.wait?.state,'waiting');
  pass('source NOWAIT and current authority after role ends');
 }
 {
  const r=ride(),u=person(),{req}=pending(r,u);
  await a.query(`begin;select id from auth.users where id='${u}' for update`);
  const result:Result=JSON.parse(await b.query(actor(manager)+attempt(decide(r,req))));
  assert.equal(result.code,'55P03');
  await a.query(`delete from auth.users where id='${u}';commit`);
  assert.equal(sql(`select (select count(*) from private.charity_wait_requests where id='${req}')+
    (select count(*) from private.charity_wait_slots where member_id='${u}')`),'0');
  pass('auth erasure versus decision');
 }
 {
  const r=ride(),u=person();
  sql(actor(u)+`select public.sign_up_charity('${r}',false,false,0,'','BBQ','')`);
  const {req}=pending(r,u,true);
  const first=`delete from public.charity_signups where ride_id='${r}' and member_id='${u}'`;
  await blocked(a,b,first,`delete from auth.users where id='${u}'`);
  assert.equal(sql(`select (select count(*) from private.charity_wait_slots where member_id='${u}')+
    (select count(*) from private.charity_wait_requests where id='${req}')+(select count(*) from private.charity_wait_members where member_id='${u}')`),'0');
  pass('physical slot deletion overlapped by auth erasure');
 }
 {
  const r=ride(),u=person(),{req}=pending(r,u);
  sql(`update private.charity_wait_requests set cutoff=clock_timestamp()-interval '1 second' where id='${req}'`);
  await a.query(`begin;select id from public.members where id='${u}' for update`);
  await b.query('begin;select public.sweep_charity_place_waits()');
  assert.equal(sql(`select state from private.charity_wait_requests where id='${req}'`),'waiting');
  // The sweep transaction is still open. An independent NOWAIT probe proves
  // that the partially acquired ride pin was released inside its exception block.
  await probe.query(`begin;select id from public.rides where id='${r}' for update nowait;rollback`);
  await b.query('commit'); await a.query('commit');
  sql('select public.sweep_charity_place_waits()');
  assert.equal(sql(`select state from private.charity_wait_requests where id='${req}'`),'closed');
  pass('busy-source sweep releases partial pins then drains');
 }

 {
  const r=ride(),request=randomUUID(),token='a'+randomUUID().replaceAll('-','')+'e'.repeat(31);
  const ctx=readAdmissionContextResult(JSON.parse(sql(`select public.guest_charity_place_wait_context('${r}','${token}','new')`)),'new')?.context;
  assert.ok(ctx);
  const intent={mode:'new',occurrence:ctx.occurrence,contextToken:ctx.contextToken,consent:true,party:{...guest(randomUUID()+'@example.invalid'),pillion:true}};
  const receipt: {reference:string}=JSON.parse(sql(`select public.join_guest_charity_place_wait('${r}','${request}','${token}',${json(intent)})`));
  sql(cap(r,2));
  const result=readDecision(JSON.parse(await blocked(a,b,actor(manager)+`select public.revoke_guest_event_pass('${r}','${receipt.reference}')`,
    actor(manager)+decide(r,request))));
  assert.equal(result?.outcome,'changed');
  assert.equal(sql(`select private.charity_wait_places('${r}'),(select signup_id is null and not ever_booked from private.guest_event_passes where request_id='${request}')`),'0|t');
  assert.equal(sql(`select public.guest_charity_pass_state_v2('${r}','${token}') is null`),'t');
  pass('capability revoked versus promotion');
 }
 {
  const r=ride(),host=person(),req=randomUUID(),token=randomUUID().replaceAll('-','').repeat(2);
  const offer=randomUUID(),pub=randomUUID(),buddy=randomUUID(),{req:wait}=pending(r,host);
  sql(`insert into private.ride_in_offers(id,ride_id,host_id,place,departs_at) values('${offer}','${r}','${host}','Synthetic stop',now()+interval '5 days');
    insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text,approved_at,approved_by)
    select '${pub}','${r}',id,'${host}','Fixture',place,departs_at,'',now(),'${manager}' from private.ride_in_offers where id='${offer}';
    select public.book_guest_event_pass('${r}','${req}','${token}',${json(guest(randomUUID()+'@example.invalid'))});
    select public.set_guest_meetup_joined('${r}','${token}','${pub}',true,'Fixture',1)`);
  const selection=sql(`select public.guest_event_pass_state('${r}','${token}')#>>'{buddy,selection}'`);
  assert.ok(selection);
  sql(`select public.request_guest_ride_buddy('${r}','${token}','${pub}','${selection}','${buddy}',true);`+
    actor(host)+`select public.offer_guest_ride_buddy('${r}','${buddy}',null,true);`+
    actor(manager)+`select public.confirm_guest_ride_buddy('${r}','${buddy}',null)`);
  const result: {kind:string;pass:{booking:{status:string}}}=JSON.parse(await blocked(a,b,
    `select id from public.members where id='${host}' for update`,
    `select public.guest_charity_pass_state_v2('${r}','${token}')`,
    `update public.members set status='family' where id='${host}'`));
  assert.equal(result.kind,'booking'); assert.equal(result.pass.booking.status,'reserved');
  assert.equal(sql(`select state from private.charity_wait_requests where id='${wait}'`),'closed');
  pass('booked v2 holds ride while waiting Buddy host changes eligibility');
 }
 {
  const r=ride(),u=person(),{req}=pending(r,u);
  sql(cap(r,2));
  const op=randomUUID();
  await a.query(`begin;select id from public.rides where id='${r}' for update`);
  const blockedDecision=b.query(actor(manager)+decide(r,req,'promote',op));
  await observe('b','a');
  await a.query(`update private.charity_wait_requests set cutoff=clock_timestamp() where id='${req}'; commit`);
  assert.equal(readDecision(JSON.parse(await blockedDecision))?.outcome,'changed');
  assert.equal(own(r,u)?.booking,null);
  pass('post-lock cutoff prevents a late decision');
 }
 {
  const r=ride(),u=person(),{req}=pending(r,u);
  sql(cap(r,2));
  await a.query(`begin;create function pg_temp.reject_promotion() returns trigger language plpgsql as $f$
    begin raise exception 'Synthetic late receipt failure';end $f$;
    create trigger charity_wait_test_rollback before insert on private.charity_wait_operations for each row execute function pg_temp.reject_promotion()`);
  const memberEvidence = `select q.state,q.proposal,private.charity_wait_places('${r}'),
    (select count(*) from public.charity_signups where ride_id='${r}' and member_id='${u}'),
    (select count(*) from private.push_outbox where dedupe_key='charity-place-promotion:${req}'),
    (select count(*) from private.charity_wait_operations where request_id=q.id)
    from private.charity_wait_requests q where q.id='${req}'`;
  const before = await a.query(memberEvidence);
  assert.match(before,/^waiting\|\{.+\}\|0\|0\|0\|0$/);
  const result:Result=JSON.parse(await a.query(actor(manager)+attempt(decide(r,req))));
  assert.equal(result.error,'Synthetic late receipt failure');
  assert.equal(await a.query(memberEvidence),before);
  await a.query('rollback');
  pass('late operation failure rolls booking, terminal transition and outbox back');
 }
 {
  const email=randomUUID()+'@example.invalid';
  for(let index=0;index<4;index++) {
   const r=ride();
   sql(`select public.website_signup('${r}','Fixture','${email}','',false,false,0,'','BBQ','')`);
  }
  const r=ride(),other=ride(),request=randomUUID(),token=randomUUID().replaceAll('-','').repeat(2);
  const ctx=readAdmissionContextResult(JSON.parse(sql(`select public.guest_charity_place_wait_context('${r}','${token}','new')`)),'new')?.context;
  assert.ok(ctx);
  const intent={mode:'new',occurrence:ctx.occurrence,contextToken:ctx.contextToken,consent:true,party:{...guest(email),pillion:true}};
  const first=`select public.join_guest_charity_place_wait('${r}','${request}','${token}',${json(intent)})`;
  const result:Result=JSON.parse(await blocked(a,b,first,attempt(`select public.guest_charity_signup('${other}','Fixture','${email}','',true,false,0,'',null,'')`)));
  assert.equal(result.error,'Too many sign-ups just now. Try again later, or email the club.');
  assert.equal(sql(`select private.charity_wait_places('${other}'),count(*) from private.charity_wait_intakes where email_digest=private.charity_wait_digest('${email}')`),'0|1');
  pass('mixed cross-ride address quota');
 }

 await midnightAuthority(a,b,manager);
 {
  const r=ride(), request=randomUUID(), token=randomUUID().replaceAll('-','').repeat(2);
  const ctx=readAdmissionContextResult(JSON.parse(sql(`select public.guest_charity_place_wait_context('${r}','${token}','new')`)),'new')?.context;
  assert.ok(ctx);
  const intent={mode:'new',occurrence:ctx.occurrence,contextToken:ctx.contextToken,consent:true,party:{...guest(randomUUID()+'@example.invalid'),pillion:true}};
  const command=`select public.join_guest_charity_place_wait('${r}','${request}','${token}',${json(intent)})`;
  sql(command);
  sql(`update private.guest_event_passes set expires_at=clock_timestamp()+interval '1.5 seconds' where request_id='${request}'`);
  await a.query(`begin;select id from public.rides where id='${r}' for update`);
  assert.equal(sql(`select expires_at>clock_timestamp() from private.guest_event_passes where request_id='${request}'`),'t');
  const replay=b.query(attempt(command));
  await observe('b','a');
  const deadline=Date.now()+5_000;
  while(sql(`select expires_at<=clock_timestamp() from private.guest_event_passes where request_id='${request}'`)!=='t') {
   assert.ok(Date.now()<deadline,'pass expiry did not elapse');
  }
  await a.query('commit');
  assert.equal((JSON.parse(await replay) as Result).error,'This event pass is unavailable.');
  assert.equal(sql(`select public.guest_charity_pass_state_v2('${r}','${token}') is null`),'t');
  pass('persisted guest acknowledgement expires during a witnessed ride lock wait');
 }

 {
  const r=ride(),u=person(),ctx=prepare(r,u);
  const evidence: {event:string;eligibility:string} = JSON.parse(sql(`select jsonb_build_object('event',e.common_nonce,'eligibility',m.nonce)
    from private.charity_wait_events e cross join private.charity_wait_members m where e.ride_id='${r}' and m.member_id='${u}'`));
  const canonical=encodeCharityPlaceContext({audience:'member',mode:'new',ride:r,principal:u,...evidence,publication:null,signupSlot:null,helperPass:null});
  assert.equal(createHash('sha256').update(canonical,'utf8').digest('hex'),ctx.contextToken);
  pass('live context digest agrees with the frozen TypeScript encoding');
 }
 {
  const r=ride(),u=person();
  sql(actor(u)+`select public.sign_up_charity('${r}',false,false,0,'','BBQ','')`);
  const {req}=pending(r,u,true);
  await a.query(`begin;select id from auth.users where id='${u}' for update`);
  await b.query(`begin;delete from public.charity_signups where ride_id='${r}' and member_id='${u}'`);
  const erasure=a.query(`delete from auth.users where id='${u}'`);
  await observe('a','b');
  await b.query('commit'); await erasure; await a.query('commit');
  assert.equal(sql(`select (select count(*) from private.charity_wait_members where member_id='${u}')+
    (select count(*) from private.charity_wait_slots where member_id='${u}')+
    (select count(*) from private.charity_wait_requests where id='${req}')+
    (select count(*) from private.charity_wait_operations where request_id='${req}')`),'0');
  pass('slot deletion skips auth ancestor already locked by erasure');
 }
 {
  const r=ride(),request=randomUUID(),token=randomUUID().replaceAll('-','').repeat(2);
  const ctx=readAdmissionContextResult(JSON.parse(sql(`select public.guest_charity_place_wait_context('${r}','${token}','new')`)),'new')?.context;
  assert.ok(ctx);
  const intent={mode:'new',occurrence:ctx.occurrence,contextToken:ctx.contextToken,consent:true,party:{...guest(randomUUID()+'@example.invalid'),pillion:true}};
  sql(`select public.join_guest_charity_place_wait('${r}','${request}','${token}',${json(intent)});`+cap(r,2));
  await a.query(`begin;create function pg_temp.reject_guest_receipt() returns trigger language plpgsql as $f$
    begin raise exception 'Synthetic guest receipt failure';end $f$;
    create trigger charity_wait_guest_test_rollback before insert on private.charity_wait_operations for each row execute function pg_temp.reject_guest_receipt()`);
  const guestEvidence = `select private.charity_wait_places('${r}'),(select count(*) from public.website_signups where ride_id='${r}'),
    p.signup_id is null and not p.ever_booked,w.state,w.proposal,(select count(*) from private.charity_wait_operations where request_id=w.id)
    from private.guest_event_passes p join private.charity_wait_requests w on p.request_id=w.pass_id where w.id='${request}'`;
  const before = await a.query(guestEvidence);
  assert.match(before,/^0\|0\|t\|waiting\|\{.+\}\|0$/);
  const result:Result=JSON.parse(await a.query(actor(manager)+attempt(decide(r,request))));
  assert.equal(result.error,'Synthetic guest receipt failure');
  assert.equal(await a.query(guestEvidence),before);
  await a.query('rollback');
  pass('late guest failure rolls back canonical signup, pass, request and receipt');
 }
 assert.equal(marks.length,24);
 console.log(`${marks.length} independent PostgreSQL scenarios passed`);
}
main().catch(error=>{ console.error(error);process.exitCode=1; }).finally(()=>{ for(const child of clients) child.kill(); });
