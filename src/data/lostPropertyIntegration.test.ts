import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {randomUUID} from 'node:crypto';
import { createDemoKnowledge } from './knowledgeShelf/demo';
import { DemoBlockContext } from './chat/demoBlockContext';
import { SocialContext, type SocialContextValue } from './social/socialContext';
import {createRequire} from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import {buildDemoData} from './demoData';
import {createLostPropertyHub} from './lostPropertyHubState';
import {createLendingHubState} from './lending/lendingHubState';
import {createPlanAuthority} from './social/informalPlansLive';
import {reportLostPropertyLive} from './lostPropertyReports';
import {myRideJobsTransport} from './myRideJobsLive';
import {memberProblem} from '../domain/chat';
import {reportContentProblem} from '../domain/reports';
import {deleteBoundAccount} from './accountDeletion';
import {createDemoContentReportsStore} from './demoContentReports';

const instant=new Date('2026-12-03T00:00:00Z');
const now=instant.toISOString();
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function caller(file:string,name:string,values:Record<string,unknown>){
  const source=ts.createSourceFile(file,readFileSync(new URL(file,import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  let expression='';
  const visit=(node:ts.Node)=>{if(ts.isPropertyAssignment(node)&&node.name.getText(source)===name)expression=node.initializer.getText(source);else ts.forEachChild(node,visit);};
  visit(source);assert.ok(expression,`actual ${name} caller must exist`);
  const compiled=ts.transpileModule(`const invoke=${expression};`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  return new Function(...Object.keys(values),`${compiled};return invoke;`)(...Object.values(values));
}
function demoFixture(){
  let data=buildDemoData(instant);let me=data.members.find(m=>m.id==='m-spanner')!;let blocks:any[]=[];
  const lostProperty=createLostPropertyHub(()=>instant);
  const galleryReports=createDemoContentReportsStore();
  const lending=createLendingHubState({now:()=>now,newId:()=> 'new-report',sha256:async value=>value});
  const notice={id:'notice',rideId:data.rides[0].id,ownerId:'m-torque',kind:'found' as const,description:'One glove',state:'open' as const,revision:1,createdAt:now,updatedAt:now,takenDownAt:null};
  lostProperty.state.notices.push(notice);
  let personaGeneration = 0;
  const {source: knowledgeShelfSource} = createDemoKnowledge({
    owner: () => me.id, generation: () => personaGeneration, modeCurrent: () => true,
    read: () => data, now: () => now, newId: randomUUID, commitDocument: next => { data = next; },
  });
  function mount() {
    const win = { HTMLIFrameElement: class {} };
    const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
    const container = Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
    Object.assign(doc, { documentElement: container }); Object.assign(globalThis, { window: win });
    const file = new URL('./social/DemoSocialProvider.tsx',import.meta.url), real = createRequire(file);
    const exports: { DemoSocialProvider?: React.ComponentType<React.PropsWithChildren<{submissions: unknown}>> } = {};
    const dependencies: Record<string,unknown> = {
      react: { ...React, default: React }, '../clubContext': {useClub:()=>({me,data,today:'2026-12-03',knowledgeShelfSource})},
      '../reviewMode':{demoSession:{now:()=>instant}}, '../chat/ChatProvider':{useChat:()=>({blocks})}, '../chat/demoMedia':{DEMO_MEDIA:{}},
      '../lending/LendingHub':{useLendingHub:()=>lending,DemoLendingReportsContext:React.createContext([])},
      '../lostPropertyHub':{useLostPropertyHub:()=>lostProperty},
      '../galleryRemovalContext':{useGalleryRemovalHub:()=>({reports:galleryReports}),useDemoReportRevision:()=>0,DemoGalleryModerationContext:{}},
    };
    const compiled=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
    new Function('require','exports',compiled)((name:string)=>Object.hasOwn(dependencies,name)?dependencies[name]:real(name),exports);
    const {flushSync}=real('react-dom'),root=real('react-dom/client').createRoot(container);
    let published!: SocialContextValue;
    function Probe(){const value=React.useContext(SocialContext)!;React.useLayoutEffect(()=>{published=value;});return null;}
    function render(){
      flushSync(()=>root.render(React.createElement(DemoBlockContext.Provider,{value:blocks},
        React.createElement(exports.DemoSocialProvider!,{submissions:{pending:()=>null}},React.createElement(Probe)))));
      return published;
    }
    return {render,unmount(){flushSync(()=>root.unmount());}};
  }
  return {lostProperty,lending,notice,mount,actor(id:string){if(id!==me.id)personaGeneration++;me=data.members.find(m=>m.id===id)!;},replace(){me={...me};},block(){blocks=[{blockerId:'m-torque',blockedId:'m-spanner'}];},revokeBoard(){data={...data,positions:[]};}};
}
test('actual demo report merges into existing member and board queues and survives social remount',async()=>{
  const h=demoFixture();const first=h.mount();await first.render().reportContent('lost_property','notice','Check this');
  assert.deepEqual(first.render().myOpenReports.filter((r:any)=>r.kind==='lost_property'),[{kind:'lost_property',targetId:'notice'}]);
  first.unmount();const second=h.mount();assert.equal(second.render().myOpenReports.some((r:any)=>r.targetId==='notice'),true);
  h.actor('m-rusty');const board=second.render();const reports=await board.contentReports();const report=reports.find((r:any)=>r.kind==='lost_property');assert.equal(report.reason,'Check this');
  await board.resolveContentReport(report.id,true);assert.equal(h.lostProperty.state.notices[0].takenDownAt,now);assert.equal((await second.render().contentReports()).some((r:any)=>r.id===report.id),false);
});
test('retained demo report caller refuses a changed persona, reverse block or unmounted authority',async()=>{
  for(const transition of ['actor','block','unmount'] as const){
    const h=demoFixture();const mounted=h.mount();const before=mounted.render();
    if(transition==='actor')h.actor('m-rusty');else if(transition==='block')h.block();else mounted.unmount();
    if(transition!=='unmount')mounted.render();
    await assert.rejects(before.reportContent('lost_property','notice','Old caller'),/changed|unavailable/);assert.equal(h.lostProperty.demoReports().length,0);
  }
  const h=demoFixture();const mounted=h.mount();const before=mounted.render();h.replace();mounted.render();await before.reportContent('lost_property','notice','Still current');assert.equal(h.lostProperty.demoReports().length,1);
});
test('retained demo resolution cannot borrow a revoked board seat',async()=>{
  const h=demoFixture();const mounted=h.mount();await mounted.render().reportContent('lost_property','notice','Review');h.actor('m-rusty');const board=mounted.render();const report=(await board.contentReports()).find((r:any)=>r.kind==='lost_property');
  h.revokeBoard();mounted.render();await assert.rejects(board.resolveContentReport(report.id,true),/changed|board/);assert.equal(h.lostProperty.state.notices[0].takenDownAt,null);
});
test('actual demo board rows stop retaining an erased notice description',async()=>{
  const h=demoFixture();const mounted=h.mount();await mounted.render().reportContent('lost_property','notice','Review');h.actor('m-rusty');
  const board=mounted.render();const retained=(await board.contentReports()).find((r:any)=>r.kind==='lost_property');assert.match(retained.snapshot,/One glove/);
  h.lostProperty.eraseAccount('m-torque');assert.equal(retained.snapshot,'Notice no longer available');assert.equal((await mounted.render().contentReports()).find((r:any)=>r.kind==='lost_property').snapshot,'Notice no longer available');
});
function liveFixture(){
  const me={...buildDemoData(instant).members.find(m=>m.id==='m-spanner')!,id:'aaaaaaaa-1111-4111-8111-111111111111'};
  const target='bbbbbbbb-1111-4111-8111-111111111111';let actor=me.id;let reports:any[]=[];let revision=0;
  let response:any={data:'eeeeeeee-1111-4111-8111-111111111111',error:null};let beforeReply:()=>Promise<void>=async()=>{};let refresh:()=>Promise<unknown>=async()=>[];
  const authority=createPlanAuthority(me.id);const requests:{name:string;authorization:string|null;body:any}[]=[];
  const planOwner=()=>authority.capture(()=>actor===me.id);
  const fetcher:typeof fetch=async(input,init)=>{
    const name=String(input).split('/').at(-1)!;requests.push({name,authorization:new Headers(init?.headers).get('Authorization'),body:JSON.parse(String(init?.body))});
    if(name==='lost_property_notice')return Response.json({id:target,rideId:'cccccccc-1111-4111-8111-111111111111',ownerId:'dddddddd-1111-4111-8111-111111111111',kind:'found',description:'Glove',state:'open',revision:1,createdAt:now,updatedAt:now,takenDownAt:null});
    await beforeReply();return Response.json(response.error??response.data,{status:response.error?400:200});
  };
  const values={me,memberProblem,reportContentProblem,refuse:(problem:string|null)=>{if(problem)throw new Error(problem);},planOwner,
    reportLostPropertyLive,myRideJobsTransport:(url:string,key:string,token:string,current:()=>boolean)=>myRideJobsTransport(url,key,token,current,fetcher),
    db:()=>({auth:{getSession:async()=>({data:{session:{user:{id:actor},access_token:'token-'+actor}},error:null})}}),SUPABASE_URL:'https://synthetic.invalid',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic',
    planCall:async()=>refresh(),setMyOpenReports:(next:any)=>{reports=typeof next==='function'?next(reports):next;},lostProperty:{changed:()=>{revision++;}},lending:{changed:()=>{}},
    setHelpPostsRevision:()=>{},setPlansRevision:()=>{},load:async()=>{},chat:{invalidateGallery(){},refresh:async()=>{}},
    // Pre-integration generic reports take this route, producing the expected unavailable failure.
    findReportTarget:()=>undefined,listings:[],buildUpdates:[],nominations:[],mechanics:[],club:{},
  };
  return {target,requests,report:caller('./social/LiveSocialProvider.tsx','reportContent',values),resolve:caller('./social/LiveSocialProvider.tsx','resolveContentReport',values),
    reports:()=>reports,revision:()=>revision,response:(next:any)=>{response=next;},beforeReply:(fn:()=>Promise<void>)=>{beforeReply=fn;},refresh:(fn:()=>Promise<unknown>)=>{refresh=fn;},
    switch(){actor='replacement';authority.session(actor);reports=[{kind:'profile',targetId:'replacement-private'}];}};
}
test('actual live report pins the actor and hides confirmed target before failed optional queue refresh',async()=>{
  const h=liveFixture();let fail!:(error:Error)=>void;h.refresh(()=>new Promise((_,reject)=>{fail=reject;}));
  const pending=h.report('lost_property',h.target,'Review');await tick();await tick();assert.deepEqual(h.reports(),[{kind:'lost_property',targetId:h.target}]);assert.equal(h.revision(),1);
  assert.deepEqual(h.requests.map(r=>r.name),['lost_property_notice','report_content']);assert.ok(h.requests.every(r=>r.authorization==='Bearer token-aaaaaaaa-1111-4111-8111-111111111111'));
  assert.deepEqual(h.requests[1].body,{p_kind:'lost_property',p_target:h.target,p_reason:'Review'});
  fail(new Error('Queue offline'));await pending;assert.equal(h.reports().length,1);
});
test('actual live report leaves no hide or invalidation on an unconfirmed result',async()=>{
  const malformed=[null,{},'', 'report-id','eeeeeeee111141118111111111111111','geeeeeee-1111-4111-8111-111111111111','eeeeeeee-1111-4111-8111-111111111111 ','eeeeeeee-1111-4111-8111-111111111111\n'];
  for(const response of [...malformed.map(data=>({data,error:null})),{data:null,error:{message:'Reply lost'}}]){
    const h=liveFixture();h.response(response);await assert.rejects(h.report('lost_property',h.target,'Review'),/confirmed/);assert.deepEqual(h.reports(),[]);assert.equal(h.revision(),0);
    assert.deepEqual(h.requests.map(request=>request.name),['lost_property_notice','report_content']);
  }
});
test('confirmed report queue refresh cannot publish into a replacement account',async()=>{
  const h=liveFixture();h.refresh(async()=>{h.switch();return[{kind:'lost_property',target_id:h.target}];});await h.report('lost_property',h.target,'Review');
  assert.deepEqual(h.reports(),[{kind:'profile',targetId:'replacement-private'}]);assert.equal(h.revision(),1);
});
test('actual live retained report rejects replacement account before dispatch and after delayed confirmation',async()=>{
  const h=liveFixture();h.switch();await assert.rejects(h.report('lost_property',h.target,'Review'),/account changed/);assert.equal(h.requests.length,0);
  const delayed=liveFixture();delayed.beforeReply(async()=>{delayed.switch();});await assert.rejects(delayed.report('lost_property',delayed.target,'Review'),/account changed/);assert.deepEqual(delayed.reports(),[{kind:'profile',targetId:'replacement-private'}]);assert.equal(delayed.revision(),0);
});
test('actual live resolution invalidates lost property only for a confirmed current action',async()=>{
  const h=liveFixture();h.refresh(async()=>{throw new Error('Not confirmed');});await assert.rejects(h.resolve('report',true),/Not confirmed/);assert.equal(h.revision(),0);
  h.refresh(async()=>{h.switch();});await assert.rejects(h.resolve('report',true),/account changed/);assert.equal(h.revision(),0);
  const confirmed=liveFixture();await confirmed.resolve('report',false);assert.equal(confirmed.revision(),1);
});
async function pendingOwners(){
  const hub=createLostPropertyHub(()=>instant);
  for(const owner of ['owner','replacement'])await assert.rejects(hub.requests('live',owner,'ride').submit({requestId:owner+'-request',id:owner+'-notice',rideId:'ride',revision:0,action:'post',kind:'found',description:'Glove'},()=>true,async()=>{throw new Error('Lost reply');}));
  return hub;
}
test('actual app keeps the lost-property hub outside mode-keyed club and loading trees',()=>{
  let mode='demo';const hooks={useLayoutEffect(){},useReducer:()=>[0,()=>{}],createElement:(type:any,props:any,...children:any[])=>({type,props,children})};
  const source=readFileSync(new URL('../../App.tsx',import.meta.url),'utf8');const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
  const exports:any={};const known:Record<string,unknown>={react:{...hooks,default:hooks},'react-native':{Platform:{OS:'web'},View:'View',ActivityIndicator:'ActivityIndicator'},
    './src/data/reviewMode':{appMode:{load:async()=>{}},useAppMode:()=>mode},'./src/useAppFonts':{useAppFonts:()=>true},'./src/theme':{colors:{ink:'black'}}};
  new Function('require','exports',compiled)((name:string)=>known[name]??new Proxy({},{get:(_target,key)=>String(key)}),exports);
  const walk=(node:any,path:string[]=[]):string[][]=>!node||typeof node!=='object'?[]:[...(node.type==='ClubProvider'?[path]:[]),...node.children.flatMap((child:any)=>walk(child,[...path,node.type]))];
  const ready=exports.default();assert.equal(walk(ready)[0].includes('LostPropertyHubProvider'),true,'club must consume the enduring hub');
  mode='loading';const loading=exports.default();assert.equal(loading.type,ready.type);
  const contains=(node:any,type:string):boolean=>!!node&&typeof node==='object'&&(node.type===type||node.children.some((child:any)=>contains(child,type)));
  assert.equal(contains(loading,'LostPropertyHubProvider'),true,'loading must not destroy pending original-account requests');assert.equal(contains(loading,'ClubProvider'),false);
});
test('actual live deletion clears only confirmed original-owner pending requests after account replacement',async()=>{
  for(const fail of [true,false]){
    const hub=await pendingOwners();const currentUser={current:'owner' as string|null};const authGeneration={current:0};
    const values={requireUser:()=> 'owner',currentUser,authGeneration,lostProperty:hub,lending:{eraseAccount(){}},homeSafe:{erase(){}},liveVoteSnooze:{clearFor:async()=>{}},
      galleryUploadRuntime:()=>({deletion:()=>undefined}),createGalleryUploadNamespace:()=>({}),
      deleteBoundAccount:(options:Parameters<typeof deleteBoundAccount>[0])=>deleteBoundAccount({...options,fetcher:async()=>{currentUser.current='replacement';authGeneration.current++;return Response.json(fail?{message:'Lost reply'}:null,{status:fail?400:200});}}),
      supabase:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'owner'},access_token:'token-owner'}},error:null})}}),SUPABASE_URL:'https://synthetic.invalid',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic',
      accountAuthStorage:()=>({capture:()=>()=>{},captureActor:async()=>null,trackAuthCleanup:(_actor:string,run:()=>Promise<unknown>)=>run(),trackCacheCleanup:(_actor:string,run:()=>Promise<unknown>)=>run(),markErased() {}}),clubCache:{clearFor:async()=>true}};
    const invoke=caller('./LiveClubProvider.tsx','deleteMyAccount',values);
    if(fail)await assert.rejects(invoke(),/Lost reply/);else await invoke();
    assert.equal(hub.requests('live','owner','ride').pending()?.requestId,fail?'owner-request':undefined);assert.equal(hub.requests('live','replacement','ride').pending()?.requestId,'replacement-request');assert.equal(currentUser.current,'replacement');
  }
});
test('actual demo deletion preserves pending requests on refusal and erases only the validated owner',async()=>{
  for(const fail of [true,false]){
    const hub=await pendingOwners();const values={act:{deleteMyAccount:()=>{if(fail)throw new Error('Step down first');return{};}},fresh:()=>({me:{id:'owner'}}),maintenance:{eraseOwner(){}},lending:{eraseAccount(){}},lostProperty:hub,keep(){},value:{signOut:async()=>{}}};
    const invoke=caller('./DemoClubProvider.tsx','deleteMyAccount',values);if(fail)await assert.rejects(invoke(),/Step down/);else await invoke();
    assert.equal(hub.requests('live','owner','ride').pending()?.requestId,fail?'owner-request':undefined);assert.equal(hub.requests('live','replacement','ride').pending()?.requestId,'replacement-request');
  }
});
