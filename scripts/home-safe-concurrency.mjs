// Run on a disposable 146+Home Safe local database. Synthetic fixtures only.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

const db = process.argv[2];
if (!/^home_safe_[a-z0-9_]+$/.test(db ?? '') || /_(?:clean|template)\d*(?:_|$)/.test(db)) {
  throw Error('Expected a disposable home_safe_* database.');
}
const host = process.env.PGHOST ?? '127.0.0.1';
const port = process.env.PGPORT ?? '54329';
const localTcp = host === '127.0.0.1' && port === '54329';
const localSocket = host.startsWith('/') && !host.startsWith('//')
  && !host.includes(',') && !host.includes('\\') && !host.includes('\0')
  && /^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535
  && statSync(host, { throwIfNoEntry: false })?.isDirectory();
if (!localTcp && !localSocket) {
  throw Error('Expected 127.0.0.1:54329 or a local Unix socket with a valid port.');
}
const psql = process.env.PSQL || 'psql';
const args = ['-XqAtw', '-h',host,'-p',port,'-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'];
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.toUpperCase().startsWith('PG')));
env.PGCLIENTENCODING = 'UTF8';
env.PGOPTIONS = '-c statement_timeout=15000 -c lock_timeout=12000 -c idle_in_transaction_session_timeout=20000';
const options = {env,windowsHide:true};
const sql = command => execFileSync(psql,[...args,'-c',command],{...options,encoding:'utf8',timeout:18000}).trim();
const quote = value => "'" + value.replaceAll("'","''") + "'";
const ids = Array.from({length:13},()=>randomUUID()).sort();
const [owner,one,two,three,board,deleteTarget,deleteOwner,lateTarget,lateOwner,early,late,rollbackFirst,rollbackLast] = ids;
const idList = ids.map(quote).join(',');
const who = member => 'reset role; set request.jwt.claim.sub='+quote(member)+'; set role authenticated;';
const now = () => sql('select clock_timestamp()');
const send = (k,recipients,when) => 'select public.send_home_safe('+quote(k)+',array['+recipients.map(quote).join(',')+']::uuid[],'+quote(when)+')';
const check = k => 'select public.home_safe_receipt('+quote(k)+')';
const block = (target,on) => 'select public.set_block('+quote(target)+','+on+')';
const suspend = target => 'select public.suspend_member_access('+quote(target)+')';
const restore = target => 'select public.restore_member_access('+quote(target)+')';
const erase = 'select public.delete_my_account()';
const accountChanged = 'Your account or access changed.';
const changed = 'Your recipients changed. Review who you’re messaging.';
const expired = 'This check-in is too old to send. Check your chats before starting again.';
const clients = [];
const marker = () => 'end_'+randomUUID();
function connection() {
  const child = spawn(psql,args,{...options,stdio:['pipe','pipe','pipe']});
  clients.push(child);
  const reader = createInterface({input:child.stdout});
  let active, stderr='';
  reader.on('line',line=>{
    if (!active) return;
    if (line!==active.end) { active.lines.push(line); return; }
    clearTimeout(active.timer);
    active.resolve(active.lines.join('\n'));
    active=undefined;
  });
  child.stderr.setEncoding('utf8').on('data',chunk=>{stderr+=chunk;});
  child.on('exit',code=>{
    if (active) {clearTimeout(active.timer);active.reject(Error('psql exit '+code+' '+stderr));active=undefined;}
  });
  return command => new Promise((resolve,reject)=>{
    assert(!active,'one pending statement per connection');
    const end=marker();
    const timer=setTimeout(()=>{child.kill();reject(Error('psql timeout for '+command+'; stdout='+active?.lines.join('|')+'; stderr='+stderr));},18000);
    active={resolve,reject,end,timer,lines:[]};
    child.stdin.write(command+";\nselect '"+end+"';\n");
  });
}

async function until(predicate,reason) {
  const deadline=Date.now()+8000;
  while(Date.now()<deadline) {if(predicate()) return; await delay(30);}
  throw Error(reason);
}
const counts = (a,k) => sql(`select json_build_array(
  (select count(*) from public.messages where author_id=${quote(a)}),
  (select count(*) from private.home_safe_requests where owner_id=${quote(a)} and request_id=${quote(k)}),
  (select count(*) from private.home_safe_items where owner_id=${quote(a)} and request_id=${quote(k)}))`);
const chatCount = (a,b) => Number(sql('select count(*) from public.conversations where direct_key='+quote([a,b].sort().join(':'))));
const scalar = (actor,command) => sql(who(actor)+command);
const receipt = (actor,k) => JSON.parse(scalar(actor,check(k)) || 'null');
const ok = result => {assert.deepEqual(Object.keys(result),['value']);return result.value;};
function fail(result,message) {assert.deepEqual(result,{error:message,code:'P0001'});}
let cases=0;
const pass = name => {cases++;console.log('PASS '+name);};
// GitHub's Ubuntu runner uses PostgreSQL 16; the local release checks also use 17.
// Keep the exact disposable database identity and reject other server majors.
assert.match(sql("select current_database() || ':' || current_setting('server_version_num')::int/10000"),new RegExp('^'+db+':(?:16|17)$'));
try {
  sql(`
    insert into auth.users(id,email,email_confirmed_at)
    select id,id||'@example.invalid',now() from unnest(array[${idList}]::uuid[]) id;
    insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
    select id,(select id from public.chapters where slug='west'),'Synthetic Home Safe','full','approved',current_date
    from unnest(array[${idList}]::uuid[]) id;
    insert into public.positions(member_id,chapter_id,role,started_on)
    select ${quote(board)},id,'secretary',current_date from public.chapters where slug='west';
  `);
  const first=connection(), second=connection();
  const pid1=Number(await first('select pg_backend_pid()'));
  const pid2=Number(await second('select pg_backend_pid()'));
  assert(Number.isInteger(pid1)&&pid1>0&&Number.isInteger(pid2)&&pid2>0&&pid1!==pid2);
  await second(`CREATE function pg_temp.try_rpc(command text) returns jsonb language plpgsql as $$
    declare value text;
    begin execute command into value; return jsonb_build_object('value',value);
    exception when others then return jsonb_build_object('error',sqlerrm,'code',sqlstate);
    end $$`);
  async function overlap(actor1,command1,actor2,command2,whileWaiting) {
    const initial=await first('begin;'+who(actor1)+command1);
    await second(who(actor2));
    const pending=second('select pg_temp.try_rpc('+quote(command2)+')');
    pending.catch(()=>{}); // Wait observation may independently time out first.
    await until(()=>sql('select '+pid1+'=any(pg_blocking_pids('+pid2+'))')==='t','Missing actual blocker for '+command2);
    if (whileWaiting) await whileWaiting();
    await first('commit');
    return {initial,result:JSON.parse(await pending)};
  }
  let k=randomUUID(), stamp=now();
  let race=await overlap(owner,send(k,[two,one],stamp),owner,send(k,[one,two],stamp));
  assert.deepEqual(JSON.parse(ok(race.result)),JSON.parse(race.initial));
  assert.deepEqual(JSON.parse(counts(owner,k)),[2,1,2]);
  pass('identical concurrent batch creates exactly two ordinary messages and one receipt');
  k=randomUUID(); stamp=now();
  race=await overlap(owner,send(k,[one],stamp),owner,send(k,[two],stamp));
  fail(race.result,'This check-in request was already used for different details.');
  assert.deepEqual(JSON.parse(counts(owner,k)),[3,1,1]);
  pass('concurrent changed audience cannot add a message or receipt');
  k=randomUUID(); stamp=now();
  race=await overlap(owner,send(k,[one],stamp),owner,check(k));
  assert.deepEqual(JSON.parse(ok(race.result)),JSON.parse(race.initial));
  pass('check waits for the in-flight send and returns its committed receipt');
  k=randomUUID();
  race=await overlap(owner,check(k),owner,send(k,[one],now()));
  assert.equal(race.initial,''); assert.equal(JSON.parse(ok(race.result)).total,1);
  pass('missing check can precede a later successful send with the same key');

  k=randomUUID();
  const beforeBlock=JSON.parse(counts(owner,k))[0];
  race=await overlap(two,block(owner,true),owner,send(k,[one,two],now()));
  fail(race.result,changed);
  assert.deepEqual(JSON.parse(counts(owner,k)),[beforeBlock,0,0]);
  scalar(two,block(owner,false));
  pass('reverse block commits first and refuses the whole batch');
  k=randomUUID();
  race=await overlap(owner,send(k,[two],now()),two,block(owner,true));
  ok(race.result);
  assert.deepEqual(receipt(owner,k).items,[{recipient_id:null,conversation_id:null,message_id:null,outcome:'unavailable'}]);
  assert.equal(JSON.parse(counts(owner,k))[0],beforeBlock+1);
  scalar(two,block(owner,false));
  pass('send commits first, later block redacts the reference and preserves its ordinary message');

  k=randomUUID();
  race=await overlap(board,suspend(two),owner,send(k,[one,two],now()));
  fail(race.result,changed); assert.equal(receipt(owner,k),null);
  scalar(board,restore(two));
  pass('actual suspension RPC wins the target member lock');
  k=randomUUID();
  race=await overlap(owner,send(k,[two],now()),board,suspend(two));
  ok(race.result); assert.equal(receipt(owner,k).items[0].outcome,'unavailable');
  scalar(board,restore(two));
  pass('target suspension waits for already-sending transaction');
  k=randomUUID();
  race=await overlap(board,suspend(owner),owner,send(k,[one],now()));
  fail(race.result,'Only approved members can do that.');
  scalar(board,restore(owner)); assert.equal(receipt(owner,k),null);
  pass('sender suspension is rechecked after waiting for member authority');
  race=await overlap(board,suspend(three),three,block(owner,true));
  fail(race.result,'Only approved members can do that.');
  scalar(board,restore(three));
  assert.equal(sql('select count(*) from public.member_blocks where blocker_id='+quote(three)),'0');
  pass('ordinary set_block rechecks current caller authority after waiting');

  k=randomUUID();
  race=await overlap(deleteTarget,erase,owner,send(k,[one,deleteTarget],now()));
  fail(race.result,changed); assert.equal(receipt(owner,k),null);
  pass('target account deletion wins before send despite retained member row');
  k=randomUUID();
  race=await overlap(owner,send(k,[lateTarget],now()),lateTarget,erase);
  ok(race.result); assert.equal(receipt(owner,k).items[0].outcome,'unavailable');
  pass('target deletion waits for send then permanently nulls recipient reference');
  k=randomUUID();
  race=await overlap(deleteOwner,erase,deleteOwner,send(k,[one],now()));
  fail(race.result,accountChanged);assert.deepEqual(JSON.parse(counts(deleteOwner,k)),[0,0,0]);
  pass('deleted sender token cannot recreate an owner or request');
  k=randomUUID();
  race=await overlap(lateOwner,send(k,[one],now()),lateOwner,erase);
  ok(race.result); assert.deepEqual(JSON.parse(counts(lateOwner,k)),[0,0,0]);
  pass('sender erasure waits then clears receipt, references and ordinary unreported message');

  // A gate that really holds the pair, without creating a block or ordinary chat.
  const nearExpiry=()=>sql("select date_trunc('milliseconds',clock_timestamp()-interval '30 minutes'+interval '2 seconds')");
  const expireAtGate=t=>async()=>{
    assert.equal(sql("select clock_timestamp() <= "+quote(t)+"::timestamptz + interval '30 minutes'"),'t','request must still be fresh when blocked');
    await until(()=>sql("select clock_timestamp() > "+quote(t)+"::timestamptz + interval '30 minutes'")==='t','Deadline did not cross while blocked');
  };
  k=randomUUID(); stamp=nearExpiry();
  race=await overlap(owner,send(k,[two],stamp),owner,send(k,[two],stamp),expireAtGate(stamp));
  assert.deepEqual(JSON.parse(ok(race.result)),JSON.parse(race.initial));
  assert.deepEqual(JSON.parse(counts(owner,k)).slice(1),[1,1]);
  pass('exact queued replay returns the saved receipt after the freshness window closes');
  k=randomUUID(); stamp=nearExpiry();
  race=await overlap(late,block(owner,false),owner,send(k,[early,late],stamp),expireAtGate(stamp));
  fail(race.result,expired);assert.equal(receipt(owner,k),null);
  assert.equal(chatCount(owner,early)+chatCount(owner,late),0);
  pass('wall clock crosses first-send deadline while waiting on final pair');
  k=randomUUID(); stamp=nearExpiry();
  const initialMessages=JSON.parse(counts(owner,k))[0];
  // The ordinary generic DM helper has no pair gate. Its uncommitted direct_key makes
  // the new batch wait when it reaches the second recipient, after its first ordinary send.
  race=await overlap(rollbackLast,'select public.open_direct_chat('+quote(owner)+')',owner,
    send(k,[rollbackFirst,rollbackLast],stamp),expireAtGate(stamp));
  fail(race.result,expired); assert.deepEqual(JSON.parse(counts(owner,k)),[initialMessages,0,0]);
  assert.equal(chatCount(owner,rollbackFirst),0);assert.equal(chatCount(owner,rollbackLast),1);
  pass('late ordinary last-chat wait rolls back first provisional chat, both messages and receipt');
  // Stage an unreadable ordinary DM as a historical fixture. The first, valid sorted
  // target has already been written when open_direct_chat waits on the final direct_key.
  // The ordinary send_message authority must still be able to reject that last chat.
  k=randomUUID(); stamp=now();
  const lastPair=[owner,late].sort().join(':');
  const stageUnreadable='select public.open_direct_chat('+quote(owner)+'); reset role; '+
    'delete from public.conversation_members where member_id='+quote(owner)+
    ' and conversation_id=(select id from public.conversations where direct_key='+quote(lastPair)+')';
  race=await overlap(late,stageUnreadable,owner,send(k,[early,late],stamp));
  fail(race.result,'That’s a private chat.');
  assert.deepEqual(JSON.parse(counts(owner,k)),[initialMessages,0,0]);
  assert.equal(chatCount(owner,early),0);assert.equal(chatCount(owner,late),1);
  pass('last ordinary send refuses unreadable historical DM and fully rolls back first target');
  k=randomUUID(); stamp=now();
  const mixed=(rooms,t)=>'select public.send_home_safe_v2('+quote(k)+',array['+quote(one)+']::uuid[],array['+
    rooms.map(quote).join(',')+'],'+quote(t)+')';
  race=await overlap(owner,mixed(['family','club'],stamp),owner,mixed(['club','family'],stamp));
  assert.deepEqual(JSON.parse(ok(race.result)),JSON.parse(race.initial));
  assert.deepEqual(JSON.parse(counts(owner,k)),[initialMessages+3,1,3]);
  pass('simultaneous mixed sends create exactly one DM and one message in each selected room');
  k=randomUUID(); stamp=nearExpiry();
  race=await overlap(board,"reset role; select id from public.conversations where kind='family' for update",
    owner,mixed(['club','family'],stamp),expireAtGate(stamp));
  fail(race.result,expired);
  assert.deepEqual(JSON.parse(counts(owner,k)),[initialMessages+3,0,0]);
  pass('late room lock rolls back the earlier direct message and Whole club post at expiry');
  console.log(cases+' observed overlapping lock waits passed');
} finally {
  for(const child of clients) child.kill();
  // Only this run's random accounts, synthetic position and their private conversations.
  sql(`
    begin;
    delete from public.positions where member_id=${quote(board)} and role='secretary';
    delete from public.conversations where kind='direct'
      and split_part(direct_key,':',1)=any(array[${idList}])
      and split_part(direct_key,':',2)=any(array[${idList}]);
    delete from auth.users where id in (${idList});
    delete from public.members where id in (${idList});
    commit;
  `);
}
