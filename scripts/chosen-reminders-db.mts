import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ChoiceSnapshot, ChoiceWrite } from '../src/domain/chosenReminders';

type Claim = { openKey: string; expiresAt: number; sound: string; tokens: string[] };
type Envelope = { claims: Claim[] };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const lit = (s: string) => "'" + s.replaceAll("'", "''") + "'";
const asMember = (me: string) => `set role authenticated; set request.jwt.claim.sub=${lit(me)};`;
const readSql = (key?: string) => `select public.my_chosen_reminders(${key ? lit(key) : 'null'});`;
const writeSql = (s: ChoiceSnapshot, category: string, enabled: boolean) =>
  `select public.set_chosen_reminder(${lit(category)},${enabled},${lit(s.consentEpoch)},${s.revision});`;
const claimSql = (day: string) =>
  `select private.take_chosen_due_at((date ${lit(day)}+time '09:01') at time zone 'Australia/Melbourne');`;
const flags = "set plpgsql.check_asserts=on;set client_min_messages=warning;";
function connect(database: string) {
  assert.match(database,/^chosen_reminders_1204_[a-z0-9_]+$/);
  const host = process.env.PGHOST ?? '127.0.0.1';
  assert.ok(host === '127.0.0.1' || host === 'localhost' || host.startsWith('/'));
  const bin = process.env.PSQL ?? 'psql';
  const args = ['-X','-qAt','-v','ON_ERROR_STOP=1','-h',host,'-p',process.env.PGPORT ?? '54329','-U','postgres','-d',database];
  const options = { encoding:'utf8' as const, windowsHide:true, env:{ ...process.env, PGCLIENTENCODING:'UTF8' } };
  const sql = (input: string) => execFileSync(bin,args,{...options,input:flags+input,stdio:['pipe','pipe','pipe']}).trim();
  assert.equal(sql("select current_setting('plpgsql.check_asserts')"),'on');
  return { sql, bin, args, options };
}
type Connection = ReturnType<typeof connect>;
type Source = 'service' | 'borrowed' | 'both';
function member(db: Connection) {
  const me=randomUUID();
  db.sql(`begin;insert into auth.users(id) values(${lit(me)});
    insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
    values(${lit(me)},(select id from public.chapters where slug='west'),'D09 fixture','full','approved',current_date);commit;`);
  return me;
}
function read(db: Connection, me: string, key?: string): ChoiceSnapshot {
  return JSON.parse(db.sql(asMember(me)+readSql(key)));
}
function set(db: Connection, s: ChoiceSnapshot, category: string, enabled: boolean): ChoiceWrite {
  return JSON.parse(db.sql(asMember(s.memberId)+writeSql(s,category,enabled)));
}
function register(db: Connection, me: string, token: string) {
  db.sql(asMember(me)+`select public.register_push_device(${lit(token)},'ios');`);
}
function gates(db: Connection, day: string) {
  db.sql(`update private.chosen_reminder_gate set first_club_day=${lit(day)};
    insert into private.app_settings(key,value) values('push_enabled','true')
    on conflict(key) do update set value=excluded.value;`);
}
function fixture(db: Connection, day: string, source: Source, device=true) {
  const me=member(db), bike=randomUUID(), book=randomUUID(), task=randomUUID(), item=randomUUID(), loan=randomUUID();
  let choice=read(db,me), lender='';
  if (source !== 'borrowed') {
    db.sql(`begin;insert into public.bikes(id,member_id,make,model) values(${lit(bike)},${lit(me)},'Fixture','Bike');
      insert into public.bike_maintenance_books(id,owner_id,bike_id,make,model) values(${lit(book)},${lit(me)},${lit(bike)},'Fixture','Bike');
      insert into public.bike_maintenance_tasks(id,book_id,title,due_on) values(${lit(task)},${lit(book)},'Fixture task',${lit(day)});commit;`);
    choice=set(db,choice,'service',true).snapshot;
  }
  if (source !== 'service') {
    lender=member(db);
    db.sql(`begin;insert into public.lending_items(id,owner_id,title,category,state) values(${lit(item)},${lit(lender)},'Fixture item','tools','listed');
      insert into public.lending_loans(id,item_id,owner_id,borrower_id,item_revision,due_on,state,handed_over_at)
      values(${lit(loan)},${lit(item)},${lit(lender)},${lit(me)},1,${lit(day)},'out',now());commit;`);
    choice=set(db,choice,'borrowed',true).snapshot;
  }
  db.sql(`update private.chosen_reminder_prefs set
    service_enabled_at=case when service_enabled_at is not null then '2000-01-01'::timestamptz end,
    borrowed_enabled_at=case when borrowed_enabled_at is not null then '2000-01-01'::timestamptz end where member_id=${lit(me)}`);
  const token=`ExpoPushToken[fixture_${me}]`;
  if (device) register(db,me,token);
  return {me,choice,bike,task,book,item,loan,lender,token};
}
function claim(db: Connection, day: string): Envelope {
  return JSON.parse(db.sql(claimSql(day)));
}
function checkClaim(c: Claim) {
  assert.deepEqual(Object.keys(c).sort(),['expiresAt','openKey','sound','tokens']);
  assert.match(c.openKey,uuid);
  assert.ok(Number.isSafeInteger(c.expiresAt));
  assert.ok(['harley','sportbike','redline','flyby','indian','plain'].includes(c.sound));
  assert.ok(c.tokens.length>0 && c.tokens.length<=5);
}
function claimedDay(db: Connection, me: string) {
  return db.sql(`select last_claimed_day from private.chosen_reminder_prefs where member_id=${lit(me)};`);
}

// Task 3 consumes the real SQL envelope and these independently known six destinations.
export function chosenTokenFixture(database: string, day='2042-03-03') {
  const db=connect(database);
  gates(db,day);
  const a=fixture(db,day,'service',false), b=fixture(db,day,'service',false), c=fixture(db,day,'service',false);
  const suffix=randomUUID().replaceAll('-','');
  const tokens=[`ExpoPushToken[${'x'.repeat(209)}${suffix}]`,`ExponentPushToken[A_${suffix}]`,
    `ExponentPushToken[B-${suffix}]`,`${suffix.slice(0,8)}-Z7B9-vA92-19Yz-${suffix.slice(-12)}`,
    `ExpoPushToken[C${suffix}]`,`ExpoPushToken[F${suffix}]`];
  assert.equal(Buffer.byteLength(tokens[0]),256);
  const unusable=['',' ',tokens[0].replace(']','a]'),'ExpoPushToken[broken','ExpoPushToken[bad]\n'];
  function seed(me: string, token: string, seconds: number) {
    db.sql(`insert into public.push_devices(member_id,token,platform,updated_at)
      values(${lit(me)},${lit(token)},'ios','2030-01-01'::timestamptz+${seconds}*interval '1 second')
      on conflict(token) do update set member_id=excluded.member_id,updated_at=excluded.updated_at;`);
  }
  // The second/third rows tie and their ASCII token order determines rank.
  tokens.forEach((t,i)=>seed(a.me,t,[20,19,19,18,17,16][i]));
  unusable.forEach((t,i)=>seed(a.me,t,50+i));
  seed(b.me,'broken-'+suffix,99);
  register(db,c.me,c.token);
  const envelope=claim(db,day);
  assert.deepEqual(Object.keys(envelope),['claims']);
  envelope.claims.forEach(checkClaim);
  assert.equal(envelope.claims.length,2);
  const expected=[tokens.slice(0,5),[c.token]];
  assert.deepEqual(envelope.claims.map(row=>row.tokens).sort((l,r)=>r.length-l.length),expected);
  assert.equal(claimedDay(db,b.me),'');
  register(db,b.me,b.token);
  assert.deepEqual(claim(db,day).claims.map(row=>row.tokens),[[b.token]]);
  assert.equal(claimedDay(db,b.me),day);
  return {envelope,expectedTokens:expected.flat()};
}

// Each server instance binds a synthetic authenticated identity. The loopback port does not accept a caller-supplied owner.
export async function chosenRpcAdapter(database: string, actor?: string) {
  const db=connect(database);
  const memberId=actor ?? member(db);
  assert.match(memberId,uuid);
  const server=createServer(async (req,res)=>{
    try {
      if (req.method!=='POST') { res.writeHead(405).end(); return; }
      const chunks: Buffer[]=[];
      let bytes=0;
      for await (const value of req) {
        const chunk=Buffer.from(value);
        bytes+=chunk.length;
        if (bytes>4096) throw new Error('oversized');
        chunks.push(chunk);
      }
      const body=JSON.parse(Buffer.concat(chunks).toString()) as Record<string,unknown>;
      let query: string;
      if (req.url==='/rest/v1/rpc/my_chosen_reminders') {
        assert.ok(Object.keys(body).every(k=>k==='p_open_key'));
        const k=body.p_open_key;
        assert.ok(k==null || typeof k==='string' && uuid.test(k));
        query=readSql(k ?? undefined);
      } else if (req.url==='/rest/v1/rpc/set_chosen_reminder') {
        const {p_category,p_enabled,p_expected_epoch,p_expected_revision}=body;
        assert.deepEqual(Object.keys(body).sort(),['p_category','p_enabled','p_expected_epoch','p_expected_revision']);
        assert.ok(typeof p_category==='string' && typeof p_enabled==='boolean' && typeof p_expected_epoch==='string');
        assert.ok(typeof p_expected_revision==='number' && Number.isSafeInteger(p_expected_revision));
        query=`select public.set_chosen_reminder(${lit(p_category)},${p_enabled},${lit(p_expected_epoch)},${p_expected_revision});`;
      } else { res.writeHead(404).end(); return; }
      const data=db.sql(asMember(memberId)+query);
      res.writeHead(200,{'content-type':'application/json'}).end(data);
    } catch {
      res.writeHead(400,{'content-type':'application/json'}).end('{"message":"RPC refused"}');
    }
  });
  await new Promise<void>((done,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',done);});
  const address=server.address();
  assert.ok(address && typeof address!=='string');
  return {memberId,url:`http://127.0.0.1:${address.port}`,close:()=>new Promise<void>((done,reject)=>{
    server.close(err=>err?reject(err):done());
  })};
}

async function checkAdapter(database: string,db: Connection) {
  const adapter=await chosenRpcAdapter(database);
  try {
    const post=async (name: string,body: object)=>{
      const response=await fetch(adapter.url+'/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(body)});
      assert.equal(response.status,200);
      return response.json();
    };
    const initial=read(db,adapter.memberId);
    assert.deepEqual(await post('my_chosen_reminders',{p_open_key:null}),initial);
    const cmd={p_category:'service',p_enabled:true,p_expected_epoch:initial.consentEpoch,p_expected_revision:0};
    const saved=await post('set_chosen_reminder',cmd);
    const current=read(db,adapter.memberId);
    assert.deepEqual(saved,{outcome:'saved',snapshot:current});
    assert.deepEqual(await post('set_chosen_reminder',cmd),{outcome:'conflict',snapshot:current});
    assert.equal((await fetch(adapter.url+'/rest/v1/rpc/my_chosen_reminders',{method:'POST',body:JSON.stringify({memberId:randomUUID()})})).status,400);
  } finally { await adapter.close(); }
}

const poll = "set role service_role;select public.take_chosen_due_reminders();";
function session(db: Connection, query: string, held=false) {
  const name='d09_'+randomUUID();
  const child=spawn(db.bin,db.args,{...db.options,stdio:['pipe','pipe','pipe']});
  let out='',err='';
  child.stdout.setEncoding('utf8').on('data',(s:string)=>{out+=s;});
  child.stderr.setEncoding('utf8').on('data',(s:string)=>{err+=s;});
  const exit=new Promise<number|null>((done,reject)=>{child.once('error',reject);child.once('close',done);});
  child.stdin.write(flags+`set application_name=${lit(name)};set statement_timeout='20s';set lock_timeout='17s';begin;\n${query}\n`);
  if (held) child.stdin.write('\\echo D09_HELD\n'); else child.stdin.end('commit;\n');
  return {name,child,exit,output:()=>out.trim().replace(/\s*D09_HELD\s*$/,''),held:()=>out.includes('D09_HELD'),error:()=>err};
}
type Session=ReturnType<typeof session>;
async function until(test:()=>boolean, why:string) {
  const end=Date.now()+10000;
  while (Date.now()<end) {
    if (test()) return;
    await new Promise(r=>setTimeout(r,25));
  }
  throw new Error(why);
}
function terminate(s: Session|undefined) { if (s && s.child.exitCode===null) s.child.kill(); }
async function holder(db:Connection,query:string) {
  const a=session(db,query,true);
  try {
    await until(()=>a.held()||a.child.exitCode!==null,'holder did not reach the barrier');
    assert.ok(a.held(),a.error());
    return a;
  } catch (error) { terminate(a); throw error; }
}
async function release(a:Session,sql='') {
  a.child.stdin.end(sql+'\ncommit;\n');
  assert.equal(await a.exit,0,a.error());
}
async function blocked(db:Connection,a:Session,b:Session) {
  await until(()=>db.sql(`select exists(select from pg_stat_activity a join pg_stat_activity b
    on a.pid=any(pg_blocking_pids(b.pid)) where a.application_name=${lit(a.name)}
    and b.application_name=${lit(b.name)} and b.wait_event_type='Lock');`)==='t','no observed blocker/waiter pair: '+b.error());
}
async function overlap(db:Connection,first:string,second:string, beforeRelease='',refusal=false) {
  const a=await holder(db,first);
  let b:Session|undefined;
  try {
    b=session(db,second);
    await blocked(db,a,b);
    await release(a,beforeRelease);
    const exit=await b.exit;
    if (refusal) {assert.notEqual(exit,0);assert.match(b.error(),/D09_ACCOUNT/);}
    else assert.equal(exit,0,b.error());
    return [a.output(),b.output()];
  } finally {terminate(a);terminate(b);}
}
async function skip(db:Connection,first:string,me:string) {
  const a=await holder(db,first);
  try {
    // NOWAIT observes the exact row lock while the other poll returns before its release.
    db.sql(`do $$ begin begin perform from private.chosen_reminder_prefs where member_id=${lit(me)} for update nowait;
      raise exception 'expected held preference lock'; exception when lock_not_available then null; end;end $$;`);
    assert.deepEqual(JSON.parse(db.sql(poll)),{claims:[]});
    await release(a);
    return a.output();
  } finally {terminate(a);}
}
const fixedClock=(instant:string)=>`create or replace function private.chosen_now() returns timestamptz
  language sql volatile set search_path='' as $$ select ${instant} $$;`;
function pinClock(db:Connection,day:string) {
  db.sql(fixedClock(`(date ${lit(day)}+time '09:01') at time zone 'Australia/Melbourne'`));
}
function ddl(db:Connection,fn:string) { return db.sql(`select pg_get_functiondef(${lit(fn)}::regprocedure)`); }
function boundary(db:Connection) {
  const lock=59421567;
  // Rename the real implementation, retaining its owner-only ACL. The temporary wrapper blocks
  // *before* invoking its VOLATILE SQL command. DDL installation and removal are atomic.
  db.sql(`begin;alter function private.chosen_finish_claims(uuid[],timestamptz) rename to d09_real_finish;
    create function private.chosen_finish_claims(locked_ids uuid[],p_test_at timestamptz) returns jsonb
    language plpgsql volatile set search_path='' as $$ begin
      perform pg_advisory_xact_lock(${lock});
      return private.d09_real_finish(locked_ids,p_test_at);
    end $$;
    revoke all on function private.chosen_finish_claims(uuid[],timestamptz) from public,anon,authenticated,service_role;commit;`);
  return {lockSql:`select pg_advisory_xact_lock(${lock});`,restore:()=>db.sql(`begin;
    drop function private.chosen_finish_claims(uuid[],timestamptz);
    alter function private.d09_real_finish(uuid[],timestamptz) rename to chosen_finish_claims;commit;`)};
}
const sourceChanges=['complete','return','block','reassignBike','transfer'] as const;
type SourceChange=typeof sourceChanges[number];
function sourceMutation(event:SourceChange, f:ReturnType<typeof fixture>, recipient:string) {
  switch(event) {
    case 'complete': return `update public.bike_maintenance_tasks set completed_at=now() where id=${lit(f.task)};`;
    case 'return': return `update public.lending_loans set state='returned',returned_at=now() where id=${lit(f.loan)};`;
    case 'block': return `insert into public.member_blocks(blocker_id,blocked_id) values(${lit(f.me)},${lit(f.lender)});`;
    case 'reassignBike': return `update public.bikes set member_id=${lit(recipient)} where id=${lit(f.bike)};`;
    case 'transfer': return asMember(recipient)+`select public.register_push_device(${lit(f.token)},'android');reset role;`;
  }
}
async function races(db:Connection) {
  const day='2044-04-17';
  const empty={claims:[]};
  const clock=ddl(db,'private.chosen_now()');
  const final=ddl(db,'private.chosen_finish_claims(uuid[],timestamptz)');
  try {
    gates(db,day);
    pinClock(db,day);
    const me=member(db), s=read(db,me), cmd=asMember(me)+writeSql(s,'service',true);
    const [saved,conflict]=await overlap(db,cmd,cmd);
    assert.deepEqual(JSON.parse(saved),{outcome:'saved',snapshot:read(db,me)});
    assert.deepEqual(JSON.parse(conflict),{outcome:'conflict',snapshot:read(db,me)});
    console.log('PASS observed competing first saves with the same desired value');
    const first=fixture(db,day,'both');
    const once=JSON.parse(await skip(db,poll,first.me)) as Envelope;
    assert.deepEqual(once.claims.map(c=>c.tokens),[[first.token]]);
    assert.deepEqual(JSON.parse(db.sql(poll)),empty);
    console.log('PASS observed overlapping polls skip the held claim and deduplicate both categories');
    const off=fixture(db,day,'service');
    const withdrew=JSON.parse(await skip(db,asMember(off.me)+writeSql(off.choice,'service',false),off.me));
    assert.equal(withdrew.outcome,'saved');
    assert.deepEqual(JSON.parse(db.sql(poll)),empty);
    assert.equal(claimedDay(db,off.me),'');
    const after=fixture(db,day,'service');
    const [handed,withdrawn]=await overlap(db,poll,asMember(after.me)+writeSql(after.choice,'service',false));
    assert.deepEqual(JSON.parse(handed).claims.map((c:Claim)=>c.tokens),[[after.token]]);
    assert.equal(JSON.parse(withdrawn).snapshot.service,false);
    assert.equal(claimedDay(db,after.me),day);
    assert.equal(read(db,after.me,JSON.parse(handed).claims[0].openKey).tap,'unavailable');
    console.log('PASS withdrawal/claim in both commit orders, retaining the already-claimed day');
    const erase=(id:string)=>`delete from auth.users where id=${lit(id)};`;
    const checkErased=(id:string)=>{
      assert.equal(db.sql(`select not exists(select from private.chosen_reminder_authority where member_id=${lit(id)})
        and not exists(select from private.chosen_reminder_prefs where member_id=${lit(id)})
        and exists(select from public.members where id=${lit(id)});`),'t');
    };
    const removing=fixture(db,day,'service');
    await overlap(db,erase(removing.me),asMember(removing.me)+writeSql(removing.choice,'service',false),'',true);
    checkErased(removing.me);
    const written=fixture(db,day,'service');
    const [lastSave]=await overlap(db,asMember(written.me)+writeSql(written.choice,'service',false),erase(written.me));
    assert.equal(JSON.parse(lastSave).outcome,'saved');
    checkErased(written.me);
    const erasedFirst=fixture(db,day,'service');
    await skip(db,erase(erasedFirst.me),erasedFirst.me);
    checkErased(erasedFirst.me);
    assert.deepEqual(JSON.parse(db.sql(poll)),empty);
    const claimedFirst=fixture(db,day,'service');
    const [already]=await overlap(db,poll,erase(claimedFirst.me));
    assert.deepEqual(JSON.parse(already).claims.map((c:Claim)=>c.tokens),[[claimedFirst.token]]);
    checkErased(claimedFirst.me);
    console.log('PASS observed auth erasure versus a write and claim in both orders, including retained roster');
    const barrier=boundary(db);
    try {
      for (const event of [...sourceChanges,'master','gate','clock'] as const) {
        const f=fixture(db,day,event==='return'||event==='block'?'borrowed':'service');
        const recipient=member(db);
        const mutation=event==='master' ? "update private.app_settings set value='false' where key='push_enabled';"
          : event==='gate' ? 'update private.chosen_reminder_gate set first_club_day=null;'
          : event==='clock' ? fixedClock(`(date ${lit(day)}+time '09:15') at time zone 'Australia/Melbourne'`)
          : sourceMutation(event,f,recipient);
        const [,result]=await overlap(db,barrier.lockSql,poll,mutation);
        assert.deepEqual(JSON.parse(result),empty);
        assert.equal(claimedDay(db,f.me),'');
        // Retire this fixture so restoring its gate or clock cannot qualify it for a later schedule.
        set(db,read(db,f.me),event==='return'||event==='block'?'borrowed':'service',false);
        gates(db,day);
        pinClock(db,day);
        console.log('PASS observed commit before the final SQL statement:',event);
      }
    } finally {barrier.restore();}
    assert.equal(ddl(db,'private.chosen_finish_claims(uuid[],timestamptz)'),final);
    for (const event of sourceChanges) {
      const f=fixture(db,day,event==='return'||event==='block'?'borrowed':'service');
      const recipient=member(db);
      const a=await holder(db,poll);
      try {
        const out=JSON.parse(a.output()) as Envelope;
        assert.deepEqual(out.claims.map(c=>c.tokens),[[f.token]]);
        db.sql(sourceMutation(event,f,recipient));
        await release(a);
        assert.equal(claimedDay(db,f.me),day);
        // Transferring a destination leaves the original account's still-due source intact.
        assert.equal(read(db,f.me,out.claims[0].openKey).tap,event==='transfer'?'accepted':'unavailable');
        assert.equal(read(db,recipient,out.claims[0].openKey).tap,'unavailable');
        assert.deepEqual(JSON.parse(db.sql(poll)),empty);
      } finally {terminate(a);}
      console.log('PASS source change after the final SQL statement retains the issued claim:',event);
    }
    for (const existing of [false,true]) {
      const owner=member(db);
      let orig=read(db,owner);
      if (existing) orig=set(db,orig,'service',false).snapshot;
      for (const approval of ['suspended','approved']) {
        db.sql(`update public.members set approval=${lit(approval)} where id=${lit(owner)};`);
      }
      const current=read(db,owner);
      assert.notEqual(current.consentEpoch,orig.consentEpoch);
      assert.deepEqual(set(db,orig,'service',true),{outcome:'conflict',snapshot:current});
      assert.equal(db.sql(`select count(*) from private.chosen_reminder_prefs where member_id=${lit(owner)}`),existing?'1':'0');
      assert.equal(set(db,current,'service',true).outcome,'saved');
    }
    console.log('PASS delayed commands after committed revoke and restore with absent/all-Off preferences');
  } finally {db.sql(clock);}
  assert.equal(ddl(db,'private.chosen_now()'),clock);
}

function limits(db:Connection) {
  const day='2043-02-20';
  gates(db,day);
  const all=Array.from({length:23},()=>fixture(db,day,'service',false)).sort((a,b)=>a.me < b.me ? -1 : 1);
  const bad=all.slice(0,11), good=all.slice(11);
  for (const f of bad) register(db,f.me,'unusable-'+f.me);
  for (const f of good) register(db,f.me,f.token);
  const first=claim(db,day),second=claim(db,day);
  assert.deepEqual(first.claims.flatMap(row=>row.tokens).sort(),good.slice(0,10).map(f=>f.token).sort());
  assert.deepEqual(second.claims.flatMap(row=>row.tokens).sort(),good.slice(10).map(f=>f.token).sort());
  assert.deepEqual(claim(db,day),{claims:[]});
  for (const f of bad) assert.equal(claimedDay(db,f.me),'');
  console.log('PASS eleven earlier unusable phones cannot occupy the ten account slots, then two remain');
}
function lifecycle(db:Connection) {
  const day=db.sql('select private.club_date(clock_timestamp());');
  gates(db,day);
  const a=fixture(db,day,'both',false),b=fixture(db,day,'service',false);
  register(db,a.me,a.token);
  const first=claim(db,day).claims;
  assert.deepEqual(first.map(c=>c.tokens),[[a.token]]);
  assert.equal(read(db,a.me,first[0].openKey).tap,'accepted');
  register(db,b.me,a.token);
  const second=claim(db,day).claims;
  assert.deepEqual(second.map(c=>c.tokens),[[a.token]]);
  assert.notEqual(first[0].openKey,second[0].openKey);
  assert.equal(read(db,b.me,first[0].openKey).tap,'unavailable');
  assert.equal(read(db,a.me,second[0].openKey).tap,'unavailable');
  assert.equal(read(db,b.me,second[0].openKey).tap,'accepted');
  assert.equal(claimedDay(db,a.me),day);
  assert.equal(claimedDay(db,b.me),day);
  assert.deepEqual(claim(db,day),{claims:[]});
  set(db,read(db,b.me),'service',true);
  assert.equal(read(db,b.me,second[0].openKey).tap,'unavailable');
  assert.equal(claimedDay(db,b.me),day);
  const tomorrow=db.sql(`select date ${lit(day)}+1;`);
  register(db,a.me,a.token);
  assert.deepEqual(claim(db,tomorrow),{claims:[]});
  db.sql(`update public.bike_maintenance_tasks set due_on=${lit(tomorrow)} where id=${lit(a.task)};`);
  assert.deepEqual(claim(db,tomorrow).claims.map(c=>c.tokens),[[a.token]]);
  console.log('PASS registration transfers between accounts, caller-bound tap, retirement, next-day date partition');

  for (const [clubDay,start] of [['2040-01-12','2040-01-11T22:00:00Z'],['2040-07-12','2040-07-11T23:00:00Z']]) {
    const f=fixture(db,clubDay,'service');
    const take=(offset:number):Envelope=>JSON.parse(db.sql(`select private.take_chosen_due_at(${lit(start)}::timestamptz+${offset}*interval '1 millisecond');`));
    const stamp=(offset:number)=>db.sql(`update private.chosen_reminder_prefs set service_enabled_at=
      ${lit(start)}::timestamptz+${offset}*interval '1 millisecond' where member_id=${lit(f.me)};`);
    gates(db,clubDay);
    assert.deepEqual(take(-1),{claims:[]});
    assert.deepEqual(take(900000),{claims:[]});
    stamp(0);assert.deepEqual(take(0),{claims:[]});
    stamp(1);assert.deepEqual(take(899999),{claims:[]});
    stamp(-1);
    const claims=take(899999).claims;
    assert.deepEqual(claims.map(c=>c.tokens),[[f.token]]);
    assert.equal(claims[0].expiresAt,Date.parse(start)/1000+900);
    assert.deepEqual(take(899999),{claims:[]});
  }
  console.log('PASS AEDT/AEST last eligible millisecond, exclusive opt-in cutoff and absolute expiry');
}

async function main(database:string) {
  const db=connect(database);
  const master=db.sql("select coalesce((select to_json(value)::text from private.app_settings where key='push_enabled'),'null')");
  const gate=db.sql("select coalesce(to_json(first_club_day)::text,'null') from private.chosen_reminder_gate");
  const outbox=db.sql('select count(*) from private.push_outbox');
  try {
    await checkAdapter(database,db);
    console.log('PASS loopback read and two set outcomes match PostgreSQL role-bound results');
    const fixtureDay = '2042-03-03';
    const { envelope, expectedTokens } = chosenTokenFixture(database, fixtureDay);
    const sqlFixtureAtMs = Date.parse(fixtureDay + 'T09:01:00+11:00');
    console.log('PASS noisy, unregistered and healthy destinations returned exactly five plus one and allowed later registration');
    // Supply the real worker JSON at the SDK's HTTP boundary. Only the parent knows the expected destinations.
    const entryHarness = fileURLToPath(new URL('../src/data/chosenDuePushEntry.testkit.cjs', import.meta.url));
    const observed = execFileSync(process.execPath, ['--import', 'tsx', entryHarness], {
      input: JSON.stringify({ envelope, sqlFixtureAtMs }), encoding: 'utf8', windowsHide: true, timeout: 20_000,
    });
    const sent: { status: number; result: unknown; calls: { name: string; body: unknown }[] } = JSON.parse(observed);
    assert.equal(sent.status, 200);
    assert.deepEqual(sent.result, { enabled: true, sent: 0, failed: 0 });
    assert.deepEqual(sent.calls.map(call => call.name), ['push_take', 'take_chosen_due_reminders', 'chosen-post']);
    const messages = sent.calls[2].body;
    assert.ok(Array.isArray(messages));
    assert.deepEqual(messages.map(message => message.to).sort(), [...expectedTokens].sort());
    for (const message of messages) {
      const row = envelope.claims.find(claim => claim.tokens.includes(message.to));
      assert.ok(row);
      assert.deepEqual(message.data, { kind: 'chosen-due', openKey: row.openKey });
      assert.equal(message.expiration, row.expiresAt);
    }
    console.log('PASS real mixed-token SQL claims reached the Edge and exactly six expected destinations at the synthetic Expo POST');
    const device = await chosenRpcAdapter(database);
    try {
      const peer = await chosenRpcAdapter(database,device.memberId);
      try {
        const {settingsConflict} = await import('../src/screens/chosenRemindersDbFlow.testkit.cjs');
        await settingsConflict(device,peer);
        console.log('PASS two guarded device bearers, SQL HTTP 200 same-value losing CAS, rendered conflict, deliberate revision-bound save');
      } finally { await peer.close(); }
    } finally { await device.close(); }
    limits(db);
    lifecycle(db);
    await races(db);
    assert.equal(db.sql('select count(*) from private.push_outbox'),outbox);
    console.log('PASS incumbent outbox preserved');
  } finally {
    const previous=JSON.parse(master) as string|null;
    db.sql(previous===null ? "delete from private.app_settings where key='push_enabled'" :
      `update private.app_settings set value=${lit(previous)} where key='push_enabled'`);
    db.sql(`update private.chosen_reminder_gate set first_club_day=${gate==='null' ? 'null' : lit(JSON.parse(gate))}`);
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  await main(process.argv[2]);
}
