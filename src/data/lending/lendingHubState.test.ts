import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLendingHubState } from './lendingHubState';
test('actual account erasure releases the retained private draft; ordinary role loss has no such cleanup',async()=>{
  const hub=createLendingHubState({now:()=> '2026-12-03T00:00:00Z',newId:()=> 'x',sha256:async()=> 'hash'});
  const session=hub.sessions.get('owner','demo');await session.submit({operation:'create_item',input:{description:'Private pending description'}},()=> 'receipt',()=>{},async()=>{throw new Error('uncertain');});
  assert.equal(hub.sessions.get('owner','demo'),session);assert.equal(session.snapshot().phase,'uncertain');
  hub.eraseAccount('owner');assert.notEqual(hub.sessions.get('owner','demo'),session);assert.equal(hub.sessions.get('owner','demo').snapshot().command,null);
  assert.equal(session.snapshot().command,null);assert.equal(session.snapshot().result,null);
  await assert.rejects(()=>session.submit(undefined,()=> 'new',()=>{},async()=>({itemId:'old'})),/erased/);
});
test('confirmed erasure scrubs retained references and subscribers, suppressing a late acknowledgement or failure',async()=>{
  for(const fails of [false,true]){
    const hub=createLendingHubState({now:()=> '2026-12-03T00:00:00Z',newId:()=> 'x',sha256:async()=> 'hash'});const session=hub.sessions.get('owner','demo');
    let settle!:(v:any)=>void;let reject!:(e:Error)=>void;const write=new Promise<any>((resolve,fail)=>{settle=resolve;reject=fail;});
    const pending=session.submit({operation:'accept',loanId:'loan',expectedRevision:1,input:{conditionNote:'Private note'}},()=> 'receipt',()=>{},()=>write);
    let observed:any;session.subscribe(()=>{observed=session.snapshot();});hub.eraseAccount('owner');assert.equal(observed.command,null);assert.equal(observed.result,null);
    if(fails)reject(new Error('old error'));else settle({loanId:'loan',itemId:'item',state:'reserved',revision:2});await pending;
    assert.equal(session.snapshot().phase,'idle');assert.equal(session.snapshot().command,null);assert.equal(session.snapshot().result,null);assert.equal(session.snapshot().error,null);
  }
});
