// Shared-case adapter for the actual lending demo transaction store.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {addDays} from '../domain/dates';
import {LENDING_GONE,type LendingContext,type LoanAction} from '../domain/lending';
import type {ReservationAction} from '../domain/lendingReservations';
import type {Member} from '../domain/types';
import type {LendingPage} from './lending/lendingApi';
import {createLendingDemoStore} from './lending/lendingDemo';
import {LendingDateFinalRefusal,LendingRefused,type LendingCommand,type LendingResult} from './lending/lendingSession';
export type LendingParityCase=Record<string,unknown>&{name:string;as:string|null;allowed:boolean};

export async function lendingParityAnswer(c:LendingParityCase,data:{members:Member[]},today:string):Promise<string|null>{
 if(String(c.action).startsWith('lendingDate'))return lendingDateAnswer(c,data.members,today);
 let members=data.members;let actor='spanner';let sequence=0;
 const context=():LendingContext=>({me:members.find(m=>m.id===actor)??null,members,authIds:members.map(m=>m.id),blocks:[],reports:[],today});
 let current=context;
 const store=createLendingDemoStore({context:()=>current(),now:()=>`${today}T01:00:00.000Z`,newId:()=>`lending-${++sequence}`,sha256:async v=>createHash('sha256').update(v).digest('hex')});
 const execute=(command:Omit<LendingCommand,'requestId'>,requestId=`request-${++sequence}`)=>store.execute({...command,requestId},()=>{});
 const created=await execute({operation:'create_item',input:{category:'tools',title:'Torque wrench',description:'One wrench and case.',area:'Sunshine',audienceChapterId:c.audience==='club'?null:'west',state:'listed'}});
 const itemId=created.itemId!;let loanId:string|undefined;
 const seedState=String(c.seedState??(['lendingReadLoan','lendingAction'].includes(String(c.action))?'requested':''));
 const act=async(who:string,operation:LoanAction)=>{actor=who;const revision=store.getLoan(loanId!)!.revision;return execute({operation,loanId,expectedRevision:revision,input:operation==='accept'?{conditionNote:'Owner condition'}:{}});};
 if(seedState){
  actor='gravel';loanId=(await execute({operation:'request_loan',itemId,input:{dueOn:addDays(today,7),expectedItemRevision:1}})).loanId;
  if(seedState!=='requested')await act('spanner','accept');
  if(['out','return_claimed','returned'].includes(seedState)){await act('gravel','acknowledge');await act('spanner','handover');}
  if(seedState==='return_claimed')await act('gravel','claim_return');
  if(seedState==='returned')await act('spanner','confirm_return');
 }
 actor=c.as??'';
 members=members.map(m=>m.id===actor?{...m,...(c.actorApproval?{approval:c.actorApproval as Member['approval']}:{}),...(c.rulesNotAgreed?{postingRulesAcceptedOn:null}:{})}:m);
 current=()=>({...context(),blocks:c.block?[{blockerId:c.block==='owner'?'spanner':'gravel',blockedId:c.block==='owner'?'gravel':'spanner'}]:[]});
 if(c.eraseOwner)store.eraseAccount('spanner');
 try{
  if(c.action==='lendingReadItem'){
   const i=store.getItem(itemId);if(!i)return LENDING_GONE;
   assert.equal(i.available,true);assert.equal('borrowerId'in i,false);assert.equal('acceptedCondition'in i,false);
  }else if(c.action==='lendingReadLoan'){
   const l=store.getLoan(loanId!);if(!l)return LENDING_GONE;
   if(c.settlement){assert.equal(l.visibility,'settlement');assert.equal(l.counterparty,null);assert.equal(l.terms,null);assert.equal(l.acceptedCondition,'');}
   else if(seedState==='reserved')assert.equal(l.acceptedCondition,'Owner condition');
   if(c.eraseOwner){assert.equal(l.state,'out');assert.equal(l.itemTitle,'Item no longer listed');}
  }else if(c.action==='lendingRequest'){
   const result=await execute({operation:'request_loan',itemId,input:{dueOn:String(c.dueOn??addDays(today,Number(c.dueDays??7))),expectedItemRevision:1}});
   assert.equal(result.state,'requested');assert.equal(store.getItem(itemId)?.available,true);
  }else if(c.action==='lendingAction'){
   const l=store.getLoan(loanId!);const operation=c.loanAction as LoanAction;
   const command:LendingCommand={operation,loanId,expectedRevision:Number(c.expectedRevision??l?.revision??1),requestId:'case-action',input:c.note?{conditionNote:String(c.note)}:{}};
   const first=await store.execute(command,()=>{});
   if(operation==='claim_return'){assert.equal(first.state,'return_claimed');assert.equal(store.getItem(itemId)?.available,false);}
   if(operation==='confirm_return'){assert.equal(first.state,'returned');assert.equal(store.getItem(itemId)?.state,'paused');}
   if(c.retry){
    const replay=await store.execute(c.changedPayload?{...command,input:{conditionNote:'Changed'}}:command,()=>{});assert.deepEqual(replay,first);
    if(operation==='remove_my_history'){assert.deepEqual(replay,{removed:true});assert.equal(store.getLoan(loanId!),null);}
    else assert.equal(store.getLoan(loanId!)?.revision,first.revision);
   }
  }else throw new Error(`Unknown lending parity action: ${String(c.action)}`);
  return null;
 }catch(error){return error instanceof Error?error.message:String(error);}
}

function assertDatedPage<T>(page:LendingPage<T>,expectsCursor=false):LendingPage<T>{
 const keys=Reflect.ownKeys(page);
 assert.ok(keys.length===2 && keys.includes('items') && keys.includes('nextCursor') && Array.isArray(page.items),
  'Unexpected dated page envelope');
 if(expectsCursor)assert.ok(typeof page.nextCursor==='string' && page.nextCursor.length>0,'Missing dated page continuation');
 else assert.equal(page.nextCursor,null,'Unexpected cursor on a terminal dated page');
 return page;
}

async function lendingDateAnswer(c:LendingParityCase,members:Member[],today:string):Promise<string|null>{
 const owner='spanner',borrower='gravel',other='torque';
 let actor:string|null=owner,sequence=0,instant=0;
 const age=Number(c.age??0);
 const seedDay=addDays(today,-age);
 let day=seedDay;
 let blocks:LendingContext['blocks']=[],reports:LendingContext['reports']=[];
 const store=createLendingDemoStore({
  context:()=>({me:members.find(m=>m.id===actor)??null,members,authIds:members.map(m=>m.id),blocks,reports,today:day}),
  now:()=>`${day}T01:00:${String(instant).padStart(2,'0')}.000Z`,
  newId:()=>`dates-${++sequence}`,
  sha256:async value=>createHash('sha256').update(value).digest('hex'),
 });
 const run=(command:LendingCommand)=>store.execute(command,()=>{});
 const send=(as:string,command:Omit<LendingCommand,'requestId'>)=>{
  actor=as;
  return run({...command,requestId:`seed-${++sequence}`});
 };
 const create=async(title:string,as=owner,state='listed')=>(await send(as,{
  operation:'create_item',input:{category:'tools',title,description:'One wrench and case.',area:'Sunshine',
   audienceChapterId:c.audience==='club'?null:members.find(m=>m.id===as)!.chapterId,state},
 })).itemId!;
 const dateBody=(pickupOn:string,dueOn:string,expectedItemRevision=1,expectedDay=day)=>({pickupOn,dueOn,expectedItemRevision,expectedDay});
 const seedRequest=async(itemId:string)=>(await send(borrower,{
  operation:'request_dates',itemId,input:dateBody(addDays(day,2),addDays(day,4)),
 })).reservationId!;
 const originalCondition='Owner condition';
 const datedAction=(loanId:string,operation:ReservationAction,expectedRevision:number,expectedDay=day):Omit<LendingCommand,'requestId'>=>({
  loanId,operation,expectedRevision,input:operation==='accept_dates'?{expectedDay,conditionNote:originalCondition}
   :operation==='agree_dates'||operation==='handover_dates'?{expectedDay}:{},
 });
 const oldAction=(as:string,loanId:string,operation:LoanAction,expectedRevision:number)=>
  send(as,{loanId,operation,expectedRevision,input:{}});
 const readFirstFailure=async(command:LendingCommand,tag:unknown):Promise<Error>=>{
  try {await run(command);}catch(error){
   assert.ok(error instanceof Error);
   assert.equal(error instanceof LendingDateFinalRefusal,tag==='final');
   return error;
  }
  assert.fail('The command did not refuse.');
 };
 const finishReceipt=async(id:string)=>assert.equal((await oldAction(owner,id,'confirm_return',4)).state,'returned');
 if(typeof c.ordinaryDue==='number'){
  // Seed physical custody when its due date was still on time.
  day=addDays(today,Math.min(-age,c.ordinaryDue));
 }
 const itemId=await create('Torque wrench');
 let oldId:string|undefined;
 if(typeof c.ordinaryDue==='number'){
  oldId=(await send(other,{operation:'request_loan',itemId,input:{dueOn:addDays(today,c.ordinaryDue),expectedItemRevision:1}})).loanId!;
  await oldAction(owner,oldId,'accept',1);
  await oldAction(other,oldId,'acknowledge',2);
  await oldAction(owner,oldId,'handover',3);
 }
 day=seedDay;
 let reservationId:string|undefined;
 const expectedWindow={pickupOn:addDays(seedDay,2),dueOn:addDays(seedDay,4)};
 if(c.dated){
  reservationId=await seedRequest(itemId);
  if(c.dated==='held'||c.dated==='agreed')await send(owner,datedAction(reservationId,'accept_dates',1));
  if(c.dated==='agreed')await send(borrower,datedAction(reservationId,'agree_dates',2));
 }
 const pageIds=[c.action==='lendingDateSearch'?itemId:reservationId!];
 if(c.page){
  instant++;
  const newer:string[]=[];
  for(const title of ['Drill','Socket']){
   const id=await create(title);
   newer.push(c.action==='lendingDateSearch'?id:await seedRequest(id));
  }
  pageIds.unshift(...newer.sort().reverse());
  instant++;
  if(c.action==='lendingDateSearch'){
   await create('Own gear',borrower);
   await create('Other chapter', 'crank');
  }else{
   const excluded=await seedRequest(await create('Withdrawn gear'));
   await send(borrower,datedAction(excluded,'withdraw_dates',1));
  }
 }
 day=today;
 if(c.receipt){
  await finishReceipt(oldId!);
  assert.equal(store.getItem(itemId)?.state,'paused');
 }
 if(c.block)blocks=[{blockerId:c.block==='owner'?owner:borrower,blockedId:c.block==='owner'?borrower:owner}];
 if(c.reported)reports=[{targetId:itemId,reporterId:c.as!}];
 if(c.eraseOwner)store.eraseAccount(owner);
 actor=c.as;
 const offsets=(c.window??[2,4]) as [number,number];
 const window={pickupOn:addDays(today,offsets[0]),dueOn:addDays(today,offsets[1])};
 const mutationKey='case-dates';
 const assertPrivacy=(id:string)=>{
  assert.equal(store.getLoan(id),null);
  assert.ok(store.listMyLoans({itemId}).items.every(row=>row.id!==id));
 };
 const assertDatedResult=(result:LendingResult,expectedId:string,revision:number,state:unknown)=>{
  assert.deepEqual(result,{reservationId:expectedId,itemId,revision,state});
 };
 const assertPages=<T extends {id:string;createdAt:string}>(read:(cursor?:string)=>LendingPage<T>)=>{
  const first=assertDatedPage(read(),true);
  assert.deepEqual(first.items.map(r=>r.id),pageIds.slice(0,2));
  const cursor=first.nextCursor!;
  const last=first.items[1];
  assert.deepEqual(JSON.parse(cursor),{id:last.id,createdAt:last.createdAt});
  const next=assertDatedPage(read(cursor));
  assert.deepEqual(next.items.map(r=>r.id),pageIds.slice(2));
  return [...first.items,...next.items];
 };
 try {
  if(c.action==='lendingDateSearch'){
   const cards=c.page?assertPages(cursor=>store.listDateItems({...window,cursor,limit:2})):
    assertDatedPage(store.listDateItems({...window,itemId})).items;
   assert.equal(cards.length,c.rows);
   assert.ok(cards.every(card=>c.page||card.id===itemId));
   for(const card of cards){
    assert.deepEqual(Object.keys(card).sort(),['area','category','createdAt','id','revision','title']);
   }
  } else if(c.action==='lendingDateRequest'){
   const command:LendingCommand={requestId:mutationKey,operation:'request_dates',itemId,
    input:dateBody(window.pickupOn,window.dueOn,c.receipt?2:1)};
   if(!c.allowed){
    const error=await readFirstFailure(command,c.tag);
    if(c.retry && c.tag==='final'){
     assert.deepEqual(await run(command),{removed:true});
     assert.deepEqual(await run({...command,input:dateBody(addDays(today,2),addDays(today,4))}),{removed:true});
    }
    if(c.retry && c.tag==='unfenced'){
     blocks=[];
     if(c.receipt){await send(owner,{operation:'set_item_state',itemId,expectedRevision:2,input:{state:'listed'}});actor=c.as;}
     const result=await run({...command,input:dateBody(addDays(today,2),addDays(today,4),c.receipt?3:1)});
     assertDatedResult(result,result.reservationId!,1,'date_requested');
    }
    return error.message;
   }
   const result=await run(command);
   const id=result.reservationId!;
   assert.ok(id);
   assertDatedResult(result,id,1,'date_requested');
   if(c.retry)assert.deepEqual(await run(command),result);
   const details=store.getReservation(id);
   assert.equal(details?.kind,'reservation');
   assert.deepEqual({pickupOn:details.pickupOn,dueOn:details.dueOn},window);
   assertPrivacy(id);
   actor=other;
   assert.equal(store.getReservation(id),null);
   assert.deepEqual(assertDatedPage(store.listMyReservations({scope:'current'})).items,[]);
  } else if(c.action==='lendingDateAction'){
   const id=reservationId!;
   if(c.dateAction==='legacy_request'){
    assert.equal(store.getItem(itemId)?.available,true);
    const error=await readFirstFailure({
     operation:'request_loan',requestId:mutationKey,itemId,input:{dueOn:window.dueOn,expectedItemRevision:1},
    },c.tag);
    assert.ok(error instanceof LendingRefused);
    return error.message;
   }
   const before=store.getReservation(id);
   assert.equal(before?.kind,'reservation');
   const expectedDay=c.rollover?addDays(today,-1):today;
   const command:LendingCommand={...datedAction(id,c.dateAction as ReservationAction,before.revision,expectedDay),requestId:mutationKey};
   if(c.rollover)day=expectedDay;
   if(!c.allowed){
    const error=await readFirstFailure(command,c.tag);
    if(c.retry)assert.deepEqual(await run(command),{removed:true});
    assert.deepEqual(store.getReservation(id),before);
    return error.message;
   }
   const result=await run(command);
   assertDatedResult(result,id,before.revision+1,c.state);
   day=today;
   if(c.retry)assert.deepEqual(await run(command),result);
   const after=store.getReservation(id);
   if(c.rollover){
    const stale={...command,requestId:'dates-unseen'};
    assert.equal((await readFirstFailure(stale,'final')).message,'The Melbourne date changed. Refresh and review this action.');
    assert.deepEqual(await run(stale),{removed:true});
   }
   if(c.state==='out'){
    assert.deepEqual(after,{kind:'loan',loanId:id,...expectedWindow});
    const loan=store.getLoan(id);
    assert.equal(loan?.state,'out');
    assert.equal(loan.revision,before.revision+1);
    assert.equal('pickupOn' in loan,false);
    assert.equal(loan.acceptedCondition,originalCondition);
    assert.equal(loan.acknowledgedAt,before.acknowledgedAt);
    assert.ok(store.listMyLoans({itemId,scope:'current'}).items.some(row=>row.id===id));
    const current=assertDatedPage(store.listMyReservations({scope:'current'}));
    assert.ok(current.items.every(row=>row.id!==id));
   }else{
    assert.equal(after?.kind,'reservation');
    assert.equal(after.state,c.state);
    assert.equal(after.revision,before.revision+1);
    assert.equal(after.acceptedCondition,originalCondition);
    if(c.dateAction==='agree_dates')assert.ok(after.acknowledgedAt);
    assertPrivacy(id);
   }
  } else if(c.action==='lendingDateRead'){
   if(c.page){
    const records=assertPages(cursor=>store.listMyReservations({scope:'current',limit:2,cursor}));
    assert.equal(records.length,c.rows);
    assert.ok(records.every(record=>record.kind==='reservation' && record.role==='owner'));
    return null;
   }
   const record=store.getReservation(reservationId!);
   if(c.missing){
    assert.equal(record,null);
    assert.deepEqual(assertDatedPage(store.listMyReservations({scope:'current'})).items,[]);
   }else{
    assert.equal(record?.kind,'reservation');
    assert.equal(record.role,actor===owner?'owner':'borrower');
    assert.equal(record.visibility,c.visibility);
    assert.equal(record.timing,c.timing);
    assert.deepEqual(record.actions,c.actions);
    assert.deepEqual({pickupOn:record.pickupOn,dueOn:record.dueOn},expectedWindow);
    const scope=c.eraseOwner?'history':'current';
    assert.deepEqual(assertDatedPage(store.listMyReservations({scope})).items,[record]);
    assertPrivacy(reservationId!);
    if(c.visibility==='settlement'){
     assert.equal(record.terms,null);
     assert.equal(record.counterparty,null);
     assert.equal(record.acceptedCondition,'');
     assert.equal(record.itemTitle,'Item no longer listed');
    }else{
     assert.equal(record.terms?.title,'Torque wrench');
     assert.equal(record.counterparty?.id,actor===owner?borrower:owner);
     assert.equal(record.acceptedCondition,originalCondition);
    }
    if(c.eraseOwner){
     assert.equal(record.state,'cancelled');
     assert.equal(record.endedReason,'Account no longer available');
    }
   }
  } else throw new Error(`Unknown dated lending parity action: ${String(c.action)}`);
  return null;
 }catch(error){
  if(c.action==='lendingDateSearch' && !c.allowed && error instanceof Error && !(error instanceof assert.AssertionError))
   return error.message;
  if(error instanceof LendingRefused)throw new Error(`${c.name}: unexpected lending refusal: ${error.message}`,{cause:error});
  throw error;
 }
}
