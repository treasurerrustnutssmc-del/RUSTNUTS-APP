import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLendingLifecycle, createLendingRead } from './lendingLifecycle';
import { createLendingLive, lendingTransport } from './lendingLive';
import { createLendingSessions, LENDING_PENDING, type LendingCommand } from './lendingSession';

const actor='owner';
const item='00000000-0000-4000-8000-000000000001';
const newer='00000000-0000-4000-8000-000000000002';
const loan='00000000-0000-4000-8000-000000000011';
const createdAt='2026-12-03T12:59:59.999999+00:00';
const expectedDay='2026-12-03';
const search={pickupOn:'2026-12-05',dueOn:'2026-12-07'};
const card={id:item,title:'Wrench',category:'tools',area:'West',revision:1,createdAt};
const reservation={kind:'reservation',id:loan,itemId:item,revision:1,state:'date_requested',...search,role:'owner',visibility:'participant',
  itemTitle:'Wrench',counterparty:{id:'borrower',name:'Borrower'},terms:null,acceptedCondition:'',acknowledgedAt:null,timing:'upcoming',
  pickupBlocked:false,actions:['accept_dates','decline_dates'],createdAt,updatedAt:createdAt,endedReason:null};
const output=(value:unknown)=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
const session=()=>({data:{session:{user:{id:actor},access_token:'pinned-owner'}},error:null});
function deferred<T>() {
  let resolve!:(value:T)=>void;
  const promise=new Promise<T>(done=>{resolve=done;});
  return {promise,resolve};
}
function fixture() {
  const life=createLendingLifecycle();
  const change=(allowed:boolean)=>life.update({actor,allowed,mode:'live',source:'club'});
  change(true);
  let reply:()=>Response|Promise<Response>=()=>output(null);
  let authenticate=async()=>session();
  let beforeDispatch=()=>{};
  const calls:{rpc:string;body:Record<string,unknown>;token:string|null}[]=[];
  const fetcher:typeof fetch=async(url,init)=>{
    calls.push({rpc:String(url).split('/').at(-1)!,body:JSON.parse(String(init?.body)),token:new Headers(init?.headers).get('Authorization')});
    return reply();
  };
  const live=createLendingLive({db:{auth:{getSession:()=>authenticate()},transport:(token,guard)=>{
    beforeDispatch();
    return lendingTransport('https://synthetic.invalid','sb_publishable_synthetic',token,guard,fetcher);
  }},begin:()=>({actor,guard:life.capture()})});
  return {live,calls,life,change,reply:(fn:typeof reply)=>{reply=fn;},auth:(fn:typeof authenticate)=>{authenticate=fn;},beforeDispatch:(fn:()=>void)=>{beforeDispatch=fn;}};
}

test('actual live client sends dated RPC keys, pins auth and follows precise descending cursors',async()=>{
  const f=fixture();
  const firstCursor=JSON.stringify({id:newer,createdAt});
  f.reply(()=>output({items:[{...card,id:newer}],nextCursor:firstCursor}));
  const first=await f.live.listDateItems({...search,limit:0});
  assert.deepEqual(first.items.map(row=>row.id),[newer]);
  assert.equal(first.nextCursor,firstCursor);
  f.reply(()=>output({items:[card],nextCursor:null}));
  assert.deepEqual((await f.live.listDateItems({...search,itemId:item,limit:null,cursor:first.nextCursor})).items,[card]);
  f.reply(()=>output({items:[reservation],nextCursor:null}));
  assert.deepEqual((await f.live.listMyReservations({scope:'current',limit:201})).items,[reservation]);
  f.reply(()=>output(reservation));
  assert.deepEqual(await f.live.getReservation(loan),reservation);
  const pointer={kind:'loan',loanId:loan,...search};
  f.reply(()=>output(pointer));
  assert.deepEqual(await f.live.getReservation(loan),pointer);
  assert.deepEqual(f.calls,[
    {rpc:'lending_date_items_page',body:{p_pickup_on:search.pickupOn,p_due_on:search.dueOn,p_item:null,p_cursor:null,p_limit:1},token:'Bearer pinned-owner'},
    {rpc:'lending_date_items_page',body:{p_pickup_on:search.pickupOn,p_due_on:search.dueOn,p_item:item,p_cursor:firstCursor,p_limit:30},token:'Bearer pinned-owner'},
    {rpc:'my_lending_reservations_page',body:{p_scope:'current',p_cursor:null,p_limit:100},token:'Bearer pinned-owner'},
    {rpc:'lending_reservation',body:{p_loan:loan},token:'Bearer pinned-owner'},
    {rpc:'lending_reservation',body:{p_loan:loan},token:'Bearer pinned-owner'},
  ]);
  for(const cursor of ['','{}','{"id":"synthetic","createdAt":"2026-12-03T12:59:59.999999+00:00"}']){
    await assert.rejects(()=>f.live.listDateItems({...search,cursor}),/page is no longer valid/);
    await assert.rejects(()=>f.live.listMyReservations({scope:'history',cursor}),/page is no longer valid/);
  }
  assert.equal(f.calls.length,5);
  f.reply(()=>output({items:[{...card,id:newer}],nextCursor:null}));
  await assert.rejects(()=>f.live.listDateItems({...search,itemId:item}),/could not be read/);
  f.reply(()=>output({...pointer,loanId:newer}));
  await assert.rejects(()=>f.live.getReservation(loan),/could not be read/);
});

test('dated reads recheck access during auth and hide a page that returns after access restoration',async()=>{
  const f=fixture();
  const auth=deferred<ReturnType<typeof session>>();
  f.auth(()=>auth.promise);
  const initial=f.live.listMyReservations({scope:'current'});
  f.change(false);
  f.change(true);
  auth.resolve(session());
  await assert.rejects(initial,/account or access changed/);
  assert.deepEqual(f.calls,[]);
  const late=deferred<Response>();
  const entered=deferred<void>();
  f.reply(()=>{entered.resolve();return late.promise;});
  const read=createLendingRead<Awaited<ReturnType<typeof f.live.listMyReservations>>>();
  const pending=read.load('same',f.life.capture(),()=>f.live.listMyReservations({scope:'current'}));
  await entered.promise;
  f.change(false);
  f.change(true);
  late.resolve(output({items:[reservation],nextCursor:null}));
  await pending;
  assert.equal(read.snapshot('same').data,null);
  assert.equal(f.calls.length,1);
});

test('lost dated delivery retains a single exact action through server refusal or opaque closure',async()=>{
  for(const lostRefusal of [false,true]){
    const f=fixture();
    const s=createLendingSessions().get(actor,'live');
    const key='2026-12-03-key';
    const request={operation:'request_dates' as const,itemId:item,input:{...search,expectedItemRevision:1,expectedDay}};
    const submit=(draft?:typeof request)=>s.submit(draft,()=>key,f.life.capture(),c=>f.live.execute(c,f.life.capture()));

    f.auth(async()=>{throw new Error('lost before dispatch');});
    assert.equal(await submit(request),null);
    assert.equal(f.calls.length,0);
    assert.equal(s.snapshot().phase,'uncertain');
    await assert.rejects(()=>s.submit({operation:'create_item',input:{}},()=> 'legacy',f.life.capture(),c=>f.live.execute(c,f.life.capture())),
      error=>error instanceof Error && error.message===LENDING_PENDING);
    f.auth(async()=>session());
    f.reply(()=>new Response(JSON.stringify({message:'Permission expired'}),{status:403}));
    assert.equal(await submit(),null);
    assert.equal(s.snapshot().command?.input.expectedDay,expectedDay);
    f.reply(()=>output({refused:'This reservation is unavailable.'}));
    assert.equal(await submit(),null);
    assert.equal(s.snapshot().phase,'uncertain');

    if(lostRefusal){
      f.reply(()=>{throw new Error('reply was lost');});
      assert.equal(await submit(),null);
      assert.equal(s.snapshot().phase,'uncertain');
      f.reply(()=>output({removed:true}));
      assert.deepEqual(await submit(),{removed:true});
      assert.equal(s.snapshot().phase,'complete');
      assert.equal(s.clearCompleted(),true);
    } else {
      f.reply(()=>output({refused:'The Melbourne date changed. Refresh and review this action.',final:true}));
      assert.equal(await submit(),null);
      assert.equal(s.snapshot().phase,'refused');
    }
    assert.equal(s.snapshot().command,null);
    for(const call of f.calls)assert.deepEqual(call,{
      rpc:'request_lending_dates',body:{p_request:key,p_item:item,p_input:request.input},token:'Bearer pinned-owner',
    });
    f.reply(()=>output({reservationId:loan,itemId:item,revision:1,state:'date_requested'}));
    const fresh={...request,input:{...request.input,expectedDay:'2026-12-04'}};
    const result=await s.submit(fresh,()=> 'fresh-key',f.life.capture(),c=>f.live.execute(c,f.life.capture()));
    assert.equal(result?.reservationId,loan);
    assert.equal(f.calls.at(-1)?.body.p_request,'fresh-key');
  }
});

test('a late dated success is hidden, then the same action returns its original receipt',async()=>{
  const f=fixture();
  const s=createLendingSessions().get(actor,'live');
  const entered=deferred<void>();
  const delayed=deferred<Response>();
  const receipt={reservationId:loan,itemId:item,revision:4,state:'out'};
  const draft={operation:'handover_dates' as const,loanId:loan,expectedRevision:3,input:{expectedDay}};
  f.reply(()=>{entered.resolve();return delayed.promise;});
  const send=(c:LendingCommand)=>f.live.execute(c,f.life.capture());
  const pending=s.submit(draft,()=> 'handover-key',f.life.capture(),send);
  await entered.promise;
  await assert.rejects(()=>s.submit({...draft,operation:'agree_dates'},()=> 'another',f.life.capture(),send),/pending action/);
  f.change(false);
  f.change(true);
  delayed.resolve(output(receipt));
  await pending;
  assert.equal(s.snapshot().phase,'uncertain');
  f.reply(()=>output(receipt));
  assert.deepEqual(await s.submit(undefined,()=> 'replacement-key',f.life.capture(),send),receipt);
  assert.deepEqual(f.calls,Array.from({length:2},()=>({
    rpc:'act_on_lending_dates',body:{p_request:'handover-key',p_loan:loan,p_revision:3,p_action:'handover_dates',p_input:{expectedDay}},
    token:'Bearer pinned-owner',
  })));
});

test('dated live parsing verifies the target that was sent even if a caller mutates its object',async()=>{
  const f=fixture();
  const query={...search,itemId:item};
  const readStarted=deferred<void>();
  const readReply=deferred<Response>();
  f.reply(()=>{readStarted.resolve();return readReply.promise;});
  const reading=f.live.listDateItems(query);
  await readStarted.promise;
  query.itemId=newer;
  readReply.resolve(output({items:[card],nextCursor:null}));
  assert.deepEqual((await reading).items,[card]);
  assert.equal(f.calls[0].body.p_item,item);

  const command:LendingCommand={operation:'handover_dates',requestId:'immutable-target',loanId:loan,expectedRevision:3,input:{expectedDay}};
  const writeStarted=deferred<void>();
  const writeReply=deferred<Response>();
  f.reply(()=>{writeStarted.resolve();return writeReply.promise;});
  const writing=f.live.execute(command,f.life.capture());
  await writeStarted.promise;
  command.operation='agree_dates';
  command.loanId=newer;
  const receipt={reservationId:loan,itemId:item,revision:4,state:'out'};
  writeReply.resolve(output(receipt));
  assert.deepEqual(await writing,receipt);
  assert.equal(f.calls[1].body.p_loan,loan);
});

test('dated guard checks the SDK fetch boundary after the pinned token resolves',async()=>{
  const f=fixture();
  f.beforeDispatch(()=>queueMicrotask(()=>{f.change(false);f.change(true);}));
  await assert.rejects(()=>f.live.getReservation(loan),/account or access changed/);
  assert.deepEqual(f.calls,[]);
});

test('direct live accepts send the input captured before an auth wait',async()=>{
  for(const dated of [true,false]){
    const f=fixture();
    const started=deferred<void>();
    const auth=deferred<ReturnType<typeof session>>();
    f.auth(()=>{started.resolve();return auth.promise;});
    const operation=dated?'accept_dates':'accept';
    const original=dated?{expectedDay:'2026-12-03',conditionNote:'Original condition'}:{conditionNote:'Original condition'};
    const originalReceipt=dated?{reservationId:loan,itemId:item,revision:2,state:'date_held'}:{loanId:loan,itemId:item,revision:2,state:'reserved'};
    const command:LendingCommand={requestId:'accepted-original',operation,loanId:loan,expectedRevision:1,input:{...original}};
    f.reply(()=>output(originalReceipt));
    const pending=f.live.execute(command,f.life.capture());
    await started.promise;
    assert.deepEqual(f.calls,[]);
    if(dated)command.input.expectedDay='2026-12-04';
    command.input.conditionNote='Changed while authentication was pending';
    auth.resolve(session());
    assert.deepEqual(await pending,originalReceipt);
    assert.deepEqual(f.calls,[{
      rpc:dated?'act_on_lending_dates':'act_on_lending_loan',
      body:{p_request:'accepted-original',p_loan:loan,p_revision:1,p_action:operation,p_input:original},
      token:'Bearer pinned-owner',
    }]);
  }
});
