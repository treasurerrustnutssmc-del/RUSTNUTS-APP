const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const req=require('node:module').createRequire(path.join(process.cwd(),'package.json'));
const React=req('react'),{createRoot}=req('react-dom/client'),{flushSync}=req('react-dom'),ts=req('typescript');
const el=React.createElement,win={HTMLIFrameElement:class{}};
const doc=Object.assign(new EventTarget(),{nodeType:9,defaultView:win,activeElement:null});
const container=()=>Object.assign(new EventTarget(),{ownerDocument:doc,nodeType:1,tagName:'DIV',namespaceURI:'http://www.w3.org/1999/xhtml'});
Object.assign(doc,{documentElement:container()});globalThis.window=win;
const Chat=React.createContext(null),Club=React.createContext(null),Nav=React.createContext(null),rendered=new Map();
const pass=({children})=>children;
const edge=kind=>function Boundary(props){const id=React.useId();React.useLayoutEffect(()=>{rendered.set(id,{...props,kind});return()=>rendered.delete(id);});return null;};
function evaluate(file,deps){const m={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;new Function('require','exports','module',code)(name=>name in deps?deps[name]:req(name),m.exports,m);return m.exports;}
const focus=evaluate(path.join(process.cwd(),'node_modules/@react-navigation/core/src/useFocusEffect.tsx'),{'./useNavigation':{useNavigation:()=>React.useContext(Nav)}});
const ui={Screen:pass,Card:pass,Body:edge('Body'),Small:edge('Small'),Notice:edge('Notice'),Button:edge('Button'),ConfirmButton:edge('Confirm'),Field:edge('Field')};
let social={};
const shared={'react-native':{View:pass,Text:edge('Text'),StyleSheet:{create:x=>x},AppState:{addEventListener:()=>({remove(){}})}},'@react-navigation/native':focus,
 '../data/ClubStore':{useClub:()=>React.useContext(Club)},'../data/chat/ChatProvider':{useChat:()=>React.useContext(Chat)},'./primitives':ui,'../ui/primitives':ui,
 '../domain/chat':req(path.join(process.cwd(),'src/domain/chat.ts')),'../domain/dates':{formatAuDate:x=>x},'../domain/rides':{melbourneDate:x=>x},
 '../theme':{colors:{},type:{},space:{}},'expo-image':{Image:edge('Image')},'expo-video':{},'../data/social/SocialProvider':{useSocial:()=>social}};
const goodSource={items:[{id:'gallery',kind:'photo',authorId:'owner',gallery:{caption:'Current'},path:'a.jpg'}],loading:false,error:null,guard(){},retry(){}};
shared['../ui/useGalleryCurrentMedia']={useGalleryCurrentMedia:()=>goodSource,useGallerySourceScope:()=>React.useContext(Club).me.id};
shared['./useGalleryCurrentMedia']=shared['../ui/useGalleryCurrentMedia'];
shared['../ui/GalleryRemovalBox']=evaluate(path.join(process.cwd(),'src/ui/GalleryRemovalBox.tsx'),shared);
const screens=evaluate(path.join(process.cwd(),'src/screens/galleryRemoval.tsx'),shared);
const {createGalleryRemovalRegistry}=req(path.join(process.cwd(),'src/data/galleryRemovalState.ts'));
const {GalleryRemovalRequestError}=req(path.join(process.cwd(),'src/data/galleryRemovalApi.ts'));
const tick=async()=>{for(let i=0;i<4;i++){await new Promise(r=>setImmediate(r));flushSync(()=>{});}};
const all=kind=>[...rendered.values()].filter(r=>r.kind===kind),button=label=>all('Button').find(r=>r.label===label);
(async()=>{
 let tries=[],fail=true;const receipt={id:'request',targetId:'gallery',reason:'Reason',createdAt:'2026-12-03T00:00:00Z',resolvedAt:null,outcome:null};
 const registry=createGalleryRemovalRegistry(()=>({begin:()=>()=>{},request:async input=>{tries.push(input);if(fail)throw new GalleryRemovalRequestError('No reply','uncertain');return receipt;}}),()=> 'one-key');
 let mine=async()=>{throw new Error('History offline')};
 const api={sessionKey:0,begin:()=>()=>{},open:id=>registry.open('reader',id),resume:()=>registry.resume('reader'),mine:(...args)=>mine(...args)};
 const chat={galleryRemoval:api,lookupMedia:async()=>goodSource.items[0],mediaUrl:async()=> 'synthetic-media'};
 const club={mode:'demo',me:{id:'reader',approval:'approved',status:'full'},data:{positions:[]}};
 const listeners={focus:new Set(),blur:new Set()};let backs=0;const nav={isFocused:()=>true,addListener:(k,f)=>{listeners[k].add(f);return()=>listeners[k].delete(f)},navigate(){},goBack(){backs++}};
 const root=createRoot(container());
 const render=screen=>flushSync(()=>root.render(el(Club.Provider,{value:club},el(Chat.Provider,{value:chat},el(Nav.Provider,{value:nav},el(screen,{navigation:nav,route:{params:{galleryId:'gallery'}}}))))));
 try{
  render(screens.RequestGalleryRemovalScreen);await tick();
  assert.ok(button('Send request'));all('Field')[0].onChangeText('Reason');await tick();
  const retiredSend=button('Send request').onPress;api.sessionKey+=2;render(screens.RequestGalleryRemovalScreen);
  assert.equal(all('Field').length,0,'session-only reset clears the form before its new adapter opens');
  await retiredSend();assert.equal(tries.length,0,'retired form callback cannot submit');await tick();
  await button('Send request').onPress();await tick();assert.equal(tries.length,1);assert.ok(button('Check or retry this request'));
  const staleRetry=button('Check or retry this request').onPress;
  for(const f of [...listeners.blur])f();for(const f of [...listeners.focus])f();await tick();
  await staleRetry();await tick();assert.equal(tries.length,1,'a retained retry callback cannot revive after leaving and returning');
  fail=false;await button('Check or retry this request').onPress();await tick();assert.equal(tries.length,2);assert.deepEqual(tries[1],tries[0]);
  assert.ok(all('Notice').some(n=>String(n.children).includes('Request sent')));assert.ok(button('View my requests'));
  render(screens.MyGalleryRemovalRequestsScreen);await tick();assert.ok(button('Retry'));assert.ok(!all('Notice').some(n=>String(n.children).includes('haven’t requested')));
  mine=async()=>({items:[],nextCursor:null});await button('Retry').onPress();await tick();assert.ok(all('Notice').some(n=>String(n.children).includes('haven’t requested')));
  mine=async cursor=>({items:[{...receipt,id:cursor?'older':'newer',outcome:cursor?'removed':null}],nextCursor:cursor?null:{createdAt:receipt.createdAt,id:'newer'}});
  for(const f of [...listeners.blur])f();for(const f of [...listeners.focus])f();await tick();
  assert.ok(button('Older requests'));await button('Older requests').onPress();await tick();assert.equal(all('Body').filter(n=>n.children==='Reason').length,2);
  let oldHistory;mine=()=>new Promise(resolve=>{oldHistory=resolve});for(const f of [...listeners.blur])f();for(const f of [...listeners.focus])f();await tick();
  const releaseOld=oldHistory;mine=async()=>({items:[],nextCursor:null});api.sessionKey+=2;render(screens.MyGalleryRemovalRequestsScreen);
  assert.equal(all('Body').length,0,'session-only reset clears own reasons immediately');
  releaseOld({items:[receipt],nextCursor:null});await tick();assert.equal(all('Body').length,0,'old-session history cannot return after A signs in again');
  let finish;social={resolveContentReport:()=>new Promise(resolve=>{finish=resolve})};render(screens.ReviewGalleryRemovalScreen);await tick();
  const decision=button('Leave it up').onPress();for(const f of [...listeners.blur])f();finish();await decision;await tick();
  assert.equal(backs,0,'a late review decision cannot navigate after the screen blurs');
  api.sessionKey+=2;render(screens.ReviewGalleryRemovalScreen);await tick();
  const oldSessionDecision=button('Leave it up').onPress();api.sessionKey+=2;render(screens.ReviewGalleryRemovalScreen);
  finish();await oldSessionDecision;await tick();assert.equal(backs,0,'a late review decision cannot navigate after a session-only reset');
 }finally{flushSync(()=>root.unmount());}
 console.log('Gallery removal screen cases passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
