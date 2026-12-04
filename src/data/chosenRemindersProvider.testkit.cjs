// Synthetic platform shell. The club source, lifetimes, guarded API and React components are real.
const { createRequire } = require('node:module');
const req = createRequire(require.resolve('./chosenRemindersProvider.testkit.cjs'));
const {Buffer} = require('node:buffer');
const React = require('react');
const { createRoot } = req('react-dom/client');
const { flushSync } = req('react-dom');
const { randomUUID } = require('node:crypto');
const el = React.createElement;
/** @param {string} name @param {unknown} value */
function substitute(name, value) {
  const id = req.resolve(name);
  req.cache[id] = /** @type {NodeJS.Module} */ ({id,filename:id,loaded:true,exports:value});
}
/** @param {string} name */
function bus(name) {
  /** @type {Map<string,Set<(...args:any[])=>void>>} */
  const listeners = new Map();
  return {
    /** @param {string} key @param {(...args:any[])=>void} fn */
    on(key,fn) { const group=listeners.get(key) ?? new Set(); listeners.set(key,group); group.add(fn); return () => {group.delete(fn);}; },
    /** @param {string} key @param {...any} args */
    emit(key,...args) { for(const fn of listeners.get(key) ?? []) fn(...args); }, name,
  };
}
const os = bus('native');
const navEvents = bus('navigation');
const native = {Platform:{OS:'web',select:/** @param {any} x */x=>x.web??x.default},
  AppState:{currentState:'active',addEventListener:/** @param {string} k @param {(...args:any[])=>void} fn */(k,fn)=>({remove:os.on(k,fn)})}};
substitute('react-native',native);
substitute('expo-crypto',{randomUUID,CryptoDigestAlgorithm:{SHA256:'sha256'}});
const win={HTMLIFrameElement:class {}};
const doc=Object.assign(new EventTarget(),{nodeType:9,defaultView:win,activeElement:null});
const container=()=>Object.assign(new EventTarget(),{nodeType:1,tagName:'DIV',namespaceURI:'http://www.w3.org/1999/xhtml',ownerDocument:doc});
Object.assign(doc,{documentElement:container()});
Object.assign(globalThis,{window:win});
const mode=req('./appMode').createAppMode({getItem:async()=>null,setItem:async()=>{},removeItem:async()=>{}},true);
let demo=false;
substitute('./reviewMode',{appMode:mode,liveDataOn:()=>!demo&&mode.liveDataOn(),demoSession:{now:()=>new Date('2026-12-04T01:00:00Z')}});
for(const name of ['./liveRideSource','./guestCharityApi','@react-native-async-storage/async-storage','./chat/demoMedia','./chat/media']) substitute(name,{bindDemoLive:()=>()=>{},DEMO_MEDIA:{}});
/** @type {Map<string,string>} */ const disk=new Map();
substitute('@react-native-async-storage/async-storage',{getItem:async (/** @type {string} */k)=>disk.get(k)??null,
  setItem:async (/** @type {string} */k,/** @type {string} */v)=>{disk.set(k,v);},removeItem:async(/** @type {string} */k)=>{disk.delete(k);}});
for(const name of ['./pushDevice','./reportPdfFile','./boardFilePick'])substitute(name,{});
substitute('./notificationsApi',{loadNotificationPrefs:async()=>null});
/** @type {() => Promise<any>} */ let loadDirectory;
substitute('./liveData',{loadClub:()=>loadDirectory()});
const endpoint={SUPABASE_URL:'https://fixture.invalid',SUPABASE_PUBLISHABLE_KEY:'test'};
substitute('./config',endpoint);
/** @typedef {{user:{id:string},access_token:string}} Session */
/** @typedef {(event:string,session:Session|null)=>void} AuthListener */
/** @type {{getSession:()=>Promise<{data:{session:Session|null},error:null}>,onAuthStateChange:(f:AuthListener)=>{data:{subscription:{unsubscribe:()=>void}}}}} */ let activeAuth;
/** @type {import('./guardedAuthStorage').GuardedAuthStorage} */ let activeStorage;
substitute('./supabase',{supabase:()=>({auth:activeAuth}),accountAuthStorage:()=>activeStorage,friendlyError:/** @param {unknown} e */e=>e});
substitute('../data/ClubStore',req('./clubContext'));
const hooks={useNavigation:()=>navigation,useIsFocused:()=>navigation.isFocused()};
substitute('@react-navigation/native',hooks);
/** @type {any[][]} */ const visits=[];
const navigation={focused:true,isFocused:()=>navigation.focused,addListener:navEvents.on,
  navigate:/** @param {...any} args */(...args)=>{visits.push(args);}};
/** @type {Map<string,any>} */ const controls=new Map();
/** @param {string} kind @param {boolean} [pass] */
function boundary(kind,pass=false) {
  return function Host(/** @type {any} */props) {
    const id=React.useId();
    React.useLayoutEffect(()=>{controls.set(id,{...props,kind});return ()=>{controls.delete(id);};});
    return pass?props.children:null;
  };
}
Object.assign(native,{View:boundary('View',true),AccessibilityInfo:{announceForAccessibility:()=>{}}});
const ui=Object.fromEntries(['Button','Notice','Small','H2','Body','SectionTitle','Choices','Toggle','ListRow'].map(k=>[k,boundary(k)]));
for(const k of ['Stack','Screen','Card','Row'])ui[k]=boundary(k,true);
substitute('../ui/primitives',ui);
const { ClubContext,useClub }=req('./clubContext');
const { LiveHomeSafeLifetime,createLiveHomeSafeLifetime }=req('./homeSafeLifetime');
const {createGuardedAuthStorage}=req('./guardedAuthStorage');
const {buildDemoData}=req('./demoData');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
/** @param {{demo?:boolean,memberId?:string,url?:string,token?:string, screen?:boolean, entry?:any,extra?:import('react').ComponentType,loadGate?:()=>Promise<void>}} [options] */
async function mount(options={}) {
  await mode.load(); await mode.endReview(); demo=!!options.demo;
  controls.clear();visits.length=0;navigation.focused=true;
  const {ChosenRemindersProvider,useChosenReminders}=req('./chosenRemindersProvider');
  const {ChosenRemindersScreen}=req('../screens/chosenReminders');
  const seed=buildDemoData(new Date('2026-12-04T01:00:00Z'));
  const owner=options.memberId??'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const member={...seed.members[0],id:owner,status:'full',approval:'approved',postingRulesAcceptedOn:'2026-12-01'};
  const club={mode:'live',isDemo:false,me:member,data:{...seed,members:[member]},loading:false,level:'member',needsApplication:false,loadError:null,
    refreshError:/** @type {string|null} */(null),savedAt:/** @type {string|null} */(null)};
  const storage=createGuardedAuthStorage({getItem:()=>null,setItem:()=>{},removeItem:()=>{}},'auth');
  activeStorage=storage;
  const sessionId=randomUUID();
  const token=options.token??'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({sub:owner,session_id:sessionId})).toString('base64url')+'.eA';
  const session={user:{id:owner},access_token:token};
  /** @type {Session|null} */ let currentSession=session;
  /** @type {Set<AuthListener>} */ const listeners=new Set();
  activeAuth={getSession:async()=>({data:{session:currentSession},error:null}),onAuthStateChange:f=>{
    listeners.add(f);return {data:{subscription:{unsubscribe:()=>{listeners.delete(f);}}}};}};
  /** @param {string|null} id */
  const authEvent=id=>{
    currentSession=id?{user:{id},access_token:'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({sub:id,session_id:randomUUID()})).toString('base64url')+'.eA'}:null;
    for(const fn of listeners)fn(id?'SIGNED_IN':'SIGNED_OUT',currentSession);
  };
  if(options.loadGate) {
    disk.set('club.cache.v1',JSON.stringify({userId:owner,savedAt:new Date().toISOString(),data:club.data}));
    loadDirectory=async()=>{const id=currentSession?.user.id;await options.loadGate?.();return {...club.data,members:id?[{...member,id}]:[]};};
  }
  endpoint.SUPABASE_URL=options.url??'https://fixture.invalid';
  const life=createLiveHomeSafeLifetime(storage.sessionIdentity);
  storage.observeAuthSession(session);life.publishDirectory([member],owner);life.session(owner);
  const stop=life.connectSessionIdentity();
  const root=createRoot(container());
  let screen=options.screen??true, entry='entry' in options?options.entry:{entry:'direct'};
  /** @type {import('./chosenRemindersContext').ReminderSource} */ let feature;
  /** @type {import('./clubContext').ClubContextValue} */ let actualClub;
  /** @type {ReturnType<typeof import('./chosenRemindersDemo').createChosenRemindersDemo>} */ let demoStore;
  const {ChosenRemindersDemoContext:storeContext,ChosenLiveDirectory,createChosenLiveDirectory}=req('./chosenRemindersContext');
  const directory=createChosenLiveDirectory();
  directory.begin(storage.sessionIdentity.capture(owner))(member);
  function Probe(){
    feature=useChosenReminders();actualClub=useClub();demoStore=/** @type {typeof demoStore} */ (React.useContext(storeContext));
    return el(React.Fragment,null,options.extra?el(options.extra):null,screen?el(ChosenRemindersScreen,{route:{key:'chosen',params:entry},navigation}):null);
  }
  function render(){
    flushSync(()=>{
      const child=el(ChosenRemindersProvider,null,el(Probe));
      const ClubProvider = demo ? req('./DemoClubProvider').DemoClubProvider : options.loadGate ? req('./LiveClubProvider').LiveClubProvider : null;
      root.render(ClubProvider?el(req('./lending/LendingHub').LendingHubProvider,null,el(req('./lostPropertyHub').LostPropertyHubProvider,null,el(ClubProvider,null,child))):
        el(ClubContext.Provider,{value:{...club}},el(LiveHomeSafeLifetime.Provider,{value:life},el(ChosenLiveDirectory.Provider,{value:directory},child))));
    });
  }
  render();
  const flush=async()=>{await settle();render();await settle();render();};
  return {render,flush,authEvent,accept:()=>directory.begin(storage.sessionIdentity.capture(owner))(member),
    club:()=>actualClub,feature:()=>feature,store:()=>demoStore,life,storage,member,session,liveClub:club,
    route:/** @param {any} next */next=>{entry=next;render();},
    show:/** @param {boolean} value */value=>{screen=value;render();},
    select:/** @param {string} id */id=>flushSync(()=>actualClub.signInAs(id)),
    end:()=>{flushSync(()=>root.unmount());stop();},};
}
module.exports={mount,req,el,flushSync,createRoot,container,substitute,bus,os,navEvents,navigation,native,visits,controls,mode,boundary,settle};
