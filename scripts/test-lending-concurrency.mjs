// Fictional local fixtures only. node scripts/test-lending-concurrency.mjs <isolated_database>
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
const database=process.argv[2];
if(!database || !/^[a-zA-Z0-9_]+$/.test(database) || /template|clean/i.test(database))throw new Error('Name a disposable local test database, never a template.');
const psql=process.env.PSQL||'psql';
const args=['-X','-qAt','-v','ON_ERROR_STOP=1','-h',process.env.PGHOST||'127.0.0.1','-p',process.env.PGPORT||'54329','-U','postgres','-d',database];
const q=value=>`'${String(value).replaceAll("'","''")}'`;
const sql=statement=>execFileSync(psql,[...args,'-c',statement],{encoding:'utf8',windowsHide:true,timeout:20000}).trim();
const owner=randomUUID(),borrower=randomUUID(),other=randomUUID(),erasedOwner=randomUUID(),erasedBorrower=randomUUID();
const people=[owner,borrower,other,erasedOwner,erasedBorrower];const clients=[];
const input={category:'tools',title:'Synthetic concurrency kit',description:'One fictional kit.',area:'',audienceChapterId:null,state:'listed'};
const due=()=>sql("select (private.club_date()+7)::text");
const as=(actor,expression)=>`set request.jwt.claim.sub=${q(actor)};set role authenticated;select ${expression};reset role`;
const once=(actor,expression)=>JSON.parse(sql(as(actor,expression)));
const create=(actor=owner,key=randomUUID())=>`public.create_lending_item(${q(key)},${q(JSON.stringify(input))}::jsonb)`;
const request=(item,actor=borrower)=>once(actor,`public.request_lending_loan(${q(randomUUID())},${q(item)},${q(JSON.stringify({dueOn:due(),expectedItemRevision:1}))}::jsonb)`).loanId;
const act=(loan,revision,action,key=randomUUID())=>`public.act_on_lending_loan(${q(key)},${q(loan)},${revision},${q(action)},'{}'::jsonb)`;
const setState=(item,revision,state)=>`public.set_lending_item_state(${q(randomUUID())},${q(item)},${revision},${q(JSON.stringify({state}))}::jsonb)`;
function reservation(itemOwner=owner,itemBorrower=borrower) {
  const item=once(itemOwner,create(itemOwner)).itemId;assert.ok(item);const loan=request(item,itemBorrower);assert.ok(loan);
  assert.equal(once(itemOwner,act(loan,1,'accept')).state,'reserved');assert.equal(once(itemBorrower,act(loan,2,'acknowledge')).revision,3);
  return {item,loan};
}
function connection(label) {
  const name=`lending_${label}_${randomUUID()}`;const child=spawn(psql,args,{stdio:['pipe','pipe','pipe'],windowsHide:true});clients.push(child);
  let output='',failure='',waiting;
  child.stdout.on('data',chunk=>{output+=chunk;if(waiting && output.includes(waiting.marker)){const task=waiting;waiting=undefined;clearTimeout(task.timer);const end=output.indexOf(task.marker);const value=output.slice(0,end).trim();output=output.slice(end+task.marker.length).trimStart();task.resolve(value);}});
  child.stderr.on('data',chunk=>{failure+=chunk;});
  child.on('exit',code=>{if(waiting){clearTimeout(waiting.timer);waiting.reject(new Error(`${label}: psql exited ${code}: ${failure}`));waiting=undefined;}});
  const query=command=>new Promise((resolve,reject)=>{assert.equal(waiting,undefined);const marker=`end_${randomUUID()}`;
    waiting={marker,resolve,reject,timer:setTimeout(()=>{child.kill();reject(new Error(`${label}: query timed out`));},15000)};child.stdin.write(`${command};select ${q(marker)};\n`);});
  return {name,query,setup:()=>query(`set application_name=${q(name)};create function pg_temp.capture_call(cmd text) returns jsonb language plpgsql as $$ declare r jsonb;begin execute 'select '||cmd into r;return r;exception when others then return jsonb_build_object('error',sqlerrm);end $$`),
    call:(actor,expression,prefix='')=>query(`${prefix}${as(actor,`pg_temp.capture_call(${q(expression)})`)}`).then(JSON.parse)};
}
async function waitLock(name) {
  const deadline=Date.now()+10000;
  while(Date.now()<deadline){if(sql(`select count(*) from pg_stat_activity where application_name=${q(name)} and wait_event_type='Lock'`)==='1')return;await new Promise(resolve=>setTimeout(resolve,25));}
  throw new Error(`${name} did not enter a real lock wait.`);
}
try {
  sql(`insert into auth.users(id,email,email_confirmed_at) values ${people.map((id,n)=>`(${q(id)},${q(`lending-concurrency-${n}@example.invalid`)},now())`).join(',')};
    insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on) values ${people.map(id=>`(${q(id)},(select id from public.chapters where slug='west'),'Synthetic lending race','full','approved',current_date)`).join(',')}`);
  const first=connection('first'),second=connection('second'),holder=connection('holder');await first.setup();await second.setup();await holder.setup();
  // One actor/key: the second transaction waits on the exact request's advisory lock.
  const key=randomUUID();const expression=create(owner,key);const saved=await first.call(owner,expression,'begin;');
  const duplicate=second.call(owner,expression);await waitLock(second.name);await first.query('commit');assert.deepEqual(await duplicate,saved);
  assert.equal(sql(`select count(*) from private.lending_receipts where actor_id=${q(owner)} and request_id=${q(key)}`),'1');
  console.log('PASS lending: overlapping exact retries create one item and one receipt.');
  await holder.query(`begin;select pg_advisory_xact_lock(hashtextextended(${q(`lending:${owner}:${key}`)},0))`);
  const replay=second.call(owner,expression);await waitLock(second.name);sql(`update public.members set status='family' where id=${q(owner)}`);
  await holder.query('commit');assert.match((await replay).error,/Only approved/);sql(`update public.members set status='full' where id=${q(owner)}`);
  assert.deepEqual(await second.call(owner,expression),saved);
  console.log('PASS lending: completed receipt replay rechecks membership after its lock wait.');
  // Different request keys still serialize on the physical item.
  const item=once(owner,create()).itemId,a=request(item),b=request(item,other);
  const accepted=await first.call(owner,act(a,1,'accept'),'begin;');assert.equal(accepted.state,'reserved');
  const competing=second.call(owner,act(b,1,'accept'));await waitLock(second.name);await first.query('commit');assert.match((await competing).refused,/already has/);
  assert.equal(sql(`select count(*) from public.lending_loans where item_id=${q(item)} and state in('reserved','out','return_claimed')`),'1');
  console.log('PASS lending: simultaneous acceptances produce one active custody slot.');
  // Each ordering is exercised, rather than assuming cancellation always wins.
  for(const handoverFirst of [false,true]) {
    const r=reservation();const winning=handoverFirst?'handover':'cancel';
    assert.equal((await first.call(handoverFirst?owner:borrower,act(r.loan,3,winning),'begin;')).state,handoverFirst?'out':'cancelled');
    const losing=second.call(handoverFirst?borrower:owner,act(r.loan,3,handoverFirst?'cancel':'handover'));
    await waitLock(second.name);await first.query('commit');assert.match((await losing).refused,/record changed/);
    assert.equal(sql(`select state from public.lending_loans where id=${q(r.loan)}`),handoverFirst?'out':'cancelled');
  }
  console.log('PASS lending: cancellation versus physical handover has one legal outcome in both orders.');
  // A queued command must revalidate a role change made after its initial preflight.
  const role=reservation();await holder.query(`begin;select id from public.lending_items where id=${q(role.item)} for update`);
  const suspended=second.call(owner,act(role.loan,3,'handover'));await waitLock(second.name);sql(`update public.members set approval='suspended' where id=${q(owner)}`);
  await holder.query('commit');assert.match((await suspended).refused,/Only approved/);sql(`update public.members set approval='approved' where id=${q(owner)}`);
  assert.equal(sql(`select state from public.lending_loans where id=${q(role.loan)}`),'reserved');
  console.log('PASS lending: membership loss during an item wait refuses stale handover.');
  // Auth deletion ahead of the request lock prevents a later captured request from acting.
  const erased=reservation(erasedOwner);const erasedKey=randomUUID();
  await holder.query(`begin;select pg_advisory_xact_lock(hashtextextended(${q(`lending:${erasedOwner}:${erasedKey}`)},0))`);
  const erasedPending=second.call(erasedOwner,act(erased.loan,3,'handover',erasedKey));await waitLock(second.name);
  sql(`delete from auth.users where id=${q(erasedOwner)}`);await holder.query('commit');assert.match((await erasedPending).error,/Only approved/);
  assert.equal(sql(`select state||':'||(owner_id is null)::text from public.lending_loans where id=${q(erased.loan)}`),'cancelled:true');
  console.log('PASS lending: account deletion before a queued receipt lock prevents handover.');
  // If handover already holds auth KEY SHARE, erasure must wait, then anonymise actual custody.
  const actual=reservation(owner,erasedBorrower);await holder.query(`begin;select id from public.lending_items where id=${q(actual.item)} for update`);
  const handing=first.call(owner,act(actual.loan,3,'handover'));await waitLock(first.name);
  const deleting=second.query(`delete from auth.users where id=${q(erasedBorrower)}`);await waitLock(second.name);
  await holder.query('commit');assert.equal((await handing).state,'out');await deleting;
  assert.equal(sql(`select state||':'||(borrower_id is null)::text from public.lending_loans where id=${q(actual.loan)}`),'out:true');
  assert.equal(once(owner,`public.lending_item(${q(actual.item)})`).available,false);
  console.log('PASS lending: handover already in flight settles before erasure, leaving anonymous unresolved custody.');
  // A return can complete after archive without relisting; reverse order reports the stale item revision.
  for(const archiveFirst of [false,true]) {
    const r=reservation();once(owner,act(r.loan,3,'handover'));
    const left=archiveFirst?setState(r.item,1,'archived'):act(r.loan,4,'confirm_return');
    const right=archiveFirst?act(r.loan,4,'confirm_return'):setState(r.item,1,'archived');
    await first.call(owner,left,'begin;');const pending=second.call(owner,right);await waitLock(second.name);await first.query('commit');const response=await pending;
    if(archiveFirst)assert.equal(response.state,'returned');else assert.match(response.refused,/record changed/);
    assert.equal(sql(`select state from public.lending_items where id=${q(r.item)}`),archiveFirst?'archived':'paused');
    assert.equal(sql(`select state from public.lending_loans where id=${q(r.loan)}`),'returned');
  }
  console.log('PASS lending: physical return versus archive never restores availability.');
} finally {
  for(const child of clients)child.kill();
  sql(`set lock_timeout='10s';delete from auth.users where id in(${people.map(q).join(',')});delete from public.members where id in(${people.map(q).join(',')});`);
}
