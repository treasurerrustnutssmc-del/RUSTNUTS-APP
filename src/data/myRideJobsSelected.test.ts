import assert from 'node:assert/strict';
import test from 'node:test';
import { planningClub, who } from '../domain/planning.testkit';
import { myRideJobsPage } from '../domain/myRideJobs';
import { rideJobsScopeKey, RIDE_JOBS_DENIED } from '../domain/rideJobs';
import { createRideJobsDemo } from './rideJobsDemo';
import { createMyRideJobsSelectedRead, myRideJobsSelectedClient, myRideJobsSelectedContext, readMyRideJobsSelectedRide } from './myRideJobsSelected';
import { createMyRideJobsAuthority, myRideJobsTransport } from './myRideJobsLive';
import { completeRideJob, loadRideJobs } from './rideJobsApi';

const data=planningClub();
const historical={...data.rides[0],id:'r-west',startsAt:'2026-11-01T00:00:00.000Z',endsAt:'2026-11-01T03:00:00.000Z',cancelledAt:'2026-10-31T00:00:00.000Z'};
const full={...data,rides:[historical]};
const calendar={...data,rides:[]};
const owner={me:who(data,'rider'),data:calendar};
const row={id:historical.id,title:historical.title,starts_at:historical.startsAt,ends_at:historical.endsAt,all_day:historical.allDay,location:historical.location,notes:historical.notes,category:historical.category,cancelled_at:historical.cancelledAt,source:historical.source,website:historical.website};
test('past cancelled assignment opens the existing checklist and completes without mutating the calendar',()=>{
 const store=createRideJobsDemo();const id='77000000-0000-0000-0000-000000000055';
 store.save({me:who(data,'sec'),data:full},historical.id,id,0,{description:'Return cups',assigneeId:owner.me.id,dueOn:null,state:'open'});
 const feed=myRideJobsPage({...owner,data:full},store.assigned({...owner,data:full}),{});
 assert.equal(feed.items[0].rideId,historical.id);assert.ok(feed.items[0].rideCancelledAt);
 assert.equal(rideJobsScopeKey(owner,feed.items[0].rideId,false,'session'),null,'reproduces missing calendar scope');
 const selected=myRideJobsSelectedContext(owner,feed.items[0].rideId,historical);
 assert.ok(rideJobsScopeKey(selected,historical.id,false,'session'));assert.equal(selected.data.rides[0].cancelledAt,historical.cancelledAt);
 const job=store.list(selected,historical.id)[0];store.complete(selected,historical.id,job.id,job.version);
 assert.equal(store.list(selected,historical.id)[0].state,'done');assert.deepEqual(calendar.rides,[]);
 assert.throws(()=>myRideJobsSelectedContext(owner,'other',historical),{message:RIDE_JOBS_DENIED});
 assert.throws(()=>myRideJobsSelectedContext(owner,historical.id,null),{message:RIDE_JOBS_DENIED});
 for(const change of [{approval:'suspended' as const},{status:'family' as const}]){
  const lost={...owner,data:{...calendar,members:calendar.members.map(m=>m.id===owner.me.id?{...m,...change}:m)}};
  assert.throws(()=>myRideJobsSelectedContext(lost,historical.id,historical),{message:RIDE_JOBS_DENIED});
 }
});
test('selected context invalidation clears old facts and rejects a late background or account response',async()=>{
 const read=createMyRideJobsSelectedRead();const selected=myRideJobsSelectedContext(owner,historical.id,historical);
 await read.load(async()=>selected);assert.equal(read.snapshot().context?.data.rides[0].id,historical.id);
 let finish!:(value:typeof selected)=>void;const pending=read.load(()=>new Promise(resolve=>{finish=resolve;}));
 assert.equal(read.snapshot().context,null);read.invalidate();finish(selected);await pending;assert.equal(read.snapshot().context,null);
 await read.load(async()=>{throw new Error(RIDE_JOBS_DENIED);});assert.equal(read.snapshot().phase,'error');assert.equal(read.snapshot().context,null);
});
test('selected read pins the initiating owner, selects one RLS ride and discards identity changes after each await',async()=>{
 const authority=createMyRideJobsAuthority();authority.update('owner','approved','live');
 const session={data:{session:{user:{id:'owner'},access_token:'owner-token'}},error:null};
 const calls:{url:string;auth:string|null}[]=[];
 const fetcher:typeof fetch=async(input,init)=>{calls.push({url:String(input),auth:new Headers(init?.headers).get('Authorization')});return new Response(JSON.stringify(row),{headers:{'Content-Type':'application/json'}});};
 const db={auth:{getSession:async()=>session},transport:(token:string,current:()=>boolean)=>myRideJobsTransport('https://synthetic.invalid','synthetic-key',token,current,fetcher)};
 const ride=await readMyRideJobsSelectedRide(db,'owner',historical.id,authority.capture());assert.equal(ride?.cancelledAt,historical.cancelledAt);
 assert.equal(calls.length,1);assert.equal(calls[0].auth,'Bearer owner-token');
 const url=new URL(calls[0].url);assert.equal(url.pathname,'/rest/v1/rides');assert.equal(url.searchParams.get('id'),'eq.r-west');assert.equal(url.searchParams.get('limit'),'1');
 let resolveSession!:(value:typeof session)=>void;
 const pending=readMyRideJobsSelectedRide({...db,auth:{getSession:()=>new Promise(resolve=>{resolveSession=resolve;})}},'owner',historical.id,authority.capture());
 authority.session('other');authority.session('owner');resolveSession(session);await assert.rejects(pending,/account changed/);assert.equal(calls.length,1);
 const late={...db,transport:(token:string,current:()=>boolean)=>myRideJobsTransport('https://synthetic.invalid','synthetic-key',token,current,async()=>{authority.invalidate();return new Response(JSON.stringify(row),{headers:{'Content-Type':'application/json'}});})};
 await assert.rejects(readMyRideJobsSelectedRide(late,'owner',historical.id,authority.capture()),/account changed/);
 const denied={...db,transport:(token:string,current:()=>boolean)=>myRideJobsTransport('https://synthetic.invalid','synthetic-key',token,current,async()=>new Response('null',{headers:{'Content-Type':'application/json'}}))};
 assert.equal(await readMyRideJobsSelectedRide(denied,'owner',historical.id,authority.capture()),null);
 await assert.rejects(readMyRideJobsSelectedRide({...db,auth:{getSession:async()=>{throw new Error('internal session diagnostic');}}},'owner',historical.id,authority.capture()),{message:'Couldn’t load this ride. Connect and refresh.'});
 await assert.rejects(readMyRideJobsSelectedRide({...db,auth:{getSession:async()=>({...session,data:{session:{...session.data.session,user:{id:'another owner'}}}})}},'owner',historical.id,authority.capture()),/account changed/);
 assert.equal(calls.length,1,'neither failed session nor switched owner dispatches the selected read');
});
test('selected historical live context uses the existing list and completion RPCs with the same owner',async()=>{
 const authority=createMyRideJobsAuthority();authority.update('owner','approved','live');const paths:string[]=[];const bodies:unknown[]=[];
 const db={auth:{getSession:async()=>({data:{session:{user:{id:'owner'},access_token:'owner-token'}},error:null})},transport:(token:string,current:()=>boolean)=>myRideJobsTransport('https://synthetic.invalid','synthetic-key',token,current,async(input,init)=>{
  assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer owner-token');const path=new URL(String(input)).pathname;paths.push(path);if(init?.body)bodies.push(JSON.parse(String(init.body)));
  return new Response(JSON.stringify(path.endsWith('/rides')?row:path.endsWith('/list_ride_jobs')?[{id:'job',version:1} ]:'job'),{headers:{'Content-Type':'application/json'}});
 })};
 await readMyRideJobsSelectedRide(db,'owner',historical.id,authority.capture());
 const client=myRideJobsSelectedClient(db,'owner',authority.capture());
 const jobs=await loadRideJobs(client,historical.id);await completeRideJob(client,historical.id,jobs[0].id,jobs[0].version);
 assert.deepEqual(paths,['/rest/v1/rides','/rest/v1/rpc/list_ride_jobs','/rest/v1/rpc/complete_ride_job']);
 assert.deepEqual(bodies[1],{p_ride:historical.id,p_job:'job',p_expected_version:1});
});
