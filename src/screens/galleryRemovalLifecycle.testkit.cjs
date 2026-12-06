const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const req=require('node:module').createRequire(path.join(process.cwd(),'package.json'));
const React=req('react'),{createRoot}=req('react-dom/client'),{flushSync}=req('react-dom'),ts=req('typescript');
const el=React.createElement,win={HTMLIFrameElement:class{}};
const doc=Object.assign(new EventTarget(),{nodeType:9,defaultView:win,activeElement:null});
const container=()=>Object.assign(new EventTarget(),{ownerDocument:doc,nodeType:1,tagName:'DIV',namespaceURI:'http://www.w3.org/1999/xhtml'});
Object.assign(doc,{documentElement:container()});globalThis.window=win;
const Club=React.createContext(null),Chat=React.createContext(null),Nav=React.createContext(null),rendered=new Map(),appEvents=new Set();
const pass=({children})=>children;
const edge=kind=>function Boundary(props){const id=React.useId();React.useLayoutEffect(()=>{rendered.set(id,{...props,kind});return()=>rendered.delete(id);});return null;};
function evaluate(file,deps){const m={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;new Function('require','exports','module',code)(name=>name in deps?deps[name]:req(name),m.exports,m);return m.exports;}
const focus=evaluate(path.join(process.cwd(),'node_modules/@react-navigation/core/src/useFocusEffect.tsx'),{'./useNavigation':{useNavigation:()=>React.useContext(Nav)}});
const native={View:pass,Text:edge('Text'),Pressable:edge('Pressable'),KeyboardAvoidingView:pass,ActivityIndicator:edge('Loading'),
 FlatList:p=>el(React.Fragment,null,p.ListHeaderComponent,p.data.map((item,index)=>el(React.Fragment,{key:p.keyExtractor(item)},p.renderItem({item,index}))),p.ListFooterComponent),
 StyleSheet:{create:x=>x},Platform:{OS:'web'},useWindowDimensions:()=>({width:390,height:844}),
 AppState:{currentState:'active',addEventListener:(_,fn)=>{appEvents.add(fn);return{remove:()=>appEvents.delete(fn)}}}};
const shared={'react-native':native,'@react-navigation/native':focus,'../data/ClubStore':{useClub:()=>React.useContext(Club)},'../data/chat/ChatProvider':{useChat:()=>React.useContext(Chat)}};
const ui={Screen:pass,Row:pass,Card:pass,Small:edge('Small'),Body:edge('Body'),Button:edge('Button'),ConfirmButton:edge('Confirm'),Notice:edge('Notice'),Ionicons:()=>null,ListRow:edge('ListRow'),Choices:edge('Choices')};
const deps={...shared,'../data/galleryYears':{},'../data/social/SocialProvider':{},'../ui/useArchiveSession':{},'../ui/GalleryResultCount':{GalleryResultCount:edge('Count')},'expo-image':{Image:edge('Image')},'expo-video':{useVideoPlayer:()=>React.useMemo(()=>({pause(){}}),[]),VideoView:edge('Video')},
 '@react-navigation/elements':{useHeaderHeight:()=>50},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:0,bottom:0})},
 '../data/galleryRefresh':req(path.join(process.cwd(),'src/data/galleryRefresh.ts')),'../data/galleryList':req(path.join(process.cwd(),'src/data/galleryList.ts')),
 '../data/chat/photoCursor':req(path.join(process.cwd(),'src/data/chat/photoCursor.ts')),'../domain/gallerySearch':req(path.join(process.cwd(),'src/domain/gallerySearch.ts')),
 '../domain/afterRide':{},'../domain/dates':{formatAuDate:x=>x},'../domain/gallery':{canAddToGallery:()=>true,removeProblem:()=> 'Only the owner'},
 '../domain/galleryRemoval':req(path.join(process.cwd(),'src/domain/galleryRemoval.ts')),'../domain/rideLabels':{},'../domain/profile':{displayName:x=>x.id},'../domain/rides':{melbourneDate:x=>x},
 '../theme':{colors:{},fonts:{},space:{lg:20,xxl:48},type:{},rideColors:{},MAX_CONTENT_WIDTH:640},'../data/saveMedia':{},'../data/sitePhotos':{useSitePhotos:()=>({crew:[]})},
 '../ui/ChatBits':{useMediaSource:p=>p,asImage:p=>p,MediaTile:edge('Tile')},'../ui/ZoomablePhoto':{ZoomablePhoto:pass},'../ui/GallerySearchForm':{},'../ui/primitives':ui,'./sitePhotos':{},
 '../domain/memberBookmarks':{mediaBookmarkRef:i=>({kind:i.gallery?'gallery_media':'chat_media',targetId:i.id})},'../ui/SaveItemButton':{SaveItemButton:edge('Save')},'../ui/useSavedContent':{}};
const hookFile=path.join(process.cwd(),'src/ui/useGalleryCurrentMedia.ts');
if(fs.existsSync(hookFile))deps['../ui/useGalleryCurrentMedia']=evaluate(hookFile,shared);
const photos=evaluate(path.join(process.cwd(),'src/screens/photos.tsx'),deps);
const tick=async()=>{for(let i=0;i<4;i++){await new Promise(r=>setImmediate(r));flushSync(()=>{});}};
const get=kind=>[...rendered.values()].filter(r=>r.kind===kind);
function fixture(signError=false,currentMedia){const reads=[];let focused=true,opened=true;const listeners={focus:new Set(),blur:new Set()};
 const navigation={isFocused:()=>focused,addListener:(k,f)=>{listeners[k].add(f);return()=>listeners[k].delete(f)},navigate(){},goBack(){},setOptions(){}};
 let club={mode:'demo',me:{id:'reader',approval:'approved',status:'full'},data:{members:[],positions:[]}};
 const item={id:'photo',messageId:'photo',kind:'video',path:'gallery/owner/original.mp4',posterPath:null,width:10,height:10,position:0,durationMs:10,authorId:'owner',createdAt:'2026-12-03T00:00:00Z',gallery:currentMedia?.kind==='chat_media'?null:{rideId:null,caption:'route copy'}};
 let pending=[],generation=0;
 let chat={ready:true,blocks:[],reportedMessageIds:[],reportedGalleryIds:[],galleryRevision:'0',list:[],mediaUrl:async()=>{if(signError)throw new Error('Media offline');return 'synthetic-signed-media'},lookupMedia:ref=>{reads.push(ref);return new Promise(resolve=>pending.push(resolve));},galleryRemoval:{sessionKey:0,begin:()=>{const g=generation;return()=>{if(g!==generation)throw new Error('account changed')}}}};
 const root=createRoot(container());const render=()=>flushSync(()=>root.render(el(Club.Provider,{value:club},el(Chat.Provider,{value:chat},el(Nav.Provider,{value:navigation},opened?el(photos.MediaViewerScreen,{navigation,route:{params:currentMedia?{currentMedia}:{items:[item],index:0}}}):null)))));
 render();return {render,item,reads,release:()=>{const old=pending;pending=[];return()=>old.forEach(r=>r(item));},resolve:(response=item)=>{const all=pending;pending=[];all.forEach(r=>r(response));},hide:()=>{generation++;chat={...chat,reportedGalleryIds:['photo'],galleryRevision:'1'};render();},
 blur:()=>{focused=false;flushSync(()=>{for(const f of [...listeners.blur])f();});},background:()=>flushSync(()=>{for(const f of [...appEvents])f('background');}),
 cycle:()=>{for(const id of ['other','reader']){generation++;club={...club,me:{...club.me,id}};render();}},session:()=>{generation+=2;chat={...chat,galleryRemoval:{...chat.galleryRemoval,sessionKey:generation}};render();},unmount:()=>{opened=false;render()},end:()=>flushSync(()=>root.unmount())};}
(async()=>{
 for(const reset of ['hide','blur','background','cycle','session','unmount']){const h=fixture();try{
  await tick();assert.equal(get('Video').length,0,'route copy must not mount media before current-source lookup');
  h.resolve();await tick();assert.equal(get('Video').length,1,'current source may mount video');
  h[reset]();await tick();assert.equal(get('Video').length,0,`${reset} must unmount video`);
 }finally{h.end();await tick();}}
 for(const reset of ['blur','cycle','session','unmount']){const h=fixture();try{await tick();const release=h.release();h[reset]();release();await tick();assert.equal(get('Video').length,0,`late source after ${reset}`);}finally{h.end();await tick();}}
 {const h=fixture(true);try{await tick();h.resolve();await tick();assert.ok(get('Notice').some(n=>n.children==='Media offline'),'signing failure must display a recoverable error');assert.ok(get('Button').some(b=>b.label==='Retry'));}finally{h.end();await tick();}}
 for (const kind of ['gallery_media','chat_media']) {
   const ref={kind,targetId:'photo'}, h=fixture(false,ref);
   try {
     await tick();assert.deepEqual(h.reads,[ref]);assert.equal(get('Video').length,0);
     h.resolve();await tick();assert.equal(get('Video').length,1);
     h.hide();await tick();assert.equal(get('Video').length,0);
     h.resolve(null);await tick();assert.equal(get('Video').length,0,'a refused exact ref never mounts a retained copy');
   } finally {h.end();await tick();}
 }
 console.log('Gallery viewer lifecycle cases passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
