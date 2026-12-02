import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLendingLifecycle } from '../data/lending/lendingLifecycle';
import type { LendingLoanView } from '../domain/lending';
import { loanWords, lendingActionLabel, finishLendingAction } from './lendingUi';
const loan=(patch:Partial<LendingLoanView>)=>({state:'reserved',role:'borrower',actions:['acknowledge','cancel'],acknowledgedAt:null,timing:'current',...patch}) as LendingLoanView;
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
