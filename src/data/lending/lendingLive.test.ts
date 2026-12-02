import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLendingAuthority, LendingRefused } from './lendingSession';
import { lendingTransport, lendingRpc, createLendingLive, type LendingClient } from './lendingLive';
const session=(id:string)=>({data:{session:{user:{id},access_token:`token-${id}`}},error:null});
const deferred=<T,>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};};
function authority(){const a=createLendingAuthority();a.update('owner',true,'live');return a;}

test('actual SDK transport pins initiating auth and refuses dispatch after its internal token await',async()=>{
  const auth=authority();const headers:string[]=[];const fetcher:typeof fetch=async(_url,init)=>{headers.push(new Headers(init?.headers).get('Authorization')!);return new Response('null',{headers:{'content-type':'application/json'}});};
  const client=lendingTransport('https://synthetic.invalid','sb_publishable_synthetic','token-owner',auth.capture('owner','live'),fetcher);
  assert.equal((await client.rpc('lending_item',{p_item:'item'})).error,null);assert.deepEqual(headers,['Bearer token-owner']);
  const stale=lendingTransport('https://synthetic.invalid','sb_publishable_synthetic','token-owner',auth.capture('owner','live'),fetcher);
  const pending=stale.rpc('act_on_lending_loan',{}).then(value=>value);
  queueMicrotask(()=>{auth.update('owner',false,'live');auth.update('owner',true,'live');});
  assert.ok((await pending).error);assert.equal(headers.length,1);
});
test('every read and write checks the captured generation after session preflight',async()=>{
  for(const name of ['lending_item','lending_items_page','lending_loan','my_loans_page','create_lending_item','update_lending_item','set_lending_item_state','request_lending_loan','act_on_lending_loan']){
    const auth=authority();const pending=deferred<ReturnType<typeof session>>();let calls=0;
    const db:LendingClient={auth:{getSession:()=>pending.promise},transport:()=>({rpc:()=>{calls++;throw new Error('Unexpected dispatch');}})};
    const request=lendingRpc(db,'owner',auth.capture('owner','live'),name,{});
    auth.update(null,false,'live');auth.update('owner',true,'live');pending.resolve(session('owner'));
    await assert.rejects(request,/account or access changed/);assert.equal(calls,0,name);
  }
});
test('a late read response after role loss is suppressed at the consumer boundary',async()=>{
  const auth=authority();const response=deferred<Response>();const entered=deferred<void>();
  const db:LendingClient={auth:{getSession:async()=>session('owner')},transport:(token,guard)=>lendingTransport('https://synthetic.invalid','sb_publishable_synthetic',token,guard,async()=>{entered.resolve();return response.promise;})};
  const live=createLendingLive({db,begin:()=>({actor:'owner',guard:auth.capture('owner','live')})});
  const reading=live.getItem('item');await entered.promise;auth.update('owner',false,'live');auth.update('owner',true,'live');response.resolve(new Response('null',{headers:{'content-type':'application/json'}}));
  await assert.rejects(reading,/account or access changed/);
});
test('only explicit locked refusal results are classified as proven refusals',async()=>{
  const auth=authority();let reply:unknown={refused:'Stale revision'};
  const db:LendingClient={auth:{getSession:async()=>session('owner')},transport:(token,guard)=>lendingTransport('https://synthetic.invalid','sb_publishable_synthetic',token,guard,async()=>new Response(JSON.stringify(reply),{headers:{'content-type':'application/json'}}))};
  const live=createLendingLive({db,begin:()=>({actor:'owner',guard:auth.capture('owner','live')})});
  const command={requestId:'key',operation:'accept' as const,loanId:'loan',expectedRevision:1,input:{}};
  await assert.rejects(()=>live.execute(command,auth.capture('owner','live')),LendingRefused);
  reply={message:'Only approved members can do that.'};
  await assert.rejects(()=>live.execute(command,auth.capture('owner','live')),e=>e instanceof Error && !(e instanceof LendingRefused));
});
