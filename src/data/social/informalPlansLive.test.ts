import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { planningClub } from '../../domain/planning.testkit';
import { createPlanSubmissions } from './informalPlansApi';
import { createPlanAuthority, planRpc, planFetch, planTransport, reportPlanContent, type PlanClient } from './informalPlansLive';

const session=(id:string)=>({data:{session:{user:{id},access_token:`token-${id}`}},error:null});
const input={title:'Coffee',details:'',place:'Cafe',startsAt:'2026-12-04T01:00:00Z',endsAt:'2026-12-04T03:00:00Z',audienceChapterId:null};
function deferred<T>() { let resolve!: (value:T)=>void; const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve}; }
function client(read:()=>Promise<ReturnType<typeof session>>, replies:unknown[]=[]) {
  const calls:{name:string;args:Record<string,unknown>;header:string|null}[]=[];
  const db:PlanClient={auth:{getSession:read},transport:()=>({rpc(name,args){const call={name,args,header:null as string|null};return {setHeader(_name,value){call.header=value;return this;},then(resolve,reject){calls.push(call);return Promise.resolve({data:replies.shift()??null,error:null}).then(resolve,reject);}};}})};
  return {db,calls};
}
test('session mismatch and deferred A→B→A preflight cannot dispatch any Catch-ups operation',async()=>{
  for(const operation of ['informal_plan','informal_plans_page','create_informal_plan','edit_informal_plan','answer_informal_plan','cancel_informal_plan','report_content']) {
    const authority=createPlanAuthority('a');const pending=deferred<ReturnType<typeof session>>();const {db,calls}=client(()=>pending.promise);
    const result=planRpc(db,'a',authority.capture(()=>true),operation,{});
    authority.session('b');authority.session('a');pending.resolve(session('a'));
    await assert.rejects(result,/account changed/);assert.equal(calls.length,0,operation);
    const mismatch=client(async()=>session('b'));
    await assert.rejects(planRpc(mismatch.db,'a',authority.capture(()=>true),operation,{}),/account changed/);assert.equal(mismatch.calls.length,0);
  }
});
test('installed SDK cannot dispatch during internal token wait after A→B→A; uncertain receipt remains',async()=>{
  const authority=createPlanAuthority('a');const token=deferred<string>();const entered=deferred<void>();const headers:string[]=[];
  const current=authority.capture(()=>true);
  const sdk=createClient('https://synthetic.invalid','synthetic-key',{accessToken:()=>{entered.resolve();return token.promise;},global:{fetch:planFetch(current,async(_url,init)=>{headers.push(new Headers(init?.headers).get('Authorization')??'');return new Response(JSON.stringify('plan-id'),{headers:{'Content-Type':'application/json'}});})}});
  const db:PlanClient={auth:{getSession:async()=>session('a')},transport:()=>sdk};
  const submissions=createPlanSubmissions();
  const result=submissions.submit('a',input,()=> 'receipt-a',current,async()=>{const response=await planRpc(db,'a',current,'create_informal_plan',{});return response.data as string;});
  await entered.promise;authority.session('b');authority.session('a');token.resolve('token-a');
  await assert.rejects(result,/account changed/);assert.deepEqual(headers,[]);assert.equal(submissions.pending('a')?.requestId,'receipt-a');
});
test('production transport checks after the real SDK token await and keeps same-account requests working',async()=>{
  const authority=createPlanAuthority('a');const headers:string[]=[];
  const fetcher:typeof fetch=async(_url,init)=>{headers.push(new Headers(init?.headers).get('Authorization')??'');return new Response('"plan-id"',{headers:{'Content-Type':'application/json'}});};
  const db:PlanClient={auth:{getSession:async()=>session('a')},transport:(token,current)=>planTransport('https://synthetic.invalid','synthetic-key',token,current,fetcher)};
  assert.equal((await planRpc(db,'a',authority.capture(()=>true),'create_informal_plan',{})).data,'plan-id');assert.deepEqual(headers,['Bearer token-a']);
  const stale=planTransport('https://synthetic.invalid','synthetic-key','token-a',authority.capture(()=>true),fetcher);
  const pending=stale.rpc('answer_informal_plan',{}).then(result=>result);
  queueMicrotask(()=>{authority.session('b');authority.session('a');});
  assert.notEqual((await pending).error,null);assert.deepEqual(headers,['Bearer token-a']);
});
test('same account succeeds; permission loss/restore invalidates captured actions',async()=>{
  const authority=createPlanAuthority('a');const {db,calls}=client(async()=>session('a'),['id']);
  const current=authority.capture(()=>true);assert.equal((await planRpc(db,'a',current,'create_informal_plan',{})).data,'id');assert.equal(calls[0].header,'Bearer token-a');
  authority.invalidate();await assert.rejects(planRpc(db,'a',current,'answer_informal_plan',{}),/account changed/);assert.equal(calls.length,1);
});
test('live report reads current catch-up and dispatches report; unavailable sources never report',async()=>{
  const me=planningClub().members.find(m=>m.id==='rider')!;
  const row={id:'p',owner_id:'other',title:'Coffee',details:'',place:'Cafe',starts_at:input.startsAt,ends_at:input.endsAt,audience_chapter_id:null,revision:1,schedule_locked:false,cancelled_at:null,taken_down_at:null,created_at:input.startsAt,updated_at:input.startsAt,my_answer:null,counts:{in:0,maybe:0,out:0},respondents:[]};
  const {db,calls}=client(async()=>session(me.id),[row,'report-id']);
  await reportPlanContent(db,me,()=>true,'p','Wrong place');
  assert.deepEqual(calls.map(c=>c.name),['informal_plan','report_content']);assert.equal(calls[1].args.p_kind,'informal_plan');
  const absent=client(async()=>session(me.id));await assert.rejects(reportPlanContent(absent.db,me,()=>true,'missing',''),/unavailable/);assert.equal(absent.calls.length,1);
});
test('switch during live report lookup suppresses report dispatch',async()=>{
  const me=planningClub().members.find(m=>m.id==='rider')!;const authority=createPlanAuthority(me.id);
  const {db,calls}=client(async()=>session(me.id));const original=db.transport;
  db.transport=(token,current)=>({rpc:(name,args)=>{const query=original(token,current).rpc(name,args);const then=query.then.bind(query);query.then=(ok,bad)=>then(value=>{authority.session('b');return ok?.(value) as never;},bad);return query;}});
  await assert.rejects(reportPlanContent(db,me,authority.capture(()=>true),'p',''),/account changed/);assert.equal(calls.length,1);
});
