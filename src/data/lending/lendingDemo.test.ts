import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import type { Member } from '../../domain/types';
import type { LendingContext } from '../../domain/lending';
import { createLendingDemoStore, emptyLendingDemoState } from './lendingDemo';
import type { LendingCommand, LendingOperation } from './lendingSession';
const now='2026-12-03T01:00:00Z';
const member=(id:string):Member=>({id,fullName:id,roadName:null,chapterId:'west',status:'full',approval:'approved',joinedOn:null,patchedOn:null,fngStartedOn:null,bio:null,sharePhone:false,appliedOn:null,onHiatus:false});
const input={category:'tools',title:'Torque wrench',description:'One wrench and case.',area:'Sunshine',audienceChapterId:'west',state:'listed'};
function fixture() {
  let n=0;const members=['owner','borrower','other'].map(member);let context:LendingContext={me:members[0],members,authIds:members.map(m=>m.id),blocks:[],reports:[],today:'2026-12-03'};
  const state=emptyLendingDemoState();const store=createLendingDemoStore({context:()=>context,now:()=>now,newId:()=>`generated-${++n}`,sha256:async s=>createHash('sha256').update(s).digest('hex')},state);
  const actor=(id:string)=>{context={...context,me:context.members.find(m=>m.id===id)??null};};
  const write=(who:string,operation:LendingOperation,body:Record<string,unknown>,source:Partial<LendingCommand>={})=>{actor(who);return store.execute({requestId:`key-${++n}`,operation,input:body,...source},()=>{});};
  return {state,store,actor,write,context:()=>context,change:(patch:Partial<LendingContext>)=>{context={...context,...patch};}};
}
async function borrowed(f:ReturnType<typeof fixture>) {
  const item=(await f.write('owner','create_item',input)).itemId!;
  const requested=await f.write('borrower','request_loan',{dueOn:'2026-12-10',expectedItemRevision:1},{itemId:item});const id=requested.loanId!;
  await f.write('owner','accept',{conditionNote:'Owner condition'},{loanId:id,expectedRevision:1});
  await f.write('borrower','acknowledge',{}, {loanId:id,expectedRevision:2});
  await f.write('owner','handover',{}, {loanId:id,expectedRevision:3});return {item,id};
}
test('demo completes explicit custody flow and receipt returns item to paused',async()=>{
  const f=fixture();const {item,id}=await borrowed(f);f.actor('borrower');assert.equal(f.store.getLoan(id)?.state,'out');
  await f.write('borrower','claim_return',{conditionNote:'Borrower return'}, {loanId:id,expectedRevision:4});
  assert.equal(f.store.getItem(item)?.available,false);
  await f.write('owner','confirm_return',{conditionNote:'Owner receipt'}, {loanId:id,expectedRevision:5});
  assert.equal(f.store.getItem(item)?.state,'paused');assert.equal(f.store.getLoan(id)?.returnCondition,'Borrower return');
  assert.equal(f.store.listItems({scope:'available'}).items.length,0);
});
test('exact receipt replay survives later source loss without republishing and changed payload is refused',async()=>{
  const f=fixture();const command:LendingCommand={requestId:'same',operation:'create_item',input};
  const saved=await f.store.execute(command,()=>{});await f.write('owner','set_item_state',{state:'archived'},{itemId:saved.itemId,expectedRevision:1});
  assert.deepEqual(await f.store.execute(command,()=>{}),saved);assert.equal(f.state.items.length,1);
  await assert.rejects(()=>f.store.execute({...command,input:{...input,title:'Other item'}},()=>{}),/used|different/);
  f.change({me:{...f.context().me!,status:'family'}});await assert.rejects(()=>f.store.execute(command,()=>{}),/approved/);
});
test('competing acceptance and exact retries have one atomic outcome in the demo transaction queue',async()=>{
  const f=fixture();const item=(await f.write('owner','create_item',input)).itemId!;
  const a=(await f.write('borrower','request_loan',{dueOn:'2026-12-10',expectedItemRevision:1},{itemId:item})).loanId!;
  const b=(await f.write('other','request_loan',{dueOn:'2026-12-10',expectedItemRevision:1},{itemId:item})).loanId!;f.actor('owner');
  const first:LendingCommand={requestId:'accept-a',operation:'accept',loanId:a,expectedRevision:1,input:{}};
  const outcomes=await Promise.allSettled([f.store.execute(first,()=>{}),f.store.execute({...first,requestId:'accept-b',loanId:b},()=>{}),f.store.execute(first,()=>{})]);
  assert.equal(outcomes[0].status,'fulfilled');assert.equal(outcomes[1].status,'rejected');assert.equal(outcomes[2].status,'fulfilled');
  assert.equal(f.state.loans.filter(l=>l.state==='reserved').length,1);assert.equal(f.state.loans.find(l=>l.id===a)?.revision,2);
});
test('current context is checked after asynchronous hashing before any new receipt or record',async()=>{
  const f=fixture();let release!:(s:string)=>void;const waiting=new Promise<string>(r=>{release=r;});
  const store=createLendingDemoStore({context:f.context,now:()=>now,newId:()=> 'new',sha256:()=>waiting},f.state);
  const pending=store.execute({requestId:'key',operation:'create_item',input},()=>{});
  await Promise.resolve();f.change({me:{...f.context().me!,approval:'suspended'}});release('hash');
  await assert.rejects(()=>pending,/approved/);assert.equal(f.state.items.length,0);assert.equal(f.state.receipts.size,0);
});
test('blocked parties get settlement only and board/third party cannot read private loans',async()=>{
  const f=fixture();const {item,id}=await borrowed(f);f.change({blocks:[{blockerId:'borrower',blockedId:'owner'}]});f.actor('borrower');
  assert.equal(f.store.getItem(item),null);const redacted=f.store.getLoan(id)!;assert.equal(redacted.visibility,'settlement');assert.equal(redacted.acceptedCondition,'');assert.equal(redacted.counterparty,null);
  await f.write('borrower','claim_return',{conditionNote:'Returned'}, {loanId:id,expectedRevision:4});
  f.actor('other');assert.equal(f.store.getLoan(id),null);assert.equal(f.store.listMyLoans({}).items.length,0);
});
test('terminal removal consumes all actor loan keys without retaining note fingerprints or resurrecting erased payload',async()=>{
  const f=fixture();const {id}=await borrowed(f);await f.write('owner','confirm_return',{}, {loanId:id,expectedRevision:4});
  const original=f.state.receipts.values().find(r=>r.actorId==='borrower' && r.operation==='request_loan')!;
  const requestId=original.requestId;
  await f.write('borrower','remove_my_history',{}, {loanId:id,expectedRevision:5});assert.equal(f.store.getLoan(id),null);
  assert.deepEqual(f.state.receipts.get(JSON.stringify(['borrower',requestId])),{actorId:'borrower',requestId,operation:'request_loan',removed:true});
  assert.deepEqual(await f.store.execute({requestId,operation:'request_loan',itemId:'no longer retained',input:{}},()=>{}),{removed:true});
  await f.write('owner','remove_my_history',{}, {loanId:id,expectedRevision:6});assert.equal(f.state.loans.length,0);
  assert.equal([...f.state.receipts.values()].some(r=>JSON.stringify(r).includes('Owner condition')),false);
});
test('account erasure removes identity and authored private text but preserves anonymous physical custody',async()=>{
  const f=fixture();const {item,id}=await borrowed(f);f.store.eraseAccount('borrower');
  f.change({authIds:['owner','other']});f.actor('owner');const v=f.store.getLoan(id)!;
  assert.equal(v.state,'out');assert.equal(v.counterparty,null);assert.equal(v.acceptedCondition,'Owner condition');assert.equal(f.state.loans[0].borrowerId,null);
  assert.equal([...f.state.receipts.values()].some(r=>r.actorId==='borrower'),false);
  await f.write('owner','confirm_return',{}, {loanId:id,expectedRevision:5});assert.equal(f.store.getItem(item)?.state,'paused');
});
test('deleted owner permits explicit unresolved-view removal without any returned claim',async()=>{
  const f=fixture();const {id}=await borrowed(f);f.store.eraseAccount('owner');f.change({authIds:['borrower','other']});f.actor('borrower');
  assert.equal(f.store.getLoan(id)?.state,'out');assert.equal(f.store.getLoan(id)?.acceptedCondition,'');
  await f.write('borrower','remove_my_history',{}, {loanId:id,expectedRevision:5});assert.equal(f.state.loans.length,0);assert.equal(f.state.items.length,0);
});
test('bounded keyset lists reject obsolete cursors and never expose another participant’s record',async()=>{
  const f=fixture();for(let n=0;n<3;n++)await f.write('owner','create_item',{...input,title:`Item ${n}`});f.actor('borrower');
  const page=f.store.listItems({scope:'available',limit:2});assert.equal(page.items.length,2);assert.ok(page.nextCursor);
  const more=f.store.listItems({scope:'available',limit:2,cursor:page.nextCursor});assert.equal(more.items.length,1);assert.equal(more.items.some(i=>page.items.some(p=>p.id===i.id)),false);
  assert.throws(()=>f.store.listItems({scope:'available',cursor:'invalid'}));
});

test('a guessed loan and revision never disclose a private record to a third party',async()=>{
  const f=fixture();const {id}=await borrowed(f);
  await assert.rejects(()=>f.write('other','confirm_return',{}, {loanId:id,expectedRevision:999}),/unavailable/);
});

test('a create command cannot attach an unrelated private loan to its result or receipt',async()=>{
  const f=fixture();const {id}=await borrowed(f);const beforeItems=f.state.items.length,beforeReceipts=f.state.receipts.size;
  await assert.rejects(()=>f.write('other','create_item',input,{loanId:id}));
  assert.equal(f.state.items.length,beforeItems);assert.equal(f.state.receipts.size,beforeReceipts);
});
