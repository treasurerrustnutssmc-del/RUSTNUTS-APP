import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLendingLifecycle } from '../data/lending/lendingLifecycle';
import type { LendingLoanView } from '../domain/lending';
import { eraseLendingAccount, loanView, newLoan } from '../domain/lending';
import { buildDemoData } from '../data/demoData';
import { lendingDemoSeed } from '../data/lending/lendingSeeds';
import { loanWords, lendingActionLabel, finishLendingAction, loanReturnReminder } from './lendingUi';
const loan=(patch:Partial<LendingLoanView>)=>({state:'reserved',role:'borrower',actions:['acknowledge','cancel'],acknowledgedAt:null,timing:'current',...patch}) as LendingLoanView;

test('physical loans show role-specific due today and tomorrow reminders',()=>{
  const out=loan({state:'out',dueOn:'2026-12-03',actions:['claim_return']});
  assert.deepEqual(loanReturnReminder(out,'2026-12-03'),{text:'Return due today',tone:'warn'});
  assert.deepEqual(loanReturnReminder({...out,role:'owner'},'2026-12-03'),{text:'Due back today',tone:'warn'});
  assert.deepEqual(loanReturnReminder({...out,dueOn:'2026-12-04'},'2026-12-03'),{text:'Return due tomorrow',tone:'warn'});
  assert.deepEqual(loanReturnReminder({...out,role:'owner',dueOn:'2026-12-04'},'2026-12-03'),{text:'Due back tomorrow',tone:'warn'});
});

test('overdue and future day counts are whole calendar days, including leap and daylight-saving boundaries',()=>{
  const out=loan({state:'out',dueOn:'2026-12-02'});
  assert.deepEqual(loanReturnReminder(out,'2026-12-03'),{text:'Return overdue by 1 day',tone:'danger'});
  assert.deepEqual(loanReturnReminder({...out,role:'owner',dueOn:'2026-12-01'},'2026-12-03'),{text:'Return overdue by 2 days',tone:'danger'});
  assert.deepEqual(loanReturnReminder({...out,dueOn:'2026-10-05'},'2026-10-03'),{text:'Return due in 2 days',tone:'normal'});
  assert.deepEqual(loanReturnReminder({...out,role:'owner',dueOn:'2028-03-01'},'2028-02-28'),{text:'Due back in 2 days',tone:'normal'});
});

test('requests, reservations and finished history are not physical-return reminders',()=>{
  for(const state of ['requested','reserved','returned','cancelled','declined','withdrawn'] as const)
    assert.equal(loanReturnReminder(loan({state,dueOn:'2026-01-01'}),'2026-12-03'),null);
});

test('a claimed return asks an authorised owner to check receipt without nagging the borrower again',()=>{
  const claimed=loan({state:'return_claimed',dueOn:'2026-01-01',actions:['withdraw_return_claim']});
  assert.deepEqual(loanReturnReminder(claimed,'2026-12-03'),{text:'Return claimed — waiting for receipt',tone:'normal'});
  assert.deepEqual(loanReturnReminder({...claimed,role:'owner',actions:['confirm_return']},'2026-12-03'),{text:'Return claimed — confirm only when received',tone:'warn'});
});

test('restricted claims do not promise an unavailable confirmation or expose private notes',()=>{
  const restricted=loan({state:'return_claimed',visibility:'settlement',dueOn:'2026-01-01',counterparty:null,actions:['remove_my_history'],acceptedCondition:'private',returnCondition:'private'});
  for(const role of ['owner','borrower'] as const) assert.deepEqual(loanReturnReminder({...restricted,role},'2026-12-03'),{text:'Return claim recorded — open the loan for options',tone:'normal'});
});

test('an erased owner cannot confirm receipt even when the borrower can withdraw the claim',()=>{
  const now='2026-12-03T01:00:00Z';const members=buildDemoData(new Date(now)).members.map(m=>({...m,postingRulesAcceptedOn:'2026-12-03'}));
  const context={me:members.find(m=>m.id==='m-spanner')!,members,authIds:members.map(m=>m.id),blocks:[],reports:[],today:'2026-12-03'};
  const item=lendingDemoSeed(now).items.find(i=>i.id==='lending-demo-camping')!;
  const original={...newLoan(context,item,{dueOn:'2026-12-04',expectedItemRevision:1},'claim',now),state:'return_claimed' as const,returnClaimedAt:now};
  const erased=eraseLendingAccount(item.ownerId!,[item],[original],now);
  const view=loanView(context,erased.items[0],erased.loans[0])!;
  assert.equal(view.visibility,'settlement');assert.equal(view.counterparty,null);
  assert.deepEqual(view.actions,['withdraw_return_claim','remove_my_history']);
  assert.deepEqual(loanReturnReminder(view,'2026-12-03'),{text:'Return claim recorded — open the loan for options',tone:'normal'});
});

test('unusable calendar dates do not manufacture return urgency',()=>{
  const out=loan({state:'out',dueOn:'2026-12-03'});
  assert.equal(loanReturnReminder(out,'2026-02-30'),null);
  assert.equal(loanReturnReminder({...out,dueOn:'bad'},'2026-12-03'),null);
});
test('acceptance, borrower agreement and physical handover have distinct responsible next steps',()=>{
  assert.match(loanWords(loan({})).next,/Agree to collect/);
  assert.match(loanWords(loan({role:'owner',actions:['cancel']})).next,/borrower/);
  assert.match(loanWords(loan({role:'owner',acknowledgedAt:'2026-12-03',actions:['handover','cancel']})).next,/physically/);
  assert.equal(loanWords(loan({acknowledgedAt:'2026-12-03',actions:['cancel']})).status,'Agreed to collect');
});
test('return claim and overdue never imply returned or available; erased-owner removal is explicit',()=>{
  assert.match(loanWords(loan({state:'return_claimed'})).next,/owner.*confirm/i);
  assert.equal(loanWords(loan({state:'out',timing:'overdue'})).status,'On loan · overdue');
  assert.equal(lendingActionLabel('remove_my_history',loan({state:'out'})),'Remove my unresolved record');
  assert.equal(lendingActionLabel('remove_my_history',loan({state:'returned'})),'Remove from my history');
});
test('restricted collection does not instruct a participant to agree or hand over',()=>{
  assert.match(loanWords(loan({visibility:'settlement'})).next,/cannot proceed/);
  assert.doesNotMatch(loanWords(loan({visibility:'settlement'})).next,/choose Agree/);
});
test('every active past-due state and restricted expired request retains its timing label',()=>{
  for(const state of ['reserved','out','return_claimed'] as const)for(const visibility of ['participant','settlement'] as const)
    assert.match(loanWords(loan({state,visibility,timing:'overdue'})).status,/overdue/);
  assert.match(loanWords(loan({state:'requested',visibility:'settlement',timing:'expired'})).status,/expired/);
});
test('receipt words preserve archive and takedown rather than promising relisting',()=>{
  const words=loanWords(loan({state:'returned'}));assert.match(words.next,/archived|taken.down/i);assert.doesNotMatch(words.next,/stays paused until/);
});
test('the final screen continuation rejects loss/restoration between saved receipt and navigation',async()=>{
  const life=createLendingLifecycle();const access={actor:'a',allowed:true,mode:'demo',source:'x'};life.update(access);let open=0;
  let resolve!:(v:string)=>void;const pending=new Promise<string>(r=>{resolve=r;});
  const task=finishLendingAction(life.capture(),async()=>{const result=await pending;return result;},()=>true,()=>{open++;});
  resolve('saved');queueMicrotask(()=>{life.update({...access,allowed:false});life.update(access);});
  // Add an adapter await boundary like the provider's session.submit completion.
  await assert.rejects(task,/changed/);assert.equal(open,0);
  const next=finishLendingAction(life.capture(),async()=>{queueMicrotask(()=>life.update({...access,actor:'b'}));return 'saved';},()=>true,()=>{open++;});
  await assert.rejects(next,/changed/);assert.equal(open,0);
});
test('navigation away keeps receipt processing but cannot open a result on the old screen',async()=>{
  let present=true;let open=0;let resolve!:(v:string)=>void;const pending=new Promise<string>(r=>{resolve=r;});
  const task=finishLendingAction(()=>{},()=>pending,()=>present,()=>{open++;});present=false;resolve('confirmed');await task;assert.equal(open,0);
});
