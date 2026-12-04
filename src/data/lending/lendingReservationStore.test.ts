import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { loanActionProblem, loanView, type LendingContext, type LendingItem } from '../../domain/lending';
import { buildDemoData } from '../demoData';
import { createLendingHubState } from './lendingHubState';
import { reportLendingDemo, resolveLendingDemo } from './lendingReports';
import { LendingDateFinalRefusal, type LendingCommand, type LendingDraftCommand } from './lendingSession';

const seedAt='2026-12-03T12:59:59.999Z';
const itemId='lending-demo-camping';
const borrower='m-spanner';
const other='m-chook';
const owner='m-torque';
const guard=()=>{};
const initialWindow={pickupOn:'2026-12-05',dueOn:'2026-12-07',expectedItemRevision:1,expectedDay:'2026-12-03'};

function fixture() {
  let now=seedAt;
  let n=0;
  let calls=0;
  let beforeHash:()=>Promise<void>=async()=>{};
  const data=buildDemoData(new Date(seedAt));
  const members=data.members.map(m=>({...m,postingRulesAcceptedOn:'2026-12-03'}));
  const hub=createLendingHubState({
    seedNow:()=>seedAt,now:()=>{calls++;return now;},newId:()=> 'private-row-'+String(++n).padStart(4,'0'),
    sha256:async s=>{await beforeHash();return createHash('sha256').update(s).digest('hex');},
  });
  let ctx:LendingContext;
  const actor=(id:string,patch:Partial<LendingContext>={})=>{
    ctx={me:members.find(m=>m.id===id)!,members,authIds:members.map(m=>m.id),blocks:[],reports:[],today:'1900-01-01',...patch};
    hub.setContext(ctx);
  };
  actor(borrower);
  const command=(draft:LendingDraftCommand):LendingCommand=>({...draft,requestId:'key-'+ ++n});
  const execute=(c:LendingCommand)=>hub.store.execute(c,guard);
  const request=(by=borrower,window=initialWindow)=>{actor(by);return execute(command({operation:'request_dates',itemId,input:window}));};
  const action=(by:string,id:string,operation:LendingCommand['operation'],expectedRevision:number,input:LendingCommand['input']={})=>{
    actor(by);return execute(command({operation,loanId:id,expectedRevision,input}));
  };
  return {hub,store:hub.store,data,actor,context:()=>ctx,command,execute,request,action,clock:(at:string)=>{now=at;},calls:()=>calls,
    beforeHash:(run:()=>Promise<void>)=>{beforeHash=run;}};
}

test('competing dated accepts share the ordinary slot rules and one actor-key journal',async()=>{
  const f=fixture();
  f.actor(borrower);
  const ordinary=(await f.execute(f.command({operation:'request_loan',itemId,input:{dueOn:'2026-12-06',expectedItemRevision:1}}))).loanId!;
  assert.equal(Object.hasOwn(f.hub.state.loans[0],'pickupOn'),false);
  const a=(await f.request()).reservationId!;
  const b=(await f.request(other)).reservationId!;
  f.actor(owner);
  const first=f.command({operation:'accept_dates',loanId:a,expectedRevision:1,input:{expectedDay:'2026-12-03',conditionNote:'  Private case note  '}});
  const conflicting={...first,requestId:'competing',loanId:b};
  const outcomes=await Promise.allSettled([f.execute(first),f.execute(conflicting),f.execute(first)]);
  const held={reservationId:a,itemId,revision:2,state:'date_held'};
  assert.deepEqual(outcomes[0],{status:'fulfilled',value:held});
  assert.equal(outcomes[1].status,'rejected');
  assert.ok(outcomes[1].reason instanceof LendingDateFinalRefusal);
  assert.deepEqual(outcomes[2],outcomes[0]);
  assert.deepEqual(await f.execute(conflicting),{removed:true});
  assert.deepEqual(f.hub.state.receipts.get(JSON.stringify([owner,'competing'])),
    {actorId:owner,requestId:'competing',operation:'accept_dates',removed:true});
  assert.equal(f.hub.state.loans.find(l=>l.id===a)?.acceptedCondition,'Private case note');
  const item=f.hub.state.items.find(i=>i.id===itemId)!;
  const row=f.hub.state.loans.find(l=>l.id===ordinary)!;
  const context={...f.context(),today:'2026-12-03'};
  assert.match(loanActionProblem(context,item,row,'accept',{},f.hub.state.loans)!,/reserved within those dates/);
  assert.equal(loanView(context,item,row,f.hub.state.loans)!.actions.includes('accept'),false);
  assert.equal(f.store.getLoan(a),null);
  assert.deepEqual(f.store.listMyLoans({scope:'current'}).items.map(l=>l.id),[ordinary]);
  await assert.rejects(()=>f.action(owner,ordinary,'accept',1),/reserved within those dates/);
  await assert.rejects(()=>f.action(owner,a,'accept',999),/unavailable/);
  await f.action(owner,b,'decline_dates',1);
  const next=await f.request(other,{...initialWindow,pickupOn:'2026-12-08',dueOn:'2026-12-09'});
  assert.notEqual(next.reservationId,b);
});

test('a future request can be accepted and agreed after pickup, then handed over on return-by',async()=>{
  const f=fixture();
  const request=f.command({operation:'request_dates',itemId,input:initialWindow});
  const requested=await f.execute(request);
  const id=requested.reservationId!;
  f.clock('2026-12-05T13:01:00.000Z');
  const accepted=await f.action(owner,id,'accept_dates',1,{expectedDay:'2026-12-06',conditionNote:'Original collection condition'});
  assert.equal(accepted.revision,2);
  await f.action(borrower,id,'agree_dates',2,{expectedDay:'2026-12-06'});
  assert.deepEqual(await f.execute(request),requested);
  f.clock('2026-12-07T12:59:59.999Z');
  f.actor(owner);
  const read=f.store.getReservation(id);
  assert.ok(read?.kind==='reservation');
  assert.equal(read.timing,'after_planned_pickup');
  assert.deepEqual(read.actions,['handover_dates','cancel_dates']);
  const handover=f.command({operation:'handover_dates',loanId:id,expectedRevision:3,input:{expectedDay:'2026-12-07'}});
  const sampled=f.calls();
  const out=await f.execute(handover);
  assert.equal(f.calls()-sampled,1);
  assert.deepEqual(out,{reservationId:id,itemId,revision:4,state:'out'});
  assert.deepEqual(f.store.getReservation(id),{kind:'loan',loanId:id,pickupOn:'2026-12-05',dueOn:'2026-12-07'});
  assert.deepEqual(f.store.listMyReservations({scope:'current'}).items,[]);
  assert.deepEqual(f.store.listMyReservations({scope:'history'}).items,[]);
  const loan=f.store.getLoan(id)!;
  assert.equal(loan.handedOverAt,'2026-12-07T12:59:59.999Z');
  assert.equal(loan.updatedAt,loan.handedOverAt);
  assert.equal(Object.hasOwn(loan,'pickupOn'),false);
  f.clock('2026-12-07T13:01:00.000Z');
  assert.deepEqual(await f.execute(handover),out);
  f.actor(borrower);
  assert.deepEqual(await f.execute(request),requested);
  assert.equal(f.store.getLoan(id)?.acceptedCondition,'Original collection condition');
  await f.action(owner,id,'confirm_return',4);
  assert.equal(f.store.getReservation(id)?.pickupOn,'2026-12-05');
});

test('prior physical custody blocks pickup until confirmed return and an elapsed window only allows closure',async()=>{
  const f=fixture();
  const prior=(await f.execute(f.command({operation:'request_loan',itemId,input:{dueOn:'2026-12-04',expectedItemRevision:1}}))).loanId!;
  await f.action(owner,prior,'accept',1);
  await f.action(borrower,prior,'acknowledge',2);
  await f.action(owner,prior,'handover',3);
  f.actor(other);
  assert.equal(f.store.getItem(itemId)?.available,false);
  assert.deepEqual(f.store.listDateItems({...initialWindow,itemId}).items.map(row=>row.id),[itemId]);
  const candidate=(await f.request(other)).reservationId!;
  await f.action(owner,candidate,'accept_dates',1,{expectedDay:'2026-12-03',conditionNote:'Date-only note'});
  await f.action(other,candidate,'agree_dates',2,{expectedDay:'2026-12-03'});
  f.clock('2026-12-04T13:00:00.000Z');
  for(const id of [owner,other]){
    f.actor(id);
    const read=f.store.getReservation(candidate);
    assert.ok(read?.kind==='reservation');
    assert.equal(read.pickupBlocked,true);
    assert.deepEqual(read.actions,['cancel_dates']);
  }
  await assert.rejects(()=>f.action(owner,candidate,'handover_dates',3,{expectedDay:'2026-12-05'}),LendingDateFinalRefusal);
  f.clock('2026-12-06T13:00:00.000Z');
  await f.action(owner,prior,'confirm_return',4);
  const ready=f.store.getReservation(candidate);
  assert.ok(ready?.kind==='reservation');
  assert.equal(ready.revision,3);
  assert.equal(ready.pickupBlocked,false);
  assert.ok(ready.actions.includes('handover_dates'));
  await f.action(owner,candidate,'handover_dates',3,{expectedDay:'2026-12-07'});
  const expired=fixture();
  const uncollected=(await expired.request()).reservationId!;
  await expired.action(owner,uncollected,'accept_dates',1,{expectedDay:'2026-12-03'});
  expired.clock('2026-12-07T13:00:00.000Z');
  expired.actor(borrower);
  const closed=expired.store.getReservation(uncollected);
  assert.ok(closed?.kind==='reservation');
  assert.equal(closed.timing,'window_ended');
  assert.deepEqual(closed.actions,['cancel_dates']);
  await assert.rejects(()=>expired.action(borrower,uncollected,'agree_dates',2,{expectedDay:'2026-12-08'}),/window has ended/);
  await expired.action(borrower,uncollected,'cancel_dates',2);
});

test('dated history erases actor notes and receipts, and account erasure uses the hub revision',async()=>{
  const f=fixture();
  const id=(await f.request()).reservationId!;
  const consent=f.command({operation:'accept_dates',loanId:id,expectedRevision:1,input:{expectedDay:'2026-12-03',conditionNote:'Owner private text'}});
  f.actor(owner);
  await f.execute(consent);
  await assert.rejects(()=>f.execute({...consent,input:{...consent.input,conditionNote:'Changed text'}}),/different action/);
  await assert.rejects(()=>f.action(owner,id,'accept_dates',2,{expectedDay:'2026-12-03',conditionNote:'Changed text'}),LendingDateFinalRefusal);
  const beforeRemoval=f.store.getReservation(id);
  assert.ok(beforeRemoval?.kind==='reservation');
  assert.equal(beforeRemoval.acceptedCondition,'Owner private text');
  await f.action(borrower,id,'cancel_dates',2);
  const removal=await f.action(owner,id,'remove_date_history',3);
  assert.deepEqual(removal,{removed:true});
  assert.deepEqual(await f.execute(consent),removal);
  assert.equal(f.store.getReservation(id),null);
  f.actor(borrower);
  const kept=f.store.getReservation(id);
  assert.ok(kept?.kind==='reservation');
  assert.equal(kept.acceptedCondition,'');
  assert.equal(kept.revision,4);
  const another=(await f.request()).reservationId!;
  await f.action(owner,another,'accept_dates',1,{expectedDay:'2026-12-03',conditionNote:'Erased private text'});
  const session=f.hub.sessions.get(owner,'demo');
  await session.submit({operation:'cancel_dates',loanId:another,expectedRevision:2,input:{}},()=> 'lost',guard,async()=>{throw new Error('Lost before dispatch');});
  const revisions:number[]=[];
  const unsubscribe=f.hub.subscribe(()=>revisions.push(f.hub.snapshot()));
  f.hub.eraseAccount(owner);
  unsubscribe();
  assert.deepEqual(revisions,[1]);
  assert.equal(session.snapshot().command,null);
  await assert.rejects(()=>session.submit(undefined,()=> 'old',guard,f.execute),/was erased/);
  assert.equal([...f.hub.state.receipts.values()].some(r=>r.actorId===owner),false);
  f.actor(borrower);
  const remaining=f.store.getReservation(another);
  assert.ok(remaining?.kind==='reservation');
  assert.equal(remaining.state,'cancelled');
  assert.equal(remaining.visibility,'settlement');
  assert.equal(remaining.acceptedCondition,'');
  assert.equal(remaining.terms,null);
  assert.equal(remaining.counterparty,null);
  f.actor(other);
  assert.deepEqual(f.store.listMyReservations({scope:'history'}).items,[]);
  assert.equal(f.store.getReservation(another),null);
});

test('archive and demo report resolution close uncollected dates without publishing private report text',async()=>{
  for(const by of ['archive','report']){
    const f=fixture();
    const window={...initialWindow,pickupOn:'2038-12-05',dueOn:'2038-12-07'};
    const a=(await f.request(borrower,window)).reservationId!;
    const b=(await f.request(other,window)).reservationId!;
    await f.action(owner,a,'accept_dates',1,{expectedDay:'2026-12-03',conditionNote:'Private collection note'});
    if(by==='archive'){
      await f.execute(f.command({operation:'set_item_state',itemId,expectedRevision:1,input:{state:'archived'}}));
    } else {
      f.actor(borrower);
      f.hub.saveDemoReports(reportLendingDemo(f.context(),f.hub.state,[],itemId,'Check listing',seedAt,'report'));
      const board=f.data.members.find(m=>m.id==='m-rusty')!;
      f.hub.saveDemoReports(resolveLendingDemo(board,f.data,f.hub.demoReports(),f.hub.state,'report',true,seedAt));
      const publicText=JSON.stringify({club:f.data,reports:f.hub.demoReports(),revision:f.hub.snapshot()});
      for(const privateText of [a,b,window.pickupOn,window.dueOn,'Private collection note'])assert.equal(publicText.includes(privateText),false);
    }
    f.actor(owner);
    const history=f.store.listMyReservations({scope:'history'}).items;
    assert.equal(history.length,2);
    assert.deepEqual(history.map(r=>[r.id,r.state,r.revision,r.endedReason]),[
      [b,'cancelled',2,by==='archive'?'Item archived':'Item removed'],
      [a,'cancelled',3,by==='archive'?'Item archived':'Item removed'],
    ]);
  }
});

test('dated demo pages apply visibility before their strict bounds and descend by timestamp and ID',async()=>{
  const f=fixture();
  const item=f.hub.state.items.find(row=>row.id===itemId)!;
  const rows:LendingItem[]=Array.from({length:102},(_,n)=>({...item,id:'card-'+String(n).padStart(3,'0'),
    createdAt:n===0?'2026-12-03T12:59:59.999Z':'2026-12-02T12:59:59.999Z'}));
  f.hub.state.items=rows;
  const dates={pickupOn:'2026-12-05',dueOn:'2026-12-07'};
  const first=f.store.listDateItems({...dates,limit:0});
  assert.deepEqual(first.items.map(r=>r.id),['card-000']);
  assert.deepEqual(JSON.parse(first.nextCursor!),{id:'card-000',createdAt:'2026-12-03T12:59:59.999Z'});
  const more=f.store.listDateItems({...dates,limit:102,cursor:first.nextCursor});
  assert.equal(more.items.length,100);
  assert.deepEqual(more.items.slice(0,2).map(r=>r.id),['card-101','card-100']);
  assert.deepEqual(JSON.parse(more.nextCursor!),{id:'card-002',createdAt:'2026-12-02T12:59:59.999Z'});
  assert.deepEqual(f.store.listDateItems({...dates,cursor:more.nextCursor}).items.map(r=>r.id),['card-001']);
  assert.equal(f.store.listDateItems({...dates,limit:null}).items.length,30);
  assert.deepEqual(Object.keys(first.items[0]).sort(),['area','category','createdAt','id','revision','title']);
  f.actor(owner);
  assert.deepEqual(f.store.listDateItems(dates),{items:[],nextCursor:null});
  for(const cursor of ['','{}','{"id":"card-000","createdAt":"impossible"}']){
    assert.throws(()=>f.store.listDateItems({...dates,cursor}),/page is no longer valid/);
    assert.throws(()=>f.store.listMyReservations({scope:'current',cursor}),/page is no longer valid/);
  }
});

test('only an authorized post-hash business refusal consumes an unseen dated key',async()=>{
  const f=fixture();
  const command=f.command({operation:'request_dates',itemId,input:initialWindow});
  let enter!:()=>void;
  let release!:()=>void;
  const hashing=new Promise<void>(resolve=>{enter=resolve;});
  const waited=new Promise<void>(resolve=>{release=resolve;});
  f.beforeHash(async()=>{enter();await waited;});
  const pending=f.execute(command);
  await hashing;
  f.clock('2026-12-03T13:00:00.000Z');
  f.actor(other);
  release();
  await assert.rejects(pending,/account or access changed/);
  assert.equal(f.hub.state.receipts.size,0);
  f.actor(borrower,{blocks:[{blockerId:owner,blockedId:borrower}]});
  await assert.rejects(()=>f.execute(command),e=>e instanceof Error && !(e instanceof LendingDateFinalRefusal) && /unavailable/.test(e.message));
  assert.equal(f.hub.state.receipts.size,0);
  f.actor(borrower);
  await assert.rejects(()=>f.execute(command),LendingDateFinalRefusal);
  assert.deepEqual(await f.execute(command),{removed:true});
  assert.equal(f.hub.state.loans.length,0);
  const fresh=await f.request(borrower,{...initialWindow,expectedDay:'2026-12-04'});
  assert.equal(fresh.state,'date_requested');
});

test('dated demo keysets compare equivalent offsets and retain sub-millisecond UTC order',()=>{
  const f=fixture();
  const item=f.hub.state.items.find(row=>row.id===itemId)!;
  const fast='2026-12-03T12:00:00.000002Z',slow='2026-12-03T12:00:00.000001Z';
  f.hub.state.items=[{...item,id:'card-z',createdAt:slow},{...item,id:'card-a',createdAt:fast}];
  const dates={pickupOn:'2026-12-05',dueOn:'2026-12-07'};
  const page=f.store.listDateItems({...dates,limit:1});
  assert.deepEqual(page.items.map(row=>row.id),['card-a']);
  assert.deepEqual(JSON.parse(page.nextCursor!),{id:'card-a',createdAt:fast});
  const equivalent=JSON.stringify({id:'card-a',createdAt:'2026-12-03T23:00:00.000002+11:00'});
  assert.deepEqual(f.store.listDateItems({...dates,cursor:equivalent}).items.map(row=>row.id),['card-z']);
});

test('dated demo reads each sample once and filter private reservation rows before pagination',async()=>{
  const f=fixture();
  const id=(await f.request()).reservationId!;
  const base=f.hub.state.loans.find(row=>row.id===id)!;
  f.hub.state.loans=Array.from({length:103},(_,n)=>({...base,id:'reservation-'+String(n).padStart(3,'0'),
    borrowerId:n===102?other:borrower,createdAt:n===0?'2026-12-03T12:59:59.999Z':'2026-12-02T12:59:59.999Z'}));
  const before=f.calls();
  const page=f.store.listMyReservations({scope:'current',limit:0});
  assert.equal(f.calls()-before,1);
  assert.deepEqual(page.items.map(row=>row.id),['reservation-000']);
  const cursor=JSON.parse(page.nextCursor!);
  assert.deepEqual(cursor,{id:'reservation-000',createdAt:'2026-12-03T12:59:59.999Z'});
  const more=f.store.listMyReservations({scope:'current',limit:201,cursor:page.nextCursor});
  assert.equal(more.items.length,100);
  assert.equal(more.items[0].id,'reservation-101');
  assert.deepEqual(f.store.listMyReservations({scope:'current',cursor:more.nextCursor}).items.map(row=>row.id),['reservation-001']);
  assert.equal(f.store.listMyReservations({scope:'current',limit:null}).items.length,30);
  assert.equal(f.store.getReservation('reservation-102'),null);
});

test('a new date delivery stalled in the hash uses the post-wait Melbourne day once',async()=>{
  const f=fixture();
  const command=f.command({operation:'request_dates',itemId,input:initialWindow});
  let release!:()=>void;
  let enter!:()=>void;
  const entered=new Promise<void>(resolve=>{enter=resolve;});
  const hashing=new Promise<void>(resolve=>{release=resolve;});
  f.beforeHash(async()=>{enter();await hashing;});
  const before=f.calls();
  const pending=f.execute(command);
  await entered;
  assert.equal(f.calls(),before);
  f.clock('2026-12-03T13:00:00.000Z');
  release();
  await assert.rejects(pending,/Melbourne date changed/);
  assert.equal(f.calls()-before,1);
  assert.equal(f.hub.state.loans.length,0);
  assert.deepEqual(await f.execute(command),{removed:true});
  assert.equal(f.calls()-before,1);
});

test('demo reservation detail and list give callers their own accepted terms',async()=>{
  const f=fixture();
  const {title,description,category,area}=f.hub.state.items.find(i=>i.id===itemId)!;
  const terms={title,description,category,area};
  const id=(await f.request()).reservationId!;
  await f.action(owner,id,'accept_dates',1,{expectedDay:'2026-12-03'});
  const reads=[
    ()=>f.store.getReservation(id),
    ()=>f.store.listMyReservations({scope:'current'}).items.find(row=>row.id===id),
  ];
  for(const read of reads){
    f.actor(borrower);
    const copy=read();
    assert.ok(copy?.kind==='reservation' && copy.terms);
    copy.terms.title='Edited in a borrower display';
    copy.terms.description='Edited description';
    for(const actor of [borrower,owner]){
      f.actor(actor);
      for(const fresh of reads){
        const view=fresh();
        assert.ok(view?.kind==='reservation');
        assert.deepEqual(view.terms,terms);
        assert.equal(view.revision,2);
      }
    }
    assert.deepEqual(f.hub.state.loans[0].terms,terms);
    assert.equal(f.hub.state.loans[0].revision,2);
  }
});

test('demo loan detail and list give callers their own terms for collected dated and ordinary loans',async()=>{
  for(const dated of [true,false]){
    const f=fixture();
    const {title,description,category,area}=f.hub.state.items.find(i=>i.id===itemId)!;
    const terms={title,description,category,area};
    let id:string;
    if(dated){
      id=(await f.request()).reservationId!;
      await f.action(owner,id,'accept_dates',1,{expectedDay:'2026-12-03'});
      await f.action(borrower,id,'agree_dates',2,{expectedDay:'2026-12-03'});
      f.clock('2026-12-04T13:00:00.000Z');
      await f.action(owner,id,'handover_dates',3,{expectedDay:'2026-12-05'});
    } else {
      id=(await f.execute(f.command({operation:'request_loan',itemId,input:{dueOn:'2026-12-06',expectedItemRevision:1}}))).loanId!;
      await f.action(owner,id,'accept',1);
      await f.action(borrower,id,'acknowledge',2);
      await f.action(owner,id,'handover',3);
    }
    const reads=[
      ()=>f.store.getLoan(id),
      ()=>f.store.listMyLoans({scope:'current'}).items.find(row=>row.id===id),
    ];
    for(const read of reads){
      f.actor(borrower);
      const copy=read();
      assert.ok(copy?.terms);
      copy.terms.area='Edited by a loan caller';
      copy.terms.category='radio';
      for(const actor of [borrower,owner]){
        f.actor(actor);
        for(const fresh of reads){
          const view=fresh();
          assert.deepEqual(view?.terms,terms);
          assert.equal(view.revision,4);
        }
      }
      assert.deepEqual(f.hub.state.loans[0].terms,terms);
      assert.equal(f.hub.state.loans[0].revision,4);
    }
  }
});
