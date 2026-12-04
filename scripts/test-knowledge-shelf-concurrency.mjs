// This module has no CLI or connection-string entry point. Only the verified cluster runner calls it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createInterface } from 'node:readline';

const quoted = x => "'" + String(x).replaceAll("'","''") + "'";
const id = key => 'ks_fixture.id(' + quoted(key) + ')';
const login = (actor,session) => 'select ks_fixture.login(' + quoted(actor) + (session ? ',' + quoted(session) : '') + ');set role authenticated;';
const command = c => 'select public.knowledge_shelf_command(' + quoted(JSON.stringify(c)) + '::jsonb);';
const browse = "select public.knowledge_shelf_page('{\"scope\":\"mine\",\"query\":\"\",\"kind\":\"all\"}');";
const payload = out => JSON.parse(out.split(/\r?\n/).filter(Boolean).at(-1));
const expect = (out,status) => assert.equal(payload(out).status,status);
function connection(bin,env,db,name) {
  const child=spawn(join(bin,'psql'),['-qXAtw','-v','ON_ERROR_STOP=1','-d',db],{
    env:{...env,PGAPPNAME:name,PGOPTIONS:env.PGOPTIONS+' -c statement_timeout=18000 -c idle_in_transaction_session_timeout=22000'},
    stdio:['pipe','pipe','pipe'],windowsHide:true,
  });
  let active,serial=0,stderr='';
  child.stderr.on('data',c=>{stderr=(stderr+c).slice(-1500);});
  const closed=new Promise(resolve=>child.once('close',code=>{active?.reject(Error(name+' exited '+code+' '+stderr));active=null;resolve(code);}));
  createInterface({input:child.stdout}).on('line',line=>{
    if(!active) return;
    if(line===active.marker){const p=active;active=null;p.resolve(p.rows.join('\n').trim());}
    else active.rows.push(line);
  });
  return {
    query(statement) {
      assert.ok(!active);
      const marker='KS_STAGE_DONE_'+ ++serial;
      const result=new Promise((resolve,reject)=>{active={marker,resolve,reject,rows:[]};});
      // A failed waiter can finish during an observer query.
      result.catch(()=>{});
      child.stdin.write(statement+'\n\\echo '+marker+'\n');
      return result;
    },
    async close(){if(!child.stdin.destroyed) child.stdin.end('\\q\n');await closed;},
  };
}
export async function runConcurrency({bin,env,db,sql,clock=false}) {
  assert.ok(['knowledge_shelf_fresh','knowledge_shelf_upgrade','knowledge_shelf_clock'].includes(db));
  const query=statement=>sql(db,statement);
  const dbId=k=>query('select '+id(k)+';');
  const scalar=(q)=>query('select '+q+';');
  const actor='owner',officer='officer';
  const reports=e=>query("select id from public.content_reports where knowledge_target='"+e+"' order by id;").split(/\r?\n/).filter(Boolean);
  const snapshot=(e,ids)=>scalar("jsonb_build_array((select to_jsonb(t) from private.knowledge_entries t where id="+quoted(e)+"),"+
    "(select jsonb_agg(to_jsonb(t) order by id) from public.content_reports t where id in("+ids.map(quoted).join(',')+")))");
  let turn=0;
  async function contend(label,{winner,waiter,beforeRelease,verify,winnerStatus,waiterStatus,beginWaiter}) {
    const a=connection(bin,env,db,'ks-winner-'+ ++turn);
    const b=connection(bin,env,db,'ks-waiter-'+turn);
    try {
      const apid=Number(await a.query('begin;select pg_backend_pid();'));
      const held=await a.query(winner);if(winnerStatus)expect(held,winnerStatus);
      const bpid=Number(await b.query('begin;select pg_backend_pid();'));
      if(beginWaiter) await beginWaiter(b);
      const waiting=b.query(waiter);
      let evidence;
      const stop=Date.now()+8000;
      while(Date.now()<stop) {
        evidence=query("select wait_event_type||'/'||wait_event from pg_stat_activity where pid="+bpid+' and '+apid+'=any(pg_blocking_pids(pid));');
        if(evidence)break;
        await delay(35);
      }
      assert.ok(evidence,label+': observer did not see waiter blocked by named winner');
      if(beforeRelease)await beforeRelease();
      await a.query('commit;');
      const after=await waiting;if(waiterStatus)expect(after,waiterStatus);
      await b.query('commit;');
      await verify?.(after);
      const counts=scalar("jsonb_build_object('active',(select count(*) from private.knowledge_entries where state='active'),"+
        "'terminal',(select count(*) from private.knowledge_entries where state<>'active'),'receipts',(select count(*) from private.knowledge_receipts),"+
        "'openReports',(select count(*) from public.content_reports where kind='knowledge_entry' and resolved_at is null),"+
        "'closedReports',(select count(*) from public.content_reports where kind='knowledge_entry' and resolved_at is not null))");
      console.log(db+' | '+label+' | waiter '+bpid+' blocked by winner '+apid+' ('+evidence+') | '+(winnerStatus||'commit')+
        ' then '+(waiterStatus||(clock?'club_day_changed':'commit'))+' | committed '+counts);
    } finally {await Promise.allSettled([a.close(),b.close()]);}
  }
  const req=k=>dbId('req-'+k);
  const create=k=>({operation:'create',requestId:req(k),draft:{kind:'tip',title:k,note:'Current fixture words'}});
  const receipt=k=>Number(scalar('count(*) from private.knowledge_receipts where request_id='+id('req-'+k)));
  const actorCall=(who,statement,session)=>query(login(who,session)+statement);
  const entry=(eid,revision='null')=>'select public.knowledge_shelf_entry('+quoted(eid)+','+revision+');';
  const review=rid=>'select public.knowledge_shelf_review_report('+quoted(rid)+');';
  const flag=(k)=>"set local ks_fixture.barrier='"+k+"';";
  if(!clock){
    const retire="delete from auth.sessions where id="+id('session-owner')+';';
    const restore="insert into auth.sessions(id,user_id) values("+id('session-owner')+','+id(actor)+');';
    for(const isWrite of [false,true]){
      for(const retiredFirst of [true,false]){
        const key='retirement-'+isWrite+'-'+retiredFirst;
        const action=login(actor)+(isWrite?command(create(key)):browse);
        await contend(key,{winner:retiredFirst?retire:action,waiter:retiredFirst?action:retire,
          winnerStatus:retiredFirst?null:isWrite?'applied':'ready',waiterStatus:retiredFirst?'unavailable':null,
          verify(){expect(actorCall(actor,browse),'unavailable');expect(actorCall(actor,browse,'S2'),'ready');
            assert.equal(receipt(key),isWrite&&!retiredFirst?1:0);}});
        query(restore);
      }
    }
    for(const changed of [false,true]){
      const key='concurrent-create-'+changed,c=create(key);
      await contend(key,{winner:login(actor)+command(c),winnerStatus:'applied',
        waiter:login(actor,'S2')+command(changed?{...c,draft:{...c.draft,note:'Other words'}}:c),waiterStatus:changed?'conflict':'applied',
        verify(){assert.equal(receipt(key),1);assert.equal(scalar('count(*) from private.knowledge_entries where title='+quoted(key)),'1');
          const eid=scalar('id from private.knowledge_entries where title='+quoted(key));
          assert.equal(payload(actorCall(actor,entry(eid,1))).value.note,c.draft.note);}});
    }
    const pick=k=>scalar('ks_fixture.create_entry('+quoted(k)+')');
    const target=pick('Conditional edits');
    const edit=(key,expected)=>({operation:'correct',entryId:target,requestId:req(key),expectedRevision:expected,draft:{kind:'tip',title:'Corrected',note:key},explanation:'Fixture correction'});
    await contend('competing edits',{winner:login(actor)+command(edit('first-edit',1)),waiter:login(actor,'S2')+command(edit('second-edit',1)),
      winnerStatus:'applied',waiterStatus:'conflict',verify(){assert.equal(receipt('first-edit'),1);assert.equal(receipt('second-edit'),0);
        assert.equal(payload(actorCall(actor,entry(target,2))).value.note,'first-edit');}});
    const unrelated=pick('Unrelated contention control');
    const otherReport=scalar('ks_fixture.report_entry('+quoted(unrelated)+",'reader')");
    for(const first of ['withdraw','remove','correct','report']){
      const eid=pick('Report race '+first);
      const r1=scalar('ks_fixture.report_entry('+quoted(eid)+",'reader')"),r2=scalar('ks_fixture.report_entry('+quoted(eid)+",'reporter')");
      const beforeOther=scalar('to_jsonb(r) from public.content_reports r where id='+quoted(otherReport));
      const withdraw={operation:'withdraw',entryId:eid,expectedRevision:1,requestId:req('withdraw-'+first)};
      const correction={...edit('correction-'+first,1),entryId:eid};
      const remove={operation:'remove',reportId:r1,expectedRevision:1};
      const report={operation:'report',entryId:eid,expectedRevision:1,concern:'Posting rules concern'};
      const win={withdraw,remove,correct:correction,report}[first];
      const wait={withdraw:remove,remove:correction,correct:remove,report:withdraw}[first];
      await contend(first+' first on reported entry',{winner:login(first==='remove'?officer:first==='report'?'other':actor)+command(win),
        waiter:login(first==='withdraw'||first==='correct'?officer:actor)+command(wait),winnerStatus:'applied',
        waiterStatus:first==='report'?'applied':first==='correct'?'conflict':'unavailable',verify(){
          const closed=first!=='correct';
          assert.equal(scalar('count(*) from public.content_reports where id in('+[r1,r2].map(quoted).join(',')+') and resolved_at is not null'),closed?'2':'0');
          assert.equal(scalar('to_jsonb(r) from public.content_reports r where id='+quoted(otherReport)),beforeOther);
          for(const rid of [r1,r2]){
            expect(actorCall(officer,review(rid)),closed?'unavailable':'ready');
            if(closed)for(const operation of ['dismiss','remove'])expect(actorCall(officer,command(operation==='dismiss'?{operation,reportId:rid}:{operation,reportId:rid,expectedRevision:1})),'unavailable');
          }
          if(closed){expect(actorCall(actor,entry(eid)),'unavailable');assert.equal(scalar('num_nonnulls(title,note,source_label,source_date,source_url,explanation,shared_at,corrected_at) from private.knowledge_entries where id='+quoted(eid)),'0');}
          else assert.equal(payload(actorCall(actor,entry(eid,2))).value.note,'correction-'+first);
        }});
    }
    for(const eraseFirst of [false,true]){
      const k='erased-'+eraseFirst;
      query('insert into auth.users(id) values('+id(k)+');insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on) select '+id(k)+",chapter_id,'Synthetic','full','approved',private.club_date() from public.members where id="+id(actor)+';insert into auth.sessions values('+id('session-'+k)+','+id(k)+');');
      const attempt=login(k)+command(create(k)), erase='delete from auth.users where id='+id(k)+';';
      await contend(k,{winner:eraseFirst?erase:attempt,waiter:eraseFirst?attempt:erase,winnerStatus:eraseFirst?null:'applied',waiterStatus:eraseFirst?'unavailable':null,
        verify(){assert.equal(receipt(k),0);assert.equal(scalar('count(*) from private.knowledge_entries where author_id='+id(k)),'0');expect(actorCall(k,browse),'unavailable');}});
    }
    return;
  }
  await runClock({query,scalar,actorCall,contend,create,command,login,expect,receipt,dbId,req,snapshot,reports,entry,review,flag});
}

async function runClock({query,scalar,actorCall,contend,create,command,login,expect,receipt,dbId,req,snapshot,entry,review,flag}) {
  const reset=()=>query("select setval('ks_fixture.cutoff',9000000000000000000);");
  const cross=()=>query("select setval('ks_fixture.cutoff',(extract(epoch from clock_timestamp())*1000000)::bigint);");
  const days="select private.club_date()::text||'/'||private.club_date(clock_timestamp())::text;";
  const barrier='select pg_advisory_xact_lock(29,606);';
  const officer='officer', owner='owner';
  const policy=dbId('policy'),version=dbId('P2');
  const following=dbId('commencing');
  function seatCapabilities(who) {
    const stmt="select jsonb_build_array(public.knowledge_shelf_page('{\"scope\":\"shelf\",\"kind\":\"board_file\",\"query\":\"\"}')#>'{value,canReadBoardFiles}',"+
      "private.board_folder_writer((select chapter_id from public.members where id=auth.uid()),'treasurer'));";
    return JSON.parse(actorCall(who,stmt));
  }
  assert.deepEqual(seatCapabilities('officer'),[true,false]);
  assert.deepEqual(seatCapabilities('reporter'),[true,true]);
  query("insert into public.document_versions(id,document_id,number,label,body,approving_body,approved_on,commences_on) values("+
    id('commencing')+','+id('policy')+",3,'P3','Next version','chapter_board','2026-12-03','2026-12-05');");
  const sign={operation:'sign',documentId:policy,versionId:version}, reviewDoc={...sign,operation:'review'};
  const openDoc='select public.knowledge_shelf_document('+id('policy')+','+id('P2')+');';
  async function across(label,opts) {
    reset();
    await contend(label,{...opts,
      beginWaiter:async b=>{assert.equal(await b.query(days),'2026-12-04/2026-12-04');},
      beforeRelease:async()=>{await opts.beforeRelease?.();cross();},
      waiter:opts.waiter+'\n'+days,
      // The final two records are the RPC result and the tx-start/post-wait dates.
      waiterStatus:null,verify:async out=>{
        const records=out.split(/\r?\n/).filter(Boolean);
        assert.equal(records.pop(),'2026-12-04/2026-12-05',label);
        assert.equal(query(days),'2026-12-05/2026-12-05');
        const result=JSON.parse(records.pop());
        if(opts.mixed)assert.deepEqual(result,{ordinary:opts.mixed,knowledge:{status:'club_day_changed',rows:[]}});
        else assert.deepEqual(result,{status:'club_day_changed'});
        await opts.verify?.();
      }});
  }
  await across('day change before source projection',{winner:'select id from auth.sessions where id='+id('session-owner')+' for update;',
    waiter:login(owner)+openDoc,verify(){assert.equal(payload(actorCall(owner,openDoc)).value.inForceId,following);
      assert.deepEqual(seatCapabilities('officer'),[true,true]);assert.deepEqual(seatCapabilities('reporter'),[false,false]);}});
  await across('day change after exact read projection',{winner:barrier,waiter:login(owner)+flag('after-projection')+openDoc,
    verify(){assert.equal(payload(actorCall(owner,openDoc)).value.state,'superseded');}});
  const ordinary=JSON.parse(actorCall(officer,'select public.content_reports();'));
  await across('day change after mixed queue projection',{winner:barrier,waiter:login(officer)+flag('after-projection')+'select public.content_reports_v2();',mixed:ordinary});
  query('delete from public.document_signoffs where member_id='+id(owner)+' and version_id='+id('P2')+';');
  const independent='2026-11-01 10:00:00+00';
  await across('first-insert signoff upsert waits for independent transaction',{winner:'insert into public.document_signoffs(version_id,member_id,signed_at) values('+
    id('P2')+','+id(owner)+','+quoted(independent)+');',waiter:login(owner)+command(sign),
    verify(){assert.equal(scalar('signed_at='+quoted(independent)+'::timestamptz from public.document_signoffs where member_id='+id(owner)+' and version_id='+id('P2')),'t');
      expect(actorCall(owner,command(sign)),'refused');
      expect(actorCall(owner,command({...sign,versionId:following})),'applied');}});
  query('update public.documents set reviewed_on=null where id='+id('policy')+';');
  await across('canonical review UPDATE after prelock',{winner:barrier,waiter:login(officer)+flag('review-update')+command(reviewDoc),
    verify(){assert.equal(scalar('reviewed_on is null from public.documents where id='+id('policy')),'t');
      expect(actorCall(officer,command({...reviewDoc,versionId:following})),'applied');
      assert.equal(scalar('reviewed_on from public.documents where id='+id('policy')),'2026-12-05');
      expect(actorCall('reporter',command({...reviewDoc,versionId:following})),'refused');}});
  reset();
  // The independent change is uncommitted while the delegate begins and becomes visible after the wait.
  const expire='update public.positions set ended_on=private.club_date(),ended_reason='+"'stepped_down'"+
    ' where member_id='+id('reporter')+';';
  const acceptedBefore=scalar('reviewed_on from public.documents where id='+id('policy'));
  await across('canonical scope refusal after delegate wait',{winner:barrier+expire,waiter:login('reporter')+flag('delegate-scope')+command(reviewDoc),
    verify(){assert.equal(scalar('reviewed_on from public.documents where id='+id('policy')),acceptedBefore);
      assert.equal(scalar('is_called and last_value=1 from ks_fixture.scope_refusals'),'t','Original chapter-scope refusal must have occurred');}});
  const c=create('clock-receipt');
  await across('create waits inside receipt insert',{winner:barrier,waiter:login(owner)+flag('create-receipt')+command(c),
    verify(){assert.equal(receipt('clock-receipt'),0);assert.equal(scalar("count(*) from private.knowledge_entries where title='clock-receipt'"),'0');}});
  reset();
  const eid=scalar("ks_fixture.create_entry('Clock withdrawal')");
  const r1=scalar('ks_fixture.report_entry('+quoted(eid)+",'reader')"),r2=scalar('ks_fixture.report_entry('+quoted(eid)+",'reporter')");
  const unrelated=scalar("id from public.content_reports where knowledge_target is not null and resolved_at is null and knowledge_target<>"+quoted(eid)+' limit 1');
  query('insert into ks_fixture.withdraw_targets values('+[eid,r1,r2,unrelated].map(quoted).join(',')+');');
  const before=snapshot(eid,[r1,r2,unrelated]);
  const withdrawal={operation:'withdraw',entryId:eid,expectedRevision:1,requestId:req('clock-withdrawal')};
  await across('withdraw receipt AFTER both bounded report closures',{winner:barrier,waiter:login(owner)+flag('withdraw-receipt')+command(withdrawal),
    verify(){assert.equal(snapshot(eid,[r1,r2,unrelated]),before);assert.equal(receipt('clock-withdrawal'),0);
      for(const rid of [r1,r2])assert.equal(payload(actorCall(officer,review(rid))).value.state,'active');
      expect(actorCall(owner,entry(eid,1)),'ready');}});
  console.log('Clock controls: old/new in-force, permanent review, expired acting seat, independent signoff timestamp, both report rows and all-day mappings passed.');
}
