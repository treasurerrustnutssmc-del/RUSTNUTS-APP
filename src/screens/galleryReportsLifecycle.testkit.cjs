const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const req=require('node:module').createRequire(path.join(process.cwd(),'package.json'));
const React=req('react'),{createRoot}=req('react-dom/client'),{flushSync}=req('react-dom'),ts=req('typescript');
const el=React.createElement,win={HTMLIFrameElement:class{}};
const doc=Object.assign(new EventTarget(),{nodeType:9,defaultView:win,activeElement:null});
const container=()=>Object.assign(new EventTarget(),{ownerDocument:doc,nodeType:1,tagName:'DIV',namespaceURI:'http://www.w3.org/1999/xhtml'});
Object.assign(doc,{documentElement:container()});globalThis.window=win;
const Nav=React.createContext(null),rendered=new Map(),pass=({children})=>children;
const edge=kind=>function Boundary(props){const id=React.useId();React.useLayoutEffect(()=>{rendered.set(id,{...props,kind});return()=>rendered.delete(id);});return null;};
function evaluate(file,deps){const m={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;new Function('require','exports','module',code)(name=>name in deps?deps[name]:req(name),m.exports,m);return m.exports;}
const focus=evaluate(path.join(process.cwd(),'node_modules/@react-navigation/core/src/useFocusEffect.tsx'),{'./useNavigation':{useNavigation:()=>React.useContext(Nav)}});
const file=path.join(process.cwd(),'src/screens/chat.tsx'),deps={};
for(const match of fs.readFileSync(file,'utf8').matchAll(/from '([^']+)'/g))if(match[1].startsWith('.'))deps[match[1]]={};
let fail=true,revision=0;const navigations=[];
const report={id:'report',kind:'gallery_media',targetId:'gallery',authorId:null,reporterId:'reader',snapshot:'Photo · Club life',reason:'Please review',createdAt:'2026-12-03T00:00:00Z',resolvedAt:null,resolvedBy:null,outcome:null};
const chat={reports:async()=>[],conversation:()=>null,list:[],galleryRemoval:{sessionKey:0,begin:()=>{const r=revision;return()=>{if(r!==revision)throw new Error('account changed')}}}};
const social={
  knowledgeShelf:{get revision(){return revision;}},
  async contentReportQueue(){return {ordinary:await this.contentReports(),knowledge:{status:'ready',rows:[]}};},
  contentReports:async()=>{if(fail)throw new Error('Content queue offline');return [report]},
  buildUpdates:[],nominations:[],resolveContentReport:async()=>{},
};
Object.assign(deps,{'react-native':{View:pass,Text:edge('Text'),StyleSheet:{create:x=>x},Platform:{OS:'web'}},'@react-navigation/native':focus,'react-native-safe-area-context':{},
 '../data/ClubStore':{useClub:()=>({me:{id:'board',approval:'approved',status:'full'},mode:'demo',data:{members:[],positions:[]}})},'../data/chat/ChatProvider':{useChat:()=>chat},'../data/social/SocialProvider':{useSocial:()=>social},
 '../domain/reports':req(path.join(process.cwd(),'src/domain/reports.ts')),'../domain/contrast':{pickReadable:()=>''},'../domain/dates':{formatAuDate:x=>x},'../domain/rides':{melbourneDate:x=>x},'../domain/chatMemberIdentity':{chatMemberName:m=>m.fullName},
 '../theme':{colors:{},fonts:{},space:{},radius:{},type:{}},'../ui/primitives':{Screen:pass,Card:pass,Row:pass,Stack:pass,Small:edge('Small'),Body:edge('Body'),Notice:edge('Notice'),Button:edge('Button'),ConfirmButton:edge('Confirm')}});
const source=evaluate(file,deps);const tick=async()=>{await new Promise(r=>setImmediate(r));flushSync(()=>{});await new Promise(r=>setImmediate(r));};
const all=k=>[...rendered.values()].filter(r=>r.kind===k);
(async()=>{const listeners={focus:new Set(),blur:new Set()},nav={isFocused:()=>true,addListener:(k,f)=>{listeners[k].add(f);return()=>listeners[k].delete(f)},navigate:(...a)=>navigations.push(a)};const root=createRoot(container());try{
 flushSync(()=>root.render(el(Nav.Provider,{value:nav},el(source.ChatReportsScreen,{navigation:nav}))));await tick();
 assert.ok(all('Notice').some(n=>n.children==='Content queue offline'),'content failure must remain visible');assert.ok(!all('Notice').some(n=>n.title==='All clear'));
 const retry=all('Button').find(b=>b.label==='Retry');assert.ok(retry);fail=false;await retry.onPress();await tick();
 const open=all('Button').find(b=>b.label==='View item');assert.ok(open);open.onPress();assert.deepEqual(navigations,[['ReviewGalleryRemoval',{reportId:'report'}]]);
 assert.ok(all('Small').some(s=>String(s.children).includes('Former member')));
 let release;social.contentReports=()=>new Promise(resolve=>{release=resolve});revision+=2;chat.galleryRemoval.sessionKey=revision;
 flushSync(()=>root.render(el(Nav.Provider,{value:nav},el(source.ChatReportsScreen,{navigation:nav}))));
 assert.equal(all('Body').some(n=>n.children==='Please review'),false,'session-only reset clears report reasons immediately');
 await tick();release([]);await tick();assert.equal(all('Button').some(b=>b.label==='View item'),false);
 }finally{flushSync(()=>root.unmount());}console.log('Gallery Reports lifecycle cases passed');})().catch(e=>{console.error(e);process.exitCode=1;});
