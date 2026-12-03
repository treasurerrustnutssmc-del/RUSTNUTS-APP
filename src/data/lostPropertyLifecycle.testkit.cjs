const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const req=require('node:module').createRequire(path.join(process.cwd(),'package.json'));
const React=req('react'),{createRoot}=req('react-dom/client'),{flushSync}=req('react-dom'),ts=req('typescript'),el=React.createElement;
const windowStub={HTMLIFrameElement:class{}},doc=Object.assign(new EventTarget(),{nodeType:9,defaultView:windowStub,activeElement:null});
const container=()=>Object.assign(new EventTarget(),{ownerDocument:doc,nodeType:1,tagName:'DIV',namespaceURI:'http://www.w3.org/1999/xhtml'});doc.documentElement=container();globalThis.window=windowStub;
const Club=React.createContext(null),Focus=React.createContext(true),Blocks=React.createContext([]),rendered=new Map();let hub;
const pass=({children})=>children;const edge=kind=>function Edge(props){const id=React.useId();React.useLayoutEffect(()=>{rendered.set(id,{...props,kind});return()=>rendered.delete(id);});return null;};
const local=name=>req(path.join(process.cwd(),'src',name));
function evaluate(file,deps){const module={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;new Function('require','exports','module',code)(name=>name in deps?deps[name]:req(name),module.exports,module);return module.exports;}
const now=new Date('2026-12-03T00:00:00Z'),events=new Map();
const primitives=Object.fromEntries(['Body','Button','Choices','ConfirmButton','Field','H1','H2','Notice','Small'].map(k=>[k,edge(k)]));Object.assign(primitives,{Card:pass,Screen:pass,Stack:pass});
const screen=evaluate(path.join(process.cwd(),'src/screens/lostPropertyScreen.tsx'),{
 '@react-navigation/native':{useIsFocused:()=>React.useContext(Focus)},'expo-crypto':{randomUUID:()=>crypto.randomUUID()},
 'react-native':{Platform:{OS:'web'},AppState:{currentState:'active',addEventListener:(name,fn)=>{events.set(name,fn);return{remove:()=>events.delete(name)};}}},
 '../data/clubContext':{useClub:()=>React.useContext(Club)},'../data/chat/ChatProvider':{useChat:()=>({blocks:[]})},'../data/chat/demoBlockContext':{DemoBlockContext:Blocks},'../data/social/SocialProvider':{useSocial:()=>({myOpenReports:[]})},
 '../data/lostPropertyHub':{useLostPropertyHub:()=>hub},'../data/lostPropertyData':{lostPropertySelectedContext:async(_demo,_owner,id,ctx,current)=>{if(!current())throw Error('stale');return{...ctx,data:{...ctx.data,rides:ctx.data.rides.filter(r=>r.id===id)}};},lostPropertyLiveApi:()=>{throw Error('No network in demo');}},
 '../data/lostPropertyRead':local('data/lostPropertyRead.ts'),'../data/myRideJobsLive':local('data/myRideJobsLive.ts'),'../data/reviewMode':{demoSession:{now:()=>now}},'../data/supabase':{supabase:()=>{throw Error('No live service');}},
 '../domain/access':local('domain/access.ts'),'../domain/lostProperty':local('domain/lostProperty.ts'),'../domain/profile':local('domain/profile.ts'),'../domain/dates':local('domain/dates.ts'),'../domain/rides':local('domain/rides.ts'),'../theme':{space:{sm:8}},'../ui/primitives':primitives,'../ui/ReportBox':{ReportBox:edge('ReportBox')},'./ridePreparationUi':local('screens/ridePreparationUi.ts'),
});
const tick=async()=>{for(let i=0;i<4;i++){await new Promise(resolve=>setImmediate(resolve));flushSync(()=>{});}};
async function fixture(){
 const {planningClub,who}=local('domain/planning.testkit.ts');let data=planningClub();let club={me:who(data,'rider'),data,isDemo:true,loading:false,loadError:null,refreshError:null,refresh:async()=>{}};let focused=true;const opened=[];
 hub=local('data/lostPropertyHubState.ts').createLostPropertyHub(()=>now);const ctx={me:who(data,'sec'),data,blocks:[],reports:[],now:now.toISOString()};
 await hub.demo().api(()=>ctx,()=>true).change({id:'notice',requestId:'request',rideId:'r-west',revision:0,action:'post',kind:'found',description:'Private glove description'});
 const root=createRoot(container());const render=()=>flushSync(()=>root.render(el(Club.Provider,{value:club},el(Focus.Provider,{value:focused},el(screen.LostPropertyScreen,{rideId:'r-west',onMember:id=>opened.push(id),onBack:()=>{}})))));render();await tick();
 return{opened,button:()=>[...rendered.values()].find(x=>x.kind==='Button'&&x.label==='View member to contact')?.onPress??(()=>{throw Error(JSON.stringify([...rendered.values()].map(x=>({kind:x.kind,label:x.label,title:x.title,children:typeof x.children==='string'?x.children:null}))));}),
  reset(kind){if(kind==='blur'){focused=false;render();}else if(kind==='background'){flushSync(()=>events.get('change')('background'));}else if(kind==='account'){for(const id of ['sec','rider']){club={...club,me:who(data,id)};render();}}else if(kind==='approval'){club={...club,me:{...club.me,approval:'suspended'}};render();}else{data={...data,rides:[]};club={...club,data};render();}},
  end:()=>flushSync(()=>root.unmount())};
}
(async()=>{
 for(const reset of ['blur','background','account','approval','source'])for(const pending of [false,true]){const f=await fixture();try{const retained=f.button();if(pending)retained();f.reset(reset);if(!pending)retained();await tick();assert.deepEqual(f.opened,[],`${pending?'Pending':'Retained'} contact leaked after ${reset}`);}finally{f.end();await tick();}}
 const f=await fixture();try{f.button()();await tick();assert.deepEqual(f.opened,['sec']);}finally{f.end();}
 console.log('Lost-property screen lifecycle passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
