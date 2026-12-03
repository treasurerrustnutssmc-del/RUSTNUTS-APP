import test from 'node:test';import assert from 'node:assert/strict';
import {createMaintenanceAuthority,maintenanceRpc,maintenanceTransport} from './bikeMaintenanceLive';import {createMaintenanceCostsApi} from './maintenanceCostsApi';
const owner='d2800000-0000-4000-8000-000000000001';const session={data:{session:{user:{id:owner},access_token:'synthetic-owner-token'}},error:null};
const attempt={bookId:'d2800000-0000-4000-8000-000000000010',entryId:'d2800000-0000-4000-8000-000000000011',requestId:'d2800000-0000-4000-8000-000000000012',revision:1,amountCents:0};
test('cost write cannot dispatch after account A to B to A during session preflight',async()=>{
 const authority=createMaintenanceAuthority();authority.update(owner,true,'live');const current=authority.capture();let resolve!:(x:typeof session)=>void;const pending=new Promise<typeof session>(r=>{resolve=r;});let calls=0;
 const api=createMaintenanceCostsApi((name,args)=>maintenanceRpc({auth:{getSession:()=>pending},transport:()=>{calls++;throw new Error('must not dispatch');}},owner,current,name,args),owner);
 const task=api.set(attempt);authority.session('other');authority.session(owner);resolve(session);await assert.rejects(task,/account changed/);assert.equal(calls,0);
});
test('installed SDK uses pinned owner token and hides a response after account change',async()=>{
 const authority=createMaintenanceAuthority();authority.update(owner,true,'live');let token='';
 const fetcher:typeof fetch=async(_url,init)=>{token=new Headers(init?.headers).get('Authorization')??'';authority.session('other');return new Response(JSON.stringify({request_id:attempt.requestId,entry_id:attempt.entryId,revision:2,outcome:'saved'}),{headers:{'Content-Type':'application/json'}});};
 const current=authority.capture();const api=createMaintenanceCostsApi((name,args)=>maintenanceRpc({auth:{getSession:async()=>session},transport:(t,valid)=>maintenanceTransport('https://synthetic.invalid','synthetic-key',t,valid,fetcher)},owner,current,name,args),owner);
 await assert.rejects(api.set(attempt),/account changed/);assert.equal(token,'Bearer synthetic-owner-token');
});
