import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { createHash, randomUUID } from 'node:crypto';
import { createDemoKnowledge } from '../knowledgeShelf/demo';
import { createRequire } from 'node:module';
import React from 'react';
import { buildDemoData } from '../demoData';
import { createGalleryRemovalHub, GalleryRemovalHubContext } from '../galleryRemovalContext';
import { createLostPropertyHub } from '../lostPropertyHubState';
import { createPlanSubmissions } from '../social/informalPlansApi';
import { SocialContext, type SocialContextValue } from '../social/socialContext';
const tick=()=>new Promise<void>(r=>setImmediate(r));
test('actual live report caller hides confirmed target before a delayed or failed report-list refresh',async()=>{
  const source=readFileSync(new URL('../social/LiveSocialProvider.tsx',import.meta.url),'utf8');
  const body=source.split("if(kind==='lending_item') {")[1].split("if(kind==='lost_property')")[0];assert.ok(body);
  const compiled=ts.transpileModule(`async function run(targetId:string,reason:string){${body.slice(0,body.lastIndexOf('}'))}}`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  let reports:any[]=[];let revision=0;let fail!:(e:Error)=>void;const refresh=new Promise((_,reject)=>{fail=reject;});
  const run=new Function('refuse','memberProblem','me','planOwner','reportLendingLive','db','lendingTransport','SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','planCall','setMyOpenReports','lending',`${compiled};return run;`)(
    ()=>{},()=>null,{id:'a'},()=>()=>true,async()=>{},()=>({auth:{}}),()=>{},'url','key',()=>refresh,(value:any)=>{reports=typeof value==='function'?value(reports):value;},{changed:()=>{revision++;}});
  const pending=run('item','reason');await tick();assert.deepEqual(reports,[{kind:'lending_item',targetId:'item'}]);assert.equal(revision,1);
  fail(new Error('Report queue unavailable'));await pending;assert.deepEqual(reports,[{kind:'lending_item',targetId:'item'}]);
});


test('mounted demo moderation timestamps a reservation cancellation after creation',async()=>{
  const seed=new Date('2026-12-03T00:00:00.000Z');
  const createdAt='2026-12-04T12:59:59.900Z';
  const resolvedAt='2026-12-04T13:00:00.100Z';
  let wall=createdAt;
  const club=buildDemoData(seed);
  let data: typeof club={...club,members:club.members.map(m=>({...m,postingRulesAcceptedOn:'2026-12-03'}))};
  const member=(id:string)=>data.members.find(m=>m.id===id)!;
  let me=member('m-spanner');
  let generation = 0;
  function selectMember(id:string) {
    if (id !== me.id) generation++;
    me = member(id);
  }
  const lostProperty=createLostPropertyHub(()=>seed);
  const gallery=createGalleryRemovalHub();
  const demoSession={now:()=>seed};
  let id=0;
  const crypto={randomUUID:()=> 'generated-'+ ++id,CryptoDigestAlgorithm:{SHA256:'sha256'},
    digestStringAsync:async(algorithm:string,value:string)=>createHash(algorithm).update(value).digest('hex')};
  class WallClock extends Date {constructor(){super(wall);}}
  function load<T>(path:string,dependencies:Record<string,unknown>,clock:new()=>Date=Date):T {
    const file=new URL(path,import.meta.url);
    const real=createRequire(file);
    const exports={};
    const source=readFileSync(file,'utf8');
    const compiled=ts.transpileModule(source,{compilerOptions:{
      module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,
    }}).outputText;
    new Function('require','exports','Date',compiled)(
      (name:string)=>Object.hasOwn(dependencies,name)?dependencies[name]:real(name),exports,clock);
    return exports as T;
  }

  const lending=load<typeof import('./LendingHub')>('./LendingHub.tsx',{
    'expo-crypto':crypto,'../reviewMode':{demoSession},
  },WallClock);
  const {source: knowledgeShelfSource} = createDemoKnowledge({
    owner: () => me.id, generation: () => generation, modeCurrent: () => true,
    read: () => data, now: () => seed.toISOString(), newId: randomUUID,
    commitDocument: next => { data = next; },
  });
  const {DemoSocialProvider}=load<typeof import('../social/DemoSocialProvider')>('../social/DemoSocialProvider.tsx',{
    '../clubContext':{useClub:()=>({me,data,today:'2026-12-03',knowledgeShelfSource})},
    '../chat/ChatProvider':{useChat:()=>({blocks:[]})},
    '../chat/demoMedia':{DEMO_MEDIA:{}},
    '../lending/LendingHub':lending,
    '../lostPropertyHub':{useLostPropertyHub:()=>lostProperty},
    '../reviewMode':{demoSession},
  });
  let social!:SocialContextValue;
  let hub!:ReturnType<typeof lending.useLendingHub>;
  function Probe(){
    social=React.useContext(SocialContext)!;
    hub=lending.useLendingHub();
    return null;
  }

  const win={HTMLIFrameElement:class {}};
  const doc=Object.assign(new EventTarget(),{nodeType:9,defaultView:win,activeElement:null});
  const container=Object.assign(new EventTarget(),{ownerDocument:doc,nodeType:1,tagName:'DIV',namespaceURI:'http://www.w3.org/1999/xhtml'});
  Object.assign(doc,{documentElement:container});
  const previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  Object.assign(globalThis,{window:win});
  const real=createRequire(import.meta.url);
  const {flushSync}=real('react-dom');
  const root=real('react-dom/client').createRoot(container);
  const submissions=createPlanSubmissions();
  const el=React.createElement;
  const render=()=>flushSync(()=>root.render(el(lending.LendingHubProvider,{children:
    el(GalleryRemovalHubContext.Provider,{value:gallery},
      el(DemoSocialProvider,{submissions,children:el(Probe)})),
  })));
  const context=()=>hub.setContext({me,members:data.members,authIds:data.members.map(m=>m.id),blocks:[],reports:[],today:'2026-12-03'});
  try{
    render();
    context();
    const itemId='lending-demo-camping';
    assert.equal(hub.store.getItem(itemId)?.createdAt,seed.toISOString());
    const request=await hub.store.execute({
      requestId:'synthetic-dated-request',operation:'request_dates',itemId,
      input:{pickupOn:'2026-12-06',dueOn:'2026-12-07',expectedItemRevision:1,expectedDay:'2026-12-04'},
    },()=>{});
    assert.ok(request.reservationId);
    assert.equal(hub.store.getReservation(request.reservationId)?.kind,'reservation');
    assert.equal(hub.state.loans[0].createdAt,createdAt);
    await social.reportContent('lending_item',itemId,'Check this listing');

    selectMember('m-rusty');
    render();
    const report=(await social.contentReports()).find(r=>r.targetId===itemId);
    assert.ok(report);
    assert.equal(report.createdAt,seed.toISOString());
    assert.equal(report.snapshot.includes('2026-12-06'),false);
    wall=resolvedAt;
    await social.resolveContentReport(report.id,true);

    const row=hub.state.loans[0];
    assert.deepEqual([row.state,row.revision,row.createdAt,row.endedAt,row.updatedAt],['cancelled',2,createdAt,resolvedAt,resolvedAt]);
    assert.equal(hub.state.items.find(i=>i.id===itemId)?.takenDownAt,resolvedAt);
    assert.equal(hub.demoReports().find(r=>r.id===report.id)?.resolvedAt,resolvedAt);
    assert.equal(hub.demoReports().find(r=>r.id===report.id)?.outcome,'removed');

    selectMember('m-spanner');
    render();
    context();
    const privateRecord=hub.store.listMyReservations({scope:'history'}).items[0];
    assert.equal(privateRecord.id,request.reservationId);
    assert.equal(privateRecord.updatedAt,resolvedAt);
    assert.equal(privateRecord.endedReason,'Item removed');
  }finally{
    flushSync(()=>root.unmount());
    await tick();
    if(previousWindow)Object.defineProperty(globalThis,'window',previousWindow);
    else Reflect.deleteProperty(globalThis,'window');
  }
});
