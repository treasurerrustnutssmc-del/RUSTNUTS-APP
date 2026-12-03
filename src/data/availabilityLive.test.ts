import assert from 'node:assert/strict';
import test from 'node:test';
import { createAvailabilityAuthority,availabilityRpc,availabilityTransport } from './availabilityLive';
const session=(id:string)=>({data:{session:{user:{id},access_token:`token-${id}`}},error:null});
test('authority invalidates old account, access and A-B-A requests',()=>{
 const a=createAvailabilityAuthority();a.update('a','key','live');const old=a.capture();a.update('a','key','live');assert.equal(old(),true);
 a.session('b');a.session('a');assert.equal(old(),false);const next=a.capture();a.update('a','blocked','live');assert.equal(next(),false);a.invalidate();
});
test('auth await and response reject changed accounts; mismatched session never dispatches',async()=>{
 const a=createAvailabilityAuthority();a.update('a','key','live');let finish!:(v:ReturnType<typeof session>)=>void;let calls=0;
 const task=availabilityRpc({auth:{getSession:()=>new Promise(r=>{finish=r;})},transport:()=>{calls++;throw new Error('unexpected');}},'a',a.capture(),'member_availability_end',{});
 a.session('b');a.session('a');finish(session('a'));await assert.rejects(task,/account changed/);assert.equal(calls,0);
 await assert.rejects(availabilityRpc({auth:{getSession:async()=>session('b')},transport:()=>{calls++;throw new Error('unexpected');}},'a',a.capture(),'member_availability_list',{}),/account changed/);assert.equal(calls,0);
});
test('installed Supabase transport pins token and suppresses account race at actual fetch and response',async()=>{
 const a=createAvailabilityAuthority();a.update('a','key','live');const headers:string[]=[];
 const fetcher:typeof fetch=async(_url,init)=>{headers.push(new Headers(init?.headers).get('Authorization')??'');return new Response('[]',{headers:{'Content-Type':'application/json'}});};
 const db={auth:{getSession:async()=>session('a')},transport:(token:string,current:()=>boolean)=>availabilityTransport('https://synthetic.invalid','synthetic-key',token,current,fetcher)};
 await availabilityRpc(db,'a',a.capture(),'member_availability_list',{});assert.deepEqual(headers,['Bearer token-a']);
 const stale=availabilityTransport('https://synthetic.invalid','synthetic-key','token-a',a.capture(),fetcher);
 const pending=stale.rpc('member_availability_end',{}).then((r:{error:unknown})=>r);queueMicrotask(()=>{a.session('b');a.session('a');});assert.notEqual((await pending).error,null);assert.equal(headers.length,1);
 const delayed={...db,transport:(token:string,current:()=>boolean)=>availabilityTransport('https://synthetic.invalid','synthetic-key',token,current,async()=>{a.invalidate();return new Response('[]',{headers:{'Content-Type':'application/json'}});})};
 await assert.rejects(availabilityRpc(delayed,'a',a.capture(),'member_availability_list',{}),/account changed/);
});
