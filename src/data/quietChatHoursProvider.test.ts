import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import React,{createElement as el,useLayoutEffect} from 'react';
import {ClubContext} from './clubContext';
import {ChatContext} from './chat/chatContext';
import {buildDemoData} from './demoData';
import {createDemoHomeSafeLifetime,DemoHomeSafeLifetime} from './homeSafeLifetime';
const req=createRequire(import.meta.url);
const {createRoot}=req('react-dom/client'),{flushSync}=req('react-dom');
const win={HTMLIFrameElement:class{}};const doc=Object.assign(new EventTarget(),{nodeType:9,defaultView:win,activeElement:null});
const container=()=>Object.assign(new EventTarget(),{ownerDocument:doc,nodeType:1,tagName:'DIV',namespaceURI:'http://www.w3.org/1999/xhtml'});
Object.assign(doc,{documentElement:container()});Object.assign(globalThis,{window:win});
function substitute(name:string,exports:unknown){const id=req.resolve(name);req.cache[id]={id,filename:id,loaded:true,exports} as NodeJS.Module;}
const foreground=new Set<(s:string)=>void>();
substitute('react-native',{AppState:{addEventListener:(_event:string,fn:(s:string)=>void)=>{foreground.add(fn);return{remove:()=>foreground.delete(fn)};}}});
substitute('./supabase',{supabase:()=>{throw Error('Demo must never open a live connection');}});
substitute('./config',{SUPABASE_URL:'',SUPABASE_PUBLISHABLE_KEY:''});
const {QuietChatHoursProvider,useQuietChatHours}=req('./quietChatHoursProvider') as typeof import('./quietChatHoursProvider');
const settle=async()=>{for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));};
function fixture(strict=false){
  const data=buildDemoData(new Date());let member=data.members.find(m=>m.id==='m-spanner')!;
  const life=createDemoHomeSafeLifetime(member,data.members);const conv={id:'club',kind:'club',memberIds:[]};let value:ReturnType<typeof useQuietChatHours>;
  function Probe(){const m=useQuietChatHours();useLayoutEffect(()=>{value=m;});return null;}
  const root=createRoot(container());const render=()=>flushSync(()=>{
    const tree=el(ClubContext.Provider,{value:{me:member,data,isDemo:true} as any},el(ChatContext.Provider,{value:{homeSafe:{sessionKey:life.revision()},list:[{conversation:conv}],conversation:(id:string)=>id===conv.id?conv:undefined} as any},el(DemoHomeSafeLifetime.Provider,{value:life},el(QuietChatHoursProvider,null,el(Probe)))));
    root.render(strict?el(React.StrictMode,null,tree):tree);
  });render();
  return{render,get:()=>value!,switch:(id:string)=>{member=data.members.find(m=>m.id===id)!;life.update(member);render();},erase:()=>{life.erase(member.id);render();},end:()=>root.unmount()};
}
test('actual provider isolates demo accounts, retains each own choice, and clears erased preferences',async()=>{
  const h=fixture();try{
    await settle();await h.get().save({enabled:true,start:'22:00',end:'07:00'});await settle();assert.equal(h.get().data?.settings.enabled,true);
    const stale=h.get().save;h.switch('m-torque');await settle();assert.equal(h.get().data?.settings.enabled,false);await assert.rejects(stale({enabled:false,start:'22:00',end:'07:00'}));
    h.switch('m-spanner');await settle();assert.equal(h.get().data?.settings.enabled,true);h.erase();await settle();assert.equal(h.get().data,null);await assert.rejects(h.get().save({enabled:true,start:'22:00',end:'07:00'}));
  }finally{h.end();}assert.equal(foreground.size,0);
});
test('actual provider remains usable through React development effect replay',async()=>{
  const h=fixture(true);try{await settle();assert.ok(h.get().data);await h.get().save({enabled:true,start:'22:00',end:'07:00'});await settle();assert.equal(h.get().data?.settings.enabled,true);}finally{h.end();}
});
