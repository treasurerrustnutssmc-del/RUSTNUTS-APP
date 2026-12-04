// Synthetic local PostgreSQL integration. Each contender has its own backend and transaction.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const database = process.argv[2];
if (!database || !/^[a-zA-Z0-9_]+$/.test(database) || /template|clean/i.test(database)) {
  throw new Error('Provide a disposable migrated database.');
}
const psql = process.env.PSQL || 'psql';
const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', process.env.PGHOST || '127.0.0.1',
  '-p', process.env.PGPORT || '54329', '-U', process.env.PGUSER || 'postgres', '-d', database];
const q = value => "'" + String(value).replaceAll("'", "''") + "'";
const json = input => q(JSON.stringify(input)) + '::jsonb';
const sql = command => execFileSync(psql, [...args, '-c', command], {encoding:'utf8', windowsHide:true, timeout:25000}).trim();
const as = (actor, expression) => 'set request.jwt.claim.sub=' + q(actor) + ';set role authenticated;select ' + expression + ';reset role';
const once = (actor, expression) => JSON.parse(sql(as(actor, expression)));
const children = [];
const people = [];
function person() {
  const id = randomUUID();
  sql('insert into auth.users(id,email,email_confirmed_at) values (' + q(id) + ',' + q(id+'@example.invalid') + ',now());' +
    'insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on) values (' +
    q(id) + ",(select id from public.chapters where slug='west'),'Synthetic reservation','full','approved',current_date)");
  people.push(id);
  return id;
}
function connection(label) {
  const name = 'g03_' + label + '_' + randomUUID();
  const proc = spawn(psql, args, {stdio:['pipe','pipe','pipe'], windowsHide:true});
  children.push(proc);
  let output = '', stderr = '', pending;
  proc.stdout.on('data', chunk => {
    output += chunk;
    if (!pending || !output.includes(pending.marker)) return;
    const {marker, resolve, timer} = pending;
    clearTimeout(timer); pending = undefined;
    const end = output.indexOf(marker);
    resolve(output.slice(0,end).trim());
    output = output.slice(end + marker.length).trimStart();
  });
  proc.stderr.on('data', chunk => { stderr += chunk; });
  proc.on('exit', code => {
    if (pending) {clearTimeout(pending.timer); pending.reject(new Error(label + ' exited ' + code + ' ' + stderr));pending=undefined;}
  });
  const query = command => new Promise((resolve,reject) => {
    assert.equal(pending, undefined);
    const marker = 'done_' + randomUUID();
    const timer = setTimeout(() => {proc.kill();reject(new Error(label + ' timed out ' + stderr));},20000);
    pending = {marker, resolve, reject, timer};
    proc.stdin.write(command + ';select ' + q(marker) + ';\n');
  });
  return {name, query, call:(actor,expression,prefix='') => query(prefix + as(actor,expression)).then(JSON.parse),
    setup:() => query('set application_name=' + q(name) + ";set statement_timeout='18s';" +
      "create function pg_temp.try_mismatch(cmd text) returns jsonb language plpgsql as $$declare v jsonb;begin execute 'select '||cmd into v;return v;exception when sqlstate 'P0001' then return jsonb_build_object('error',sqlerrm);end $$")};
}
async function waitLock(waiter, blocker) {
  const end = Date.now() + 12000;
  while (Date.now()<end) {
    const row = sql('select count(*) from pg_stat_activity w join pg_stat_activity b on b.pid=any(pg_blocking_pids(w.pid))' +
      ' where w.application_name=' + q(waiter.name) + " and w.wait_event_type='Lock' and b.application_name=" + q(blocker.name));
    if (row==='1') return;
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  throw new Error(waiter.name + ' never waited on ' + blocker.name);
}
const day = delta => sql('select (private.club_date()+' + Number(delta) + ')::text');
const today = day(0), yesterday = day(-1);
const item = owner => once(owner,'public.create_lending_item(' + q(randomUUID()) + ',' + json({
  category:'tools',title:'Synthetic date fixture',description:'One kit',area:'',audienceChapterId:null,state:'listed'
}) + ')').itemId;
const req = (id, start=2, end=5, key=randomUUID(), expectedDay=today, rev=1) =>
  'public.request_lending_dates(' + [q(key),q(id),json({pickupOn:day(start),dueOn:day(end),expectedItemRevision:rev,expectedDay})].join(',') + ')';
const da = (id, rev, action, key=randomUUID(), body) => 'public.act_on_lending_dates(' +
  [q(key),q(id),rev,q(action),json(body??(['accept_dates','agree_dates','handover_dates'].includes(action)?{expectedDay:today}:{}))].join(',') + ')';
const ordinary = (id,delta=3) => 'public.request_lending_loan(' + [q(randomUUID()),q(id),json({expectedItemRevision:1,dueOn:day(delta)})].join(',') + ')';
const oa = (id,rev,action) => 'public.act_on_lending_loan(' + [q(randomUUID()),q(id),rev,q(action),"'{}'"].join(',') + ')';
const state = id => sql('select state from public.lending_loans where id='+q(id));
const count = (id,states) => Number(sql('select count(*) from public.lending_loans where item_id='+q(id)+(states?' and state in('+states.map(q).join(',')+')':'')));
const lookup = id => 'public.lending_reservation(' + q(id) + ')';
const closed = {removed:true};
const gone = {refused:'This item or loan is unavailable.'};
const staleDay = {refused:'The Melbourne date changed. Refresh and review this action.',final:true};
const changed = {refused:'This record changed. Refresh it before trying again.',final:true};
const held = ['date_held'];
const physical = ['reserved','out','return_claimed'];

try {
  const owner=person(), borrower=person(), other=person();
  const first=connection('a'), second=connection('b');
  await first.setup();await second.setup();
  const datedRequest=(id,actor=borrower,start=2,end=5) => {
    const result=once(actor,req(id,start,end));assert.equal(result.state,'date_requested');return result.reservationId;
  };
  const ready=(i,ownerId=owner,borrowerId=borrower,agreed=true) => {
    const l=datedRequest(i,borrowerId);
    assert.equal(once(ownerId,da(l,1,'accept_dates')).state,'date_held');
    if (agreed) assert.equal(once(borrowerId,da(l,2,'agree_dates')).revision,3);
    // Model passage of time since the independently tested, real future creation and acceptance.
    sql('update public.lending_loans set pickup_on=private.club_date()-1,due_on=private.club_date()+2 where id='+q(l));
    return l;
  };
  const race=async (win,lose) => {
    const a=await first.call(win[0],win[1],'begin;');
    const losing=second.call(lose[0],lose[1]);
    await waitLock(second,first);await first.query('commit');
    return [a,await losing];
  };
  const locked=async(i,actor,command,mutation) => {
    await first.query('begin;select id from public.lending_items where id='+q(i)+' for update');
    const delivery=second.call(actor,command);
    await waitLock(second,first);await first.query(mutation+';commit');return delivery;
  };

  // The first gate reads membership in its own statement. Suspend that read with an
  // observed lock while the membership change commits, before the page's next snapshot.
  {
    const reader=person();
    datedRequest(item(owner),reader);datedRequest(item(owner),reader);
    const page="public.my_lending_reservations_page('current',null,1)";
    const initial=await second.call(reader,page);
    assert.equal(initial.items.length,1);assert.ok(initial.nextCursor);
    await first.query('begin;lock table public.members in access exclusive mode');
    const pending=second.call(reader,page);
    await waitLock(second,first);
    await first.query("update public.members set status='family' where id="+q(reader)+';commit');
    assert.deepEqual(await pending,{items:[],nextCursor:null});
    console.log('PASS private page rechecks participant eligibility after the initial membership snapshot.');
  }
  // The negative command is a raw public SELECT in A. Its return and COMMIT are separate.
  // B checks the committed ledger directly; no catch/rethrow or parity wrapper is involved.
  {
    const i=item(owner), key=randomUUID(), original=req(i,2,5,key,today,2);
    assert.deepEqual(await first.call(borrower,original,'begin;'),changed);
    assert.equal(await second.query('select count(*) from private.lending_receipts where request_id='+q(key)),'0');
    await first.query('commit');
    assert.deepEqual(JSON.parse(await second.query('select jsonb_agg(to_jsonb(r)) from private.lending_receipts r where request_id='+q(key))),
      [{actor_id:borrower,request_id:key,operation:'request_dates',removed:true,payload_hash:null,item_id:null,loan_id:null,result:null}]);
    const saved=once(owner,'public.set_lending_item_state('+[q(randomUUID()),q(i),1,json({state:'listed'})].join(',')+')');
    assert.equal(saved.revision,2);
    assert.deepEqual(await second.call(borrower,original),closed);
    assert.deepEqual(await second.call(borrower,req(i,7,9,key,today,2)),closed);
    assert.deepEqual(await second.call(borrower,da(randomUUID(),1,'agree_dates',key)),closed);
    assert.equal(count(i),0);
    const k=randomUUID();
    assert.deepEqual(await locked(i,borrower,req(i,2,5,k,yesterday,1),
      "update public.members set status='family' where id="+q(borrower)),{refused:'Only approved members can do that.'});
    assert.equal(sql('select count(*) from private.lending_receipts where request_id='+q(k)),'0');
    sql("update public.members set status='full' where id="+q(borrower));
    assert.deepEqual(await locked(i,borrower,req(i,2,5,k,yesterday,2),'select 1'),staleDay);
    assert.equal(count(i),0);
    console.log('PASS raw final SELECT and COMMIT, independent marker, source restoration, opaque changed replays, post-wait Family denial and stale day.');
  }
  for(const reverse of [false,true]){
    const i=item(owner),a=datedRequest(i),b=datedRequest(i,other,5,8);
    const [win,loss]=await race([owner,da(reverse?b:a,1,'accept_dates')],[owner,da(reverse?a:b,1,'accept_dates')]);
    assert.equal(win.state,'date_held');assert.deepEqual(loss,{refused:'This item has a collection reserved within those dates.',final:true});
    assert.equal(count(i,held),1);assert.equal(state(reverse?a:b),'date_requested');
  }
  {
    const i=item(owner),a=datedRequest(i),b=datedRequest(i,other,6,6);
    const replies=await race([owner,da(a,1,'accept_dates')],[owner,da(b,1,'accept_dates')]);
    assert.ok(replies.every(r=>r.state==='date_held'));assert.equal(count(i,held),2);
  }
  console.log('PASS competing dated approvals in both orders, inclusive overlap and disjoint one-day success.');
  for(const dateFirst of [false,true]){
    const i=item(owner),a=datedRequest(i),b=once(other,ordinary(i)).loanId;
    const dated=[owner,da(a,1,'accept_dates')],immediate=[owner,oa(b,1,'accept')];
    const [win,loss]=await race(dateFirst?dated:immediate,dateFirst?immediate:dated);
    assert.equal(win.state,dateFirst?'date_held':'reserved');assert.ok(loss.refused);
    assert.equal(loss.final,dateFirst?undefined:true);
    assert.equal(count(i,held),Number(dateFirst));assert.equal(count(i,physical),Number(!dateFirst));
  }
  console.log('PASS immediate versus dated acceptance, both winners and durable physical slot.');
  for(const handFirst of [false,true]){
    const i=item(owner),l=ready(i),handover=[owner,da(l,3,'handover_dates')],cancel=[borrower,da(l,3,'cancel_dates')];
    const [win,loss]=await race(handFirst?handover:cancel,handFirst?cancel:handover);
    assert.equal(win.state,handFirst?'out':'cancelled');assert.deepEqual(loss,handFirst?gone:changed);
    assert.equal(state(l),win.state);assert.equal(count(i,physical),Number(handFirst));
  }
  {
    const i=item(owner),l=ready(i),key=randomUUID();
    const stale=da(l,3,'handover_dates',key,{expectedDay:yesterday});
    assert.deepEqual(await locked(i,owner,stale,'select 1'),staleDay);
    assert.deepEqual(await second.call(owner,stale),closed);
    assert.deepEqual(await second.call(owner,da(l,3,'handover_dates',key)),closed);
    assert.equal(state(l),'date_held');
    const [win,loss]=await race([owner,da(l,3,'handover_dates')],[owner,da(l,3,'handover_dates')]);
    assert.equal(win.state,'out');assert.deepEqual(loss,gone);assert.equal(count(i,physical),1);
    assert.equal(sql('select count(*) from private.lending_receipts where loan_id='+q(l)+" and operation='handover_dates'"),'1');
  }
  console.log('PASS cancel versus handover in both orders, stale first delivery, fresh handover and competing second handover.');


  for(const action of ['agree_dates','handover_dates']){
    for(const invalidate of ['archive','report','erase']){
      for(const invalidateFirst of [false,true]){
        const agreement=action==='agree_dates';
        const own=invalidate==='erase' && agreement?person():owner;
        const bor=invalidate==='erase' && !agreement?person():borrower;
        const i=item(own), l=ready(i,own,bor,!agreement);
        const actor=agreement?bor:own;
        const write=da(l,agreement?2:3,action);
        const invalidateIn=async(client,prefix) => {
          if(invalidate==='erase') return client.query(prefix+'delete from auth.users where id='+q(agreement?own:bor));
          if(invalidate==='report') return client.call(bor,"to_jsonb(public.report_content('lending_item',"+q(i)+",'Catalogue issue'))",prefix);
          return client.call(own,'public.set_lending_item_state('+[q(randomUUID()),q(i),1,json({state:'archived'})].join(',')+')',prefix);
        };
        let reply;
        if(invalidateFirst){
          await invalidateIn(first,'begin;');
          const contender=second.call(actor,write);await waitLock(second,first);await first.query('commit');reply=await contender;
          assert.deepEqual(reply,gone);
        }else{
          reply=await first.call(actor,write,'begin;');
          assert.equal(reply.state,agreement?'date_held':'out');
          const contender=invalidateIn(second,'');await waitLock(second,first);await first.query('commit');await contender;
        }
        const actual=state(l);
        if(invalidate==='report') assert.equal(actual,invalidateFirst||agreement?'date_held':'out');
        else assert.equal(actual,invalidateFirst||agreement?'cancelled':'out');
        assert.equal(count(i,physical),Number(actual==='out'));
        assert.equal(sql('select count(*) from private.lending_receipts where operation='+q(action)+' and loan_id='+q(l)),
          invalidateFirst?'0':'1');
      }
    }
  }
  console.log('PASS archive, borrower report and hard participant erasure versus agreement and handover, all 12 observed orderings.');
  for(const receiptFirst of [false,true]){
    const i=item(owner), prior=once(other,ordinary(i,1)).loanId;
    assert.equal(once(owner,oa(prior,1,'accept')).state,'reserved');
    assert.equal(once(other,oa(prior,2,'acknowledge')).revision,3);
    assert.equal(once(owner,oa(prior,3,'handover')).state,'out');
    assert.equal(once(other,oa(prior,4,'claim_return')).state,'return_claimed');
    const l=ready(i);
    sql('update public.lending_loans set due_on=private.club_date()-2 where id='+q(prior));
    assert.equal(once(owner,lookup(l)).pickupBlocked,true);
    const receipt=[owner,oa(prior,5,'confirm_return')],handover=[owner,da(l,3,'handover_dates')];
    const [win,loss]=await race(receiptFirst?receipt:handover,receiptFirst?handover:receipt);
    if(receiptFirst){assert.equal(win.state,'returned');assert.equal(loss.state,'out');}
    else{
      assert.deepEqual(win,{refused:'Collection can’t go ahead yet. The owner needs to check the item.',final:true});assert.equal(loss.state,'returned');assert.equal(state(l),'date_held');
      assert.equal(once(borrower,lookup(l)).pickupBlocked,false);
      assert.equal(once(owner,da(l,3,'handover_dates')).state,'out');
    }
    assert.equal(count(i,physical),1);assert.equal(state(prior),'returned');
    assert.equal(sql('select state from public.lending_items where id='+q(i)),'paused');
  }
  console.log('PASS last physical receipt versus late, still-agreed handover in both orders on a paused source.');
  {
    const i=item(owner),l=ready(i,owner,borrower,false),k=randomUUID();
    const command=da(l,2,'agree_dates',k,{expectedDay:yesterday});
    assert.deepEqual(await locked(i,borrower,command,'insert into public.member_blocks values('+q(owner)+','+q(borrower)+',now())'),gone);
    assert.equal(sql('select count(*) from private.lending_receipts where request_id='+q(k)),'0');
    sql('delete from public.member_blocks where blocker_id='+q(owner)+' and blocked_id='+q(borrower));
    assert.equal(once(borrower,da(l,2,'agree_dates',k)).revision,3);
  }
  {
    const i=item(owner),l=ready(i);
    await first.query('begin;select id from public.lending_items where id='+q(i)+' for update');
    const pending=second.call(owner,da(l,3,'handover_dates'));
    await waitLock(second,first);
    const earliest=await first.query('select clock_timestamp()::text');
    await first.query('commit');
    assert.equal((await pending).state,'out');
    assert.equal(sql('select (handed_over_at>='+q(earliest)+'::timestamptz and updated_at=handed_over_at)::text from public.lending_loans where id='+q(l)),'true');
  }
  console.log('PASS actual handover and revision timestamps share an instant after the observed item wait.');
  for(const changedPayload of [false,true]){
    for(const reverse of [false,true]){
      const i=item(owner),k=randomUUID(),a=req(i,2,5,k),b=changedPayload?req(i,4,6,k):a;
      const winExpression=reverse?b:a,loserExpression=reverse?a:b;
      const examine=changedPayload?'pg_temp.try_mismatch('+q(loserExpression)+')':loserExpression;
      const [win,loss]=await race([borrower,winExpression],[borrower,examine]);
      assert.equal(win.state,'date_requested');
      if(changedPayload) assert.deepEqual(loss,{error:'This request key was used for a different action.'});
      else assert.deepEqual(loss,win);
      assert.equal(count(i),1);assert.equal(sql('select count(*) from private.lending_receipts where request_id='+q(k)),'1');
    }
  }
  console.log('PASS block installed during item wait, exact duplicate keys and altered payloads, both orderings.');
} finally {
  for(const child of children)child.kill();
  if(people.length) {
    const ids=people.map(q).join(',');
    sql("set lock_timeout='10s';delete from auth.users where id in("+ids+');delete from public.members where id in('+ids+')');
  }
}
