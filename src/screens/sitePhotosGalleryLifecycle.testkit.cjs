const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const req=require('node:module').createRequire(path.join(process.cwd(),'package.json'));
const React=req('react'),{createRoot}=req('react-dom/client'),{flushSync}=req('react-dom'),ts=req('typescript');
const el=React.createElement,win={HTMLIFrameElement:class{}};
const doc=Object.assign(new EventTarget(),{nodeType:9,defaultView:win,activeElement:null});
const container=()=>Object.assign(new EventTarget(),{ownerDocument:doc,nodeType:1,tagName:'DIV',namespaceURI:'http://www.w3.org/1999/xhtml'});
Object.assign(doc,{documentElement:container()});globalThis.window=win;
const Club=React.createContext(null),Chat=React.createContext(null),Site=React.createContext(null),Nav=React.createContext(null),rendered=new Map();
const pass=({children})=>children;
const edge=kind=>function Boundary(props){const id=React.useId();React.useLayoutEffect(()=>{rendered.set(id,{...props,kind});return()=>rendered.delete(id);});return null;};
function evaluate(file,deps,extra=''){const m={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8')+extra,{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;new Function('require','exports','module',code)(name=>name in deps?deps[name]:req(name),m.exports,m);return m.exports;}
function localDeps(file){return Object.fromEntries([...fs.readFileSync(file,'utf8').matchAll(/from '([^']+)'/g)].filter(m=>m[1].startsWith('.')).map(m=>[m[1],{}]));}
const focus=evaluate(path.join(process.cwd(),'node_modules/@react-navigation/core/src/useFocusEffect.tsx'),{'./useNavigation':{useNavigation:()=>React.useContext(Nav)}});
const native={View:pass,Text:edge('Text'),ActivityIndicator:edge('Loading'),StyleSheet:{create:x=>x},useWindowDimensions:()=>({width:390,height:844}),AppState:{currentState:'active',addEventListener:()=>({remove(){}})}};
const theme={colors:{},fonts:{},space:{},radius:{},type:{},MAX_CONTENT_WIDTH:640};
const ui=Object.fromEntries(['Small','Body','Notice','Button','ConfirmButton','Field','H2','Chip','IconBadge','KeyValue','ListRow','SectionTitle','Toggle'].map(k=>[k,edge(k)]));
Object.assign(ui,{Screen:pass,Card:pass,Row:pass,Stack:pass});
const shared={'react-native':native,'@react-navigation/native':focus,'expo-image':{Image:edge('Image')},
 '../data/ClubStore':{useClub:()=>React.useContext(Club)},'../data/chat/ChatProvider':{useChat:()=>React.useContext(Chat)},
 '../data/chat/chatContext':{useChat:()=>React.useContext(Chat)},'../theme':theme,'./primitives':ui,'../ui/primitives':ui};
const bitsFile=path.join(process.cwd(),'src/ui/ChatBits.tsx');
const bits=evaluate(bitsFile,{...localDeps(bitsFile),...shared});
const hook=evaluate(path.join(process.cwd(),'src/ui/useGalleryCurrentMedia.ts'),shared);
const screenFile=path.join(process.cwd(),'src/screens/sitePhotos.tsx');
const screens=evaluate(screenFile,{...localDeps(screenFile),...shared,'../ui/ChatBits':bits,'../ui/useGalleryCurrentMedia':hook,
 '../data/sitePhotos':{useSitePhotos:()=>React.useContext(Site),siteMediaUrl:async()=> 'synthetic-site-image'},
 '../domain/profile':{displayName:m=>m.id},'../domain/dates':{formatAuDate:x=>x},'../domain/rides':{melbourneDate:x=>x}},'\nexport { WaitingSection };');
const tick=async()=>{for(let i=0;i<4;i++){await new Promise(r=>setImmediate(r));flushSync(()=>{});}};
const all=k=>[...rendered.values()].filter(r=>r.kind===k),caption=()=>all('Text').some(r=>String(r.children).includes('Sensitive'));
function fixture(list=false){
 let focused=true,generation=0,reads=0,removed=false,offline=false,defer=false,pending=[];
 const item={id:'gallery',uploadedBy:'owner',rideId:null,kind:'photo',path:'gallery/owner/photo.jpg',posterPath:null,width:10,height:10,
  durationMs:null,caption:'Sensitive waiting caption',websiteOk:true,websiteDeclinedAt:null,onWebsite:false,createdAt:'2026-12-03T00:00:00Z',removedAt:null};
 const club={mode:'live',me:{id:'editor',approval:'approved',status:'full'},data:{positions:[],members:[],rides:[]}};
 let chat={galleryRevision:'0',blocks:[],reportedGalleryIds:[],galleryRemoval:{sessionKey:0,begin:()=>{const g=generation;return()=>{if(g!==generation)throw new Error('Account changed');}}},
  galleryForSite:()=>{reads++;return defer?new Promise(resolve=>pending.push(resolve)):offline?Promise.reject(new Error('Queue offline')):Promise.resolve(removed||list?[]:[item]);},
  mediaUrl:async()=>{if(removed||offline)throw new Error('Removed file');return 'synthetic-signed-photo';},approveGalleryForSite:async()=>{},declineGalleryForSite:async()=>{}};
 let site={ready:true,editor:true,crewManager:false,crew:[],loadError:null,photos:list?[{id:'site',source:'gallery',mediaId:null,bucket:'chat-media',path:item.path,
  caption:'Sensitive website caption',kind:'photo',postedBy:'owner',pickedBy:'editor',pickedAt:item.createdAt,status:'live'}]:[],refresh:async()=>{
   if(offline)throw new Error('Website list offline');if(removed)site.photos=site.photos.map(p=>({...p,status:'removed'}));},remove:async()=>{},setCrew:async()=>{},upload:async()=>{}};
 const listeners={focus:new Set(),blur:new Set()};const nav={isFocused:()=>focused,addListener:(k,f)=>{listeners[k].add(f);return()=>listeners[k].delete(f);},navigate(){}};
 const root=createRoot(container());const render=()=>{
  const child=list?el(screens.WebsitePhotosScreen,{navigation:nav}):el(screens.WaitingSection,{onDone(){}});
  flushSync(()=>root.render(el(Club.Provider,{value:club},el(Chat.Provider,{value:chat},el(Site.Provider,{value:site},el(Nav.Provider,{value:nav},child))))));
 };
 render();return {render,item,reads:()=>reads,remove:(fail=false)=>{removed=true;offline=fail;chat={...chat,galleryRevision:String(Number(chat.galleryRevision)+1)};render();},
  session:()=>{generation+=2;offline=true;chat={...chat,galleryRemoval:{...chat.galleryRemoval,sessionKey:generation}};render();},
  defer:()=>{defer=true;chat={...chat,galleryRevision:'loading'};render();},release:()=>{defer=false;const old=pending;pending=[];return()=>old.forEach(r=>r([item]));},
  blur:()=>{focused=false;flushSync(()=>{for(const f of [...listeners.blur])f();});},focusRemoved:()=>{removed=true;focused=true;flushSync(()=>{for(const f of [...listeners.focus])f();});},
  end:()=>flushSync(()=>root.unmount())};
}
(async()=>{
 for(const reset of ['remove','session','blur']){const h=fixture();try{await tick();assert.equal(all('Image').length,1);assert.ok(caption());h[reset]();
  assert.equal(all('Image').length,0,`${reset} must clear the waiting image before replacement data arrives`);assert.equal(caption(),false,`${reset} must clear private caption`);
  await tick();assert.equal(all('Image').length,0);if(reset==='remove')assert.ok(h.reads()>=2,'source change must reload waiting sources');
  if(reset==='blur'){h.focusRemoved();await tick();assert.equal(caption(),false,'returning to a mounted website screen must recheck its queue');}
 }finally{h.end();await tick();}}
 {const h=fixture();try{await tick();h.defer();await tick();const release=h.release();h.remove();await tick();release();await tick();assert.equal(caption(),false,'late old queue must not restore caption');assert.equal(all('Image').length,0);}finally{h.end();await tick();}}
 for(const offline of [false,true]){const h=fixture(true);try{await tick();assert.equal(all('Image').length,1);assert.ok(caption());h.remove(offline);await tick();assert.equal(all('Image').length,0,'known-removed gallery website list card must clear its image');assert.equal(caption(),false,'known-removed gallery website list card must clear caption');}finally{h.end();await tick();}}
 console.log('Website gallery lifecycle cases passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
