import assert from 'node:assert/strict';
import test from 'node:test';
import { createMaintenanceAuthority, maintenanceRpc, maintenanceTransport } from './bikeMaintenanceLive';
const session=(id:string)=>({data:{session:{user:{id},access_token:`token-${id}`}},error:null});
test('authority survives same-owner profile refresh but not access loss or A→B→A',()=>{
 const a=createMaintenanceAuthority();a.update('a',true,'live');const old=a.capture();a.update('a',true,'live');assert.equal(old(),true);
 a.session('b');a.session('a');assert.equal(old(),false);assert.equal(a.capture()(),true);
 const before=a.capture();a.update('a',false,'live');assert.equal(before(),false);a.update('a',true,'live');assert.equal(before(),false);a.invalidate();
});
test('preflight await cannot dispatch after a different auth session',async()=>{
 const a=createMaintenanceAuthority();a.update('a',true,'live');let finish!:(v:ReturnType<typeof session>)=>void;const pending=new Promise<ReturnType<typeof session>>(r=>{finish=r;});let calls=0;
 const task=maintenanceRpc({auth:{getSession:()=>pending},transport:()=>{calls++;throw new Error('unexpected');}},'a',a.capture(),'record_bike_maintenance',{});
 a.session('b');a.session('a');finish(session('a'));await assert.rejects(task,/account changed/);assert.equal(calls,0);
});
test('real installed SDK final fetch suppresses A→B→A during its internal token await',async()=>{
 const a=createMaintenanceAuthority();a.update('a',true,'live');const headers:string[]=[];
 const fetcher:typeof fetch=async(_url,init)=>{headers.push(new Headers(init?.headers).get('Authorization')??'');return new Response('[]',{headers:{'Content-Type':'application/json'}});};
 const db={auth:{getSession:async()=>session('a')},transport:(token:string,current:()=>boolean)=>maintenanceTransport('https://synthetic.invalid','synthetic-key',token,current,fetcher)};
 await maintenanceRpc(db,'a',a.capture(),'bike_maintenance_books',{});assert.deepEqual(headers,['Bearer token-a']);
 const stale=maintenanceTransport('https://synthetic.invalid','synthetic-key','token-a',a.capture(),fetcher);
 const result=stale.rpc('record_bike_maintenance',{}).then((r:{error:unknown})=>r);queueMicrotask(()=>{a.session('b');a.session('a');});assert.notEqual((await result).error,null);assert.equal(headers.length,1);
});
