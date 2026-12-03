import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import ts from 'typescript';
import {sheetRows} from '../domain/rideDaySheet.testkit';import {rideDaySheetText} from '../domain/rideDaySheet';import {createRideDaySheetDemoSource} from './rideDaySheetDemoSource';import type {ClubData,Member} from '../domain/types';
const now='2026-12-03T00:00:00Z';
function liveHarness(){
 const rows=sheetRows();const tables:Record<string,any[]>={members:[{id:'a',approval:'approved',status:'full'}],rides:[rows.ride],ride_briefings:[rows.briefing],ride_routes:[rows.link],routes:[rows.route],ride_plans:[rows.plan],ride_calls:[rows.call]};
 const requests:any[]=[];let openedToken='',sessionId='a',queryError:string|null=null,guarded=0;
 const db={from:(table:string)=>{const spec:any={table,equals:{}};requests.push(spec);return{select:(columns:string,options:any)=>{
  spec.columns=columns;spec.options=options;const query:any={eq:(key:string,value:string)=>{spec.equals[key]=value;return query;},range:(from:number,to:number)=>{spec.range=[from,to];return query;},setHeader:(name:string,value:string)=>{spec.header=[name,value];return query;},then:(resolve:any)=>resolve({data:tables[table],count:tables[table].length,error:queryError?{message:queryError}:null})};return query;
 }}}};
 const real=createRequire(new URL('./rideDaySheetLiveSource.ts',import.meta.url));const exports:any={};
 const require=(name:string)=>name==='./config'?{SUPABASE_URL:'https://synthetic.invalid',SUPABASE_PUBLISHABLE_KEY:'synthetic'}:name==='./supabase'?{supabase:()=>({auth:{getSession:async()=>({data:{session:{user:{id:sessionId},access_token:`token-${sessionId}`}},error:null})}})}:name==='./social/informalPlansLive'?{planTransport:(_url:string,_key:string,token:string,guard:()=>boolean)=>{openedToken=token;assert.ok(guard());guarded++;return db;}}:real(name);
 const code=ts.transpileModule(readFileSync(new URL('./rideDaySheetLiveSource.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','exports',code)(require,exports);
 return {source:exports.createRideDaySheetLiveSource('a'),requests,token:()=>openedToken,guarded:()=>guarded,session:(id:string)=>{sessionId=id;},fail:()=>{queryError='read failed';}};
}
test('actual live adapter pins the checked JWT, exact singleton range and query projection for every request',async()=>{
 const h=liveHarness();const report=await h.source.read('ride-a',now,()=>{});assert.match(rideDaySheetText(report),/Hill loop/);assert.equal(h.token(),'token-a');assert.equal(h.guarded(),1);
 assert.equal(h.requests.length,14);for(const query of h.requests){assert.deepEqual(query.header,['Authorization','Bearer token-a']);assert.deepEqual(query.range,[0,1]);assert.deepEqual(query.options,{count:'exact'});assert.notEqual(query.columns,'*');}
});
test('actual live adapter denies foreign sessions before opening transport and propagates read failure',async()=>{
 const h=liveHarness();h.session('b');await assert.rejects(h.source.read('ride-a',now,()=>{}),/account/);assert.equal(h.requests.length,0);
 h.session('a');h.fail();await assert.rejects(h.source.read('ride-a',now,()=>{}),/could not be loaded/);
});
function demoHarness(){
 const raw=sheetRows();let ready=true;let me={id:'a',approval:'approved',status:'full'} as Member;
 const data={rides:[{id:'ride-a',title:raw.ride.title,startsAt:raw.ride.starts_at,endsAt:null,allDay:false,location:raw.ride.location,cancelledAt:null}],briefings:[{rideId:'ride-a',hazards:raw.briefing.hazards,changes:raw.briefing.changes,notes:raw.briefing.notes,updatedAt:raw.briefing.updated_at}],rideRoutes:[{rideId:'ride-a',routeId:'route-a'}],routes:[{id:'route-a',name:raw.route.name,notes:raw.route.notes,distanceM:raw.route.distance_m,stops:raw.route.stops,archivedAt:null,updatedAt:raw.route.updated_at}],ridePlans:[{rideId:'ride-a',stops:raw.plan.stops,updatedAt:raw.plan.updated_at}],rideCalls:[{rideId:'ride-a',state:raw.call.state,reason:raw.call.reason,newDay:raw.call.new_day,calledAt:raw.call.called_at}],privates:[{phone:'PRIVATE'}]} as unknown as ClubData;
 return {data,source:createRideDaySheetDemoSource('a',()=>({me,data,ready})),loading:()=>{ready=false;},owner:(id:string,status='full')=>{me={...me,id,status} as Member;}};
}
test('demo projects the same instructions and labels unavailable source edit timestamps honestly',async()=>{
 const h=demoHarness();const report=await h.source.read('ride-a',now,()=>{});const text=rideDaySheetText(report);for(const word of ['Gravel','Hill loop','Lunch','Postponed'])assert.ok(text.includes(word));assert.match(text,/Ride updated: timestamp unavailable/);assert.doesNotMatch(text,/PRIVATE/);
 h.data.briefings![0].notes='Changed now';const fresh=await h.source.read('ride-a',now,()=>{});assert.match(rideDaySheetText(fresh),/Changed now/);
});
test('demo rejects loading, owner changes, Family, duplicates, dangling routes and a stale guard',async()=>{
 for(const change of [(h:ReturnType<typeof demoHarness>)=>h.loading(),(h:ReturnType<typeof demoHarness>)=>h.owner('b'),(h:ReturnType<typeof demoHarness>)=>h.owner('a','family'),(h:ReturnType<typeof demoHarness>)=>h.data.rides.push(h.data.rides[0]),(h:ReturnType<typeof demoHarness>)=>{h.data.routes=[];}]){const h=demoHarness();change(h);await assert.rejects(h.source.read('ride-a',now,()=>{}));}
 const h=demoHarness();await assert.rejects(h.source.read('ride-a',now,()=>{throw Error('stale');}),/stale/);
});
