// ReactDOM and the installed navigation focus hook run the actual Photos module.
// Host/media components are inert boundaries; this tests callbacks, not list rendering speed.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const req=require('node:module').createRequire(path.join(process.cwd(),'package.json'));
const React=req('react'),{createRoot}=req('react-dom/client'),{flushSync}=req('react-dom'),ts=req('typescript');
const el=React.createElement,windowStub={HTMLIFrameElement:class{}};
const doc=Object.assign(new EventTarget(),{nodeType:9,defaultView:windowStub,activeElement:null});
const container=()=>Object.assign(new EventTarget(),{ownerDocument:doc,nodeType:1,tagName:'DIV',namespaceURI:'http://www.w3.org/1999/xhtml'});
Object.assign(doc,{documentElement:container()});globalThis.window=windowStub;
const Club=React.createContext(null),Chat=React.createContext(null),Nav=React.createContext(null),rendered=new Map();
const pass=({children})=>children;
function edge(kind){return function Boundary(props){const id=React.useId();React.useLayoutEffect(()=>{rendered.set(id,{...props,kind});return()=>rendered.delete(id);});return null;};}
function evaluate(file,dependencies){
 const module={exports:{}};
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 new Function('require','exports','module',code)(name=>name in dependencies?dependencies[name]:req(name),module.exports,module);
 return module.exports;
}
const hook=evaluate(path.join(process.cwd(),'node_modules/@react-navigation/core/src/useFocusEffect.tsx'),{'./useNavigation':{useNavigation:()=>React.useContext(Nav)}});
const native={View:pass,KeyboardAvoidingView:pass,FlatList:props=>el(React.Fragment,null,props.ListHeaderComponent,props.data.map((item,index)=>el(React.Fragment,{key:props.keyExtractor(item)},props.renderItem({item,index}))),props.ListFooterComponent),StyleSheet:{create:x=>x},Platform:{OS:'web'},useWindowDimensions:()=>({width:390,height:844}),RefreshControl:edge('Refresh'),ActivityIndicator:()=>null,Text:()=>null,Pressable:edge('Pressable')};
const yearCapture={serial:1,current:()=>true,session:{guard(){}},signal:new AbortController().signal};
const yearItem=id=>({id,kind:'photo',gallery:{caption:id},authorId:'a',createdAt:'2026-12-03T00:00:00Z'});
const source=evaluate(path.join(process.cwd(),'src/screens/photos.tsx'),{
 '../data/galleryYears':{loadGalleryYears:async()=>new Map([['2026',[yearItem('new')]],['2019',[yearItem('old')]]])},
 '../data/social/SocialProvider':{useSocial:()=>({history:[],historyRead:{phase:'ready'}})},
 '../ui/useArchiveSession':{useArchiveSession:()=>({capture:yearCapture})},'../ui/GalleryResultCount':{GalleryResultCount:()=>null},
 'react-native':native,'expo-image':{},'expo-video':{},'@react-navigation/native':hook,'@react-navigation/elements':{useHeaderHeight:()=>50},
 'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:0,bottom:0})},'../data/ClubStore':{useClub:()=>React.useContext(Club)},'../data/chat/ChatProvider':{useChat:()=>React.useContext(Chat)},
 '../data/galleryList':req(path.join(process.cwd(),'src/data/galleryList.ts')),'../data/galleryRefresh':req(path.join(process.cwd(),'src/data/galleryRefresh.ts')),
 '../data/chat/photoCursor':req(path.join(process.cwd(),'src/data/chat/photoCursor.ts')),'../domain/gallerySearch':req(path.join(process.cwd(),'src/domain/gallerySearch.ts')),
 '../domain/afterRide':{canOpenAfterRide:()=>false},'../domain/dates':{formatAuDate:x=>x},'../domain/gallery':{canAddToGallery:()=>false},'../domain/rideLabels':{},'../domain/profile':{displayName:x=>x.id},'../domain/rides':{melbourneDate:x=>x},
 '../theme':{colors:{},fonts:{},MAX_CONTENT_WIDTH:640,space:{lg:20,xxl:48},type:{},rideColors:{}},'../data/saveMedia':{},'../data/sitePhotos':{},'../ui/ChatBits':{MediaTile:edge('MediaTile')},'../ui/ZoomablePhoto':{},
 '../ui/GallerySearchForm':{GallerySearchForm:edge('Search')},'../ui/primitives':{Button:edge('Button'),Card:pass,Choices:edge('Choices'),Screen:pass,Small:()=>null,Notice:edge('Notice')},'./sitePhotos':{WebsitePhotosRow:()=>null},'../domain/memberBookmarks':{mediaBookmarkRef:item=>({kind:'gallery_media',targetId:item.id})},'../ui/SaveItemButton':{},'../ui/useSavedContent':{},
 '../ui/useGalleryCurrentMedia':{},
});
const tick=async()=>{await new Promise(resolve=>setImmediate(resolve));flushSync(()=>{});await new Promise(resolve=>setImmediate(resolve));};
function fixture(existingChat,year=false){
 let focused=true,opened=true;const listeners={focus:new Set(),blur:new Set()},navigations=[],calls=[];
 const navigation={isFocused:()=>focused,addListener:(event,fn)=>{listeners[event].add(fn);return()=>listeners[event].delete(fn);},navigate:(...args)=>navigations.push(args),setOptions:()=>{}};
 const photo={id:'photo-a',gallery:{caption:'a'},kind:'photo',authorId:'a',createdAt:'2026-12-03T00:00:00Z'};
 let club={mode:'demo',me:{id:'a',approval:'approved',status:'full',chapterId:'west'},data:{positions:[],members:[]},today:'2026-12-03'};
 let resolveRideChat,rejectRideChat;
 const chat={ready:true,blocks:[],reportedMessageIds:[],galleryRemoval:{sessionKey:0},list:[],rideWall:async()=>({ride:{id:'ride-a',title:'ride-a',startsAt:'2026-12-01T00:00:00Z'},chatId:existingChat?'existing-chat':null,media:[photo]}),rideChat:id=>{calls.push(id);return new Promise((resolve,reject)=>{resolveRideChat=resolve;rejectRideChat=reject;});}};
 const root=createRoot(container());
 const render=()=>flushSync(()=>root.render(el(Club.Provider,{value:club},el(Chat.Provider,{value:chat},el(Nav.Provider,{value:navigation},opened?el(year?source.PhotosScreen:source.RideWallScreen,{navigation,route:year?{key:'years',params:{browse:'year'}}:{params:{rideId:'ride-a'}}}):null)))));
 render();
 return {navigations,calls,get:(kind,label)=>[...rendered.values()].find(c=>c.kind===kind&&(!label||c.label===label)),
  blur:()=>{focused=false;flushSync(()=>{for(const f of [...listeners.blur])f();});},
  ownerCycle:()=>{for(const id of ['b','a']){club={...club,me:{...club.me,id}};render();}},
  session:()=>{chat.galleryRemoval={sessionKey:2};render();},
  approval:()=>{club={...club,me:{...club.me,approval:'suspended'}};render();},
  unmount:()=>{opened=false;render();},resolve:()=>resolveRideChat('created-chat'),reject:()=>rejectRideChat(new Error('late request failure')),end:()=>flushSync(()=>root.unmount()),
 };
}
(async()=>{
 {
  const f=fixture(true,true);
  try{
   await tick();
   const pickerId=()=>[...rendered].find(([,control])=>control.kind==='Choices')[0];
   const id=pickerId(), oldTap=f.get('MediaTile').onPress;
   oldTap();assert.equal(f.navigations[0][1].currentMedia.targetId,'new');
   flushSync(()=>f.get('Choices').onChange('2019'));
   assert.equal(pickerId(),id,'changing the year must keep the focused picker mounted');
   oldTap();assert.equal(f.navigations.length,1,'old tile cannot open after changing year');
   f.get('MediaTile').onPress();assert.equal(f.navigations[1][1].currentMedia.targetId,'old');
  }finally{f.end();await tick();}
 }
 for(const existing of [false,true])for(const reset of ['blur','ownerCycle','session','approval','unmount']){
  const f=fixture(existing);
  try{
   await tick();const retainedTile=f.get('MediaTile').onPress,retainedChat=f.get('Button','Ride chat').onPress;
   f[reset]();await tick();retainedTile();retainedChat();await tick();
   assert.equal(f.calls.length,0,`retained ${existing?'existing':'new'} chat callback must not call the provider after ${reset}`);
   assert.equal(f.navigations.length,0,`retained callbacks must not navigate after ${reset}`);
  }finally{f.end();await tick();}
 }
 for(const reset of ['blur','ownerCycle','session','approval','unmount'])for(const outcome of ['resolve','reject']){
  const f=fixture(false);
  try{await tick();f.get('Button','Ride chat').onPress();assert.equal(f.calls.length,1);f[reset]();f[outcome]();await tick();assert.equal(f.navigations.length,0);assert.ok(![...rendered.values()].some(c=>c.kind==='Notice'&&c.children==='late request failure'));}
  finally{f.end();await tick();}
 }
 for(const existing of [false,true]){
  const f=fixture(existing);
  try{await tick();f.get('Button','Ride chat').onPress();if(!existing)f.resolve();await tick();assert.deepEqual(f.navigations,[['Chat',{chatId:existing?'existing-chat':'created-chat'}]]);}
  finally{f.end();await tick();}
 }
 console.log('RideWall lifecycle cases passed: 10 retained callbacks, 10 pending outcomes, 2 current actions.');
})().catch(error=>{console.error(error);process.exitCode=1;});
