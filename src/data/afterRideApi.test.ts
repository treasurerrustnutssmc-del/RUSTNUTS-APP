import assert from 'node:assert/strict';
import test from 'node:test';
import { planningClub, who } from '../domain/planning.testkit';
import { readAfterRideContext } from './afterRideApi';
import { createMyRideJobsAuthority, myRideJobsTransport } from './myRideJobsLive';

const data=planningClub();const me=who(data,'rider');const ride=data.rides[0];
const row={id:ride.id,title:ride.title,starts_at:ride.startsAt,ends_at:ride.endsAt,all_day:ride.allDay,location:null,notes:null,category:ride.category,cancelled_at:null,source:'feed',website:true};
const ctx={me,data:{...data,rides:[]}};
function fixture(response?:(path:string)=>unknown){
 const authority=createMyRideJobsAuthority();authority.update(me.id,'approved','live');
 const calls:URL[]=[];
 const db={auth:{getSession:async()=>({data:{session:{user:{id:me.id},access_token:'synthetic-owner-token'}},error:null})},transport:(token:string,current:()=>boolean)=>myRideJobsTransport('https://synthetic.invalid','synthetic-key',token,current,async(input,init)=>{
  assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer synthetic-owner-token');
  const url=new URL(String(input));calls.push(url);const path=url.pathname;
  const value=response?response(path):path.endsWith('/rides')?row:path.endsWith('/ride_routes')?{ride_id:ride.id,route_id:'route-1'}:null;
  return new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
 })};return{db,authority,calls};
}
test('historical hub reads exact ride, route and call under owner RLS without inserting calendar history',async()=>{
 const {db,authority,calls}=fixture();
 const selected=await readAfterRideContext(db,me.id,ride.id,ctx,authority.capture());
 assert.equal(selected.data.rides[0].id,ride.id);assert.equal(selected.data.rideRoutes?.[0].routeId,'route-1');assert.deepEqual(ctx.data.rides,[]);
 assert.deepEqual(calls.map(c=>c.pathname).sort(),['/rest/v1/ride_calls','/rest/v1/ride_routes','/rest/v1/rides']);
 for(const call of calls){assert.equal(call.searchParams.get(call.pathname.endsWith('/rides')?'id':'ride_id'),`eq.${ride.id}`);assert.equal(call.searchParams.get('limit'),'1');}
});
test('missing ride and malformed or failed references do not turn into route-less success',async()=>{
 for(const response of [()=>null,(path:string)=>path.endsWith('/rides')?row:{ride_id:'wrong',route_id:'secret'},(path:string)=>path.endsWith('/rides')?row:path.endsWith('/ride_calls')?{ride_id:ride.id,state:'unknown'}:null]){
  const {db,authority}=fixture(response);await assert.rejects(readAfterRideContext(db,me.id,ride.id,ctx,authority.capture()));
 }
 const {db,authority}=fixture();const failed={...db,transport:(token:string,current:()=>boolean)=>myRideJobsTransport('https://synthetic.invalid','synthetic-key',token,current,async()=>new Response('private error',{status:500}))};
 await assert.rejects(readAfterRideContext(failed,me.id,ride.id,ctx,authority.capture()),/couldn’t be refreshed/);
});
test('owner changes before dispatch or during references prevent publication; raw diagnostics stay hidden',async()=>{
 const {db,authority,calls}=fixture();const current=authority.capture();authority.invalidate();
 await assert.rejects(readAfterRideContext(db,me.id,ride.id,ctx,current));assert.equal(calls.length,0);
 const fresh=fixture(path=>{if(path.endsWith('/ride_calls'))fresh.authority.invalidate();return path.endsWith('/rides')?row:null;});
 await assert.rejects(readAfterRideContext(fresh.db,me.id,ride.id,ctx,fresh.authority.capture()));
 await assert.rejects(readAfterRideContext({...db,auth:{getSession:async()=>{throw new Error('private diagnostic');}}},me.id,ride.id,ctx,authority.capture()),{message:'After-ride details couldn’t be refreshed. Connect and try again.'});
});
