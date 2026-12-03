import assert from 'node:assert/strict';import test from 'node:test';
import { createMyRideJobsAuthority,myRideJobsRpc,myRideJobsTransport } from './myRideJobsLive';
const session=(id:string)=>({data:{session:{user:{id},access_token:`token-${id}`}},error:null});
test('preflight session await rejects account A-B-A and access loss before dispatch',async()=>{
 const authority=createMyRideJobsAuthority();authority.update('a','approved','live');let finish!:(v:ReturnType<typeof session>)=>void;let calls=0;
 const task=myRideJobsRpc({auth:{getSession:()=>new Promise(r=>{finish=r;})},transport:()=>{calls++;throw new Error('unexpected');}},'a',authority.capture(),'my_ride_jobs_page',{});
 authority.session('b');authority.session('a');finish(session('a'));await assert.rejects(task,/account changed/);assert.equal(calls,0);
 const old=authority.capture();authority.update('a','suspended','live');assert.equal(old(),false);
});
test('installed SDK pins owner token and checks actual fetch and late response',async()=>{
 const authority=createMyRideJobsAuthority();authority.update('a','approved','live');const headers:string[]=[];
 const fetcher:typeof fetch=async(_url,init)=>{headers.push(new Headers(init?.headers).get('Authorization')??'');return new Response('{}',{headers:{'Content-Type':'application/json'}});};
 const db={auth:{getSession:async()=>session('a')},transport:(token:string,current:()=>boolean)=>myRideJobsTransport('https://synthetic.invalid','synthetic-key',token,current,fetcher)};
 await myRideJobsRpc(db,'a',authority.capture(),'my_ride_jobs_page',{});assert.deepEqual(headers,['Bearer token-a']);
 const stale=myRideJobsTransport('https://synthetic.invalid','synthetic-key','token-a',authority.capture(),fetcher);
 const pending=stale.rpc('my_ride_jobs_page',{}).then(r=>r);queueMicrotask(()=>authority.invalidate());assert.ok((await pending).error);assert.equal(headers.length,1);
 const delayed={...db,transport:(token:string,current:()=>boolean)=>myRideJobsTransport('https://synthetic.invalid','synthetic-key',token,current,async()=>{authority.invalidate();return new Response('{}',{headers:{'Content-Type':'application/json'}});})};
 await assert.rejects(myRideJobsRpc(delayed,'a',authority.capture(),'my_ride_jobs_page',{}),/account changed/);
});
