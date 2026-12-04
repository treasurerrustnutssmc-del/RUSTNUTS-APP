import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { planningClub } from '../../domain/planning.testkit';
import { createPlanSubmissions } from './informalPlansApi';
import { clubYearReportQueryReader } from '../clubYearReportQuery';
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
test('production transport checks queued authority changes at dispatch and keeps same-account requests working',async()=>{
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

test('plans HTTP transport refuses bearer substitution and keeps a lost POST receipt for an explicit retry',async()=>{
  const calls:{name:string;body:Record<string,unknown>}[]=[];
  let loseReply=true;
  const fetcher:typeof fetch=async(url,init)=>{
    const target=new URL(String(url)),headers=new Headers(init?.headers),body=JSON.parse(String(init?.body));
    assert.equal(target.origin,'https://fixture.invalid');assert.equal(init?.method,'POST');
    assert.equal(headers.get('content-profile'),'public');assert.equal(headers.get('apikey'),'plan-public');
    const name=target.pathname.split('/').at(-1)!;
    assert.equal(target.pathname,'/prefix/rest/v1/rpc/'+name);
    calls.push({name,body});assert.equal(headers.get('authorization'),'Bearer token-a');
    if(name==='create_informal_plan' && loseReply){loseReply=false;throw new Error('reply lost');}
    return Response.json(name==='create_informal_plan'?'plan-id':[]);
  };
  const authority=createPlanAuthority('a'),current=authority.capture(()=>true);
  const transport=(token:string,check:()=>boolean)=>planTransport('https://fixture.invalid/prefix/','plan-public',token,check,fetcher);
  const db={auth:{getSession:async()=>session('a')},transport};
  assert.deepEqual((await planRpc(db,'a',current,'informal_plans_page',{p_limit:10})).data,[]);
  const submissions=createPlanSubmissions();
  const submit=()=>submissions.submit('a',input,()=> 'original-receipt',current,async(request,saved)=>{
    const result=await planRpc(db,'a',current,'create_informal_plan',{p_request:request,p_input:saved});
    if(result.error)throw new Error(result.error.message);
    return String(result.data);
  });
  await assert.rejects(submit(),/reply lost/);assert.equal(calls.length,2);
  assert.equal(submissions.pending('a')?.requestId,'original-receipt');
  assert.equal(await submit(),'plan-id');assert.equal(submissions.pending('a'),null);
  assert.deepEqual(calls.map(call=>call.name),['informal_plans_page','create_informal_plan','create_informal_plan']);
  assert.deepEqual(calls[1],calls[2]);assert.equal(calls[2].body.p_request,'original-receipt');
  const override=await transport('token-a',current).rpc('informal_plan',{}).setHeader('Authorization','Bearer other');
  assert.ok(override.error);assert.equal(calls.length,3);
});

test('plans HTTP transport retains guarded retries on a counted club-year table GET',async()=>{
  const attempts:(string|null)[]=[];
  let checked=0;
  const db=planTransport('https://fixture.invalid/prefix','public-key','member-token',()=>{checked++;return true;},async(input,init)=>{
    const url=new URL(String(input)),headers=new Headers(init?.headers);
    assert.equal(url.pathname,'/prefix/rest/v1/club_history');assert.equal(init?.method,'GET');
    assert.equal(headers.get('apikey'),'public-key');assert.equal(headers.get('authorization'),'Bearer member-token');
    assert.equal(headers.get('accept-profile'),'public');assert.match(headers.get('prefer')??'',/count=exact/);
    attempts.push(headers.get('x-retry-count'));
    if(attempts.length===1)return new Response('busy',{status:503,headers:{'Retry-After':'0'}});
    return Response.json([{id:'event'}],{headers:{'Content-Range':'0-0/1'}});
  });
  const read=clubYearReportQueryReader(db,'member-token',()=>{});
  assert.deepEqual(await read({table:'club_history',columns:'id',offset:0,limit:10}),{rows:[{id:'event'}],count:1});
  assert.deepEqual(attempts,[null,'1']);assert.equal(checked,2);
});

test('mounted Social auth subscription invalidates an in-flight plan read and unsubscribes once',async t=>{
  const req=createRequire(__filename);
  const h=req('../chosenRemindersProvider.testkit.cjs');
  const {SocialContext}=h.req('./social/socialContext');
  const {LiveSocialProvider}=h.req('./social/LiveSocialProvider');
  const {ChatContext}=h.req('./chat/chatContext');
  const {GalleryRemovalHubContext,createGalleryRemovalHub}=h.req('./galleryRemovalContext');
  const {GalleryRegistryContext}=h.req('./chat/useGallerySessions');
  const {createGalleryRegistryHub}=h.req('../domain/gallerySubmission');
  const hub=createGalleryRemovalHub(), registry=createGalleryRegistryHub(), submissions=createPlanSubmissions();
  const chat={blocks:[],reportedGalleryIds:[],albumContentRevision:0};
  const planCalls:string[]=[];
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL)=>{
    const url=new URL(String(input));assert.equal(url.origin,'https://fixture.invalid');
    if(url.pathname.endsWith('/rpc/informal_plan'))planCalls.push(url.pathname);
    return Response.json([]);
  });
  let shown=false, social!:import('./socialContext').SocialContextValue;
  function Tree(){
    if(!shown)return null;
    const probe=h.el(SocialContext.Consumer,null,(value:typeof social)=>{social=value;return null;});
    return h.el(GalleryRemovalHubContext.Provider,{value:hub},h.el(GalleryRegistryContext.Provider,{value:registry},
      h.el(ChatContext.Provider,{value:chat},h.el(LiveSocialProvider,{submissions},probe))));
  }
  const tree=await h.mount({screen:false,extra:Tree,loadGate:async()=>{}});
  try{
    await tree.flush();
    const auth=h.req('./supabase').supabase().auth;
    const subscribe=auth.onAuthStateChange.bind(auth);
    type Listener=(event:string,session:{user:{id:string};access_token:string})=>void;
    const registrations:Listener[]=[];let removals=0;
    t.mock.method(auth,'onAuthStateChange',(cb:Listener)=>{
      registrations.push(cb);
      const {data}=subscribe(cb);
      return {data:{subscription:{unsubscribe(){removals++;data.subscription.unsubscribe();}}}};
    });
    shown=true;tree.render();await tree.flush();
    assert.equal(registrations.length,1);
    const entered=deferred<void>(),release=deferred<void>();
    t.mock.method(auth,'getSession',async()=>{entered.resolve();await release.promise;return {data:{session:tree.session},error:null};});
    const pending=social.loadPlan('sample');await entered.promise;
    h.flushSync(()=>{
      registrations[0]('SIGNED_IN',session('other').data.session);
      registrations[0]('SIGNED_IN',tree.session);
    });
    release.resolve();await assert.rejects(pending,/account changed/);assert.deepEqual(planCalls,[]);
    shown=false;tree.render();assert.equal(removals,1);
  }finally{tree.end();}
});
