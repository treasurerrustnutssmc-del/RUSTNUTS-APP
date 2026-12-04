// Mounted React Navigation with real route declarations, providers, readers and controls.
// Only native presentation/SDK hosts and the disposable transport are simulated.
const assert = require('node:assert/strict');
const {Buffer} = require('node:buffer');
const path = require('node:path');
const Module = require('node:module');
const React = require('react');
const {createElement: el} = React;
const {createRequire} = Module;
const root = process.cwd();
const pkg = createRequire(path.join(root, 'package.json'));
const fixture = pkg('./supabase/tests/knowledge_shelf_cases.json').document_result_display;
const h = pkg('./src/data/chosenRemindersProvider.testkit.cjs');
const core = pkg('@react-navigation/core');
const routers = pkg('@react-navigation/routers');
const screens = new Map(), nodes = new Map();
const Parent = React.createContext(null);
let routeName, stackNavigation, snapshot, initial, width = 390, sheetOpen, phoneOpen, assign;
const safeArea = {top:0,bottom:0,left:0,right:0};
const safeContext = React.createContext(safeArea);
let page,documentEvents;
const fixedInstant=new Date('2026-12-04T01:00:00Z');h.req('./reviewMode').demoSession.now=()=>fixedInstant;
function resetPage(){
page=new EventTarget();documentEvents=new EventTarget();
// Each real scoped SDK client installs Phoenix lifecycle listeners on the synthetic page.
require('node:events').setMaxListeners(128,page,documentEvents);
Object.assign(window, {addEventListener:page.addEventListener.bind(page), removeEventListener:page.removeEventListener.bind(page),
  location:{assign:url=>assign(url)},innerWidth:390});
global.document = Object.assign(documentEvents,{visibilityState:'visible',hasFocus:()=>true});
}
resetPage();
global.requestAnimationFrame = fn=>setTimeout(fn,0);
global.cancelAnimationFrame = clearTimeout;
function host(kind) {
  return function PlatformHost(props) {
    const id=React.useId(), parent=React.useContext(Parent);
    React.useLayoutEffect(()=>{nodes.set(id,{id,parent,kind,props});return ()=>{nodes.delete(id);};});
    const children=React.Children.toArray(props.children).filter(React.isValidElement);
    return el(Parent.Provider,{value:id},children);
  };
}
const rnweb = pkg('react-native-web');
Object.assign(h.native, {Keyboard:{addListener:()=>({remove(){}}),dismiss(){}}, StyleSheet:rnweb.StyleSheet,
  I18nManager:{isRTL:false}, Dimensions:{get:()=>({width,height:844,scale:1,fontScale:1.35})},
  useWindowDimensions:()=>({width,height:844,scale:1,fontScale:1.35}),
  Linking:{getInitialURL:async()=>null,addEventListener:()=>({remove(){}}),openURL:url=>phoneOpen(url)}});
h.native.Platform.select = x=>x[h.native.Platform.OS]??x.default;
for(const k of ['View','Text','Pressable','TextInput','ScrollView','Image','ImageBackground','RefreshControl','Switch','ActivityIndicator','Modal','FlatList','KeyboardAvoidingView']) h.native[k]=host(k);
Object.assign(h.native,{NativeModules:{},Animated:rnweb.Animated,PanResponder:rnweb.PanResponder,Easing:rnweb.Easing});
h.native.AccessibilityInfo.isReduceMotionEnabled=async()=>false;
h.native.AccessibilityInfo.isScreenReaderEnabled=async()=>false;
h.native.AccessibilityInfo.addEventListener=()=>({remove(){}});
const svgHosts=Object.fromEntries(['default','Svg','Path','Circle','G','Rect','Line','Text','Polyline','Polygon','Defs','ClipPath'].map(k=>[k,host(k)]));
const imageHost={Image:host('ExpoImage')};
const webBrowser={openBrowserAsync:(...args)=>sheetOpen(...args)};
h.substitute('expo-web-browser',webBrowser);
h.substitute('./pushDevice',{registerThisDevice:async()=>{},askForNotifications:async()=>false});
h.substitute('@expo/vector-icons',{Ionicons:host('Icon')});
h.substitute('react-native-safe-area-context',{SafeAreaInsetsContext:safeContext,useSafeAreaInsets:()=>safeArea,SafeAreaProvider:host('SafeArea')});
h.substitute('expo-constants',{expoConfig:{},executionEnvironment:'standalone'});
h.substitute('expo-notifications',{SchedulableTriggerInputTypes:{},getAllScheduledNotificationsAsync:async()=>[],getPermissionsAsync:async()=>({granted:false})});
h.substitute('@react-navigation/elements',{HeaderBackButton:host('Back'),HeaderTitle:host('Title')});
global.__DEV__=false;
global.reportError=e=>{console.error(e?.stack??e);};
const actualLoad=Module._load;
const dbHost=h.req('./supabase'),originalDb=dbHost.supabase;
const emptyQuery=new Proxy({}, {get(_,key){
  if(key==='then')return (yes,no)=>Promise.resolve({data:[],error:null}).then(yes,no);
  return ()=>emptyQuery;
}});
dbHost.supabase=()=>({...originalDb(),from:()=>emptyQuery,rpc:()=>emptyQuery,channel:()=>emptyQuery,removeChannel:async()=>{}});

function lazyScreens(from, specifier) {
  const load=createRequire(from);
  return new Proxy({}, {get(_,key) {
    if (key==='__esModule') return true;
    const id=specifier+'#'+String(key);
    if (!screens.has(id)) screens.set(id,function LazyScreen(props){return el(load(load.resolve(specifier))[key],props);});
    return screens.get(id);
  }});
}
function stackView({state,navigation,descriptors}) {
  const current=state.routes[state.index];
  snapshot=state;stackNavigation=navigation;routeName=current.name;
  return descriptors[current.key].render();
}
const nav = {...core,...routers,DarkTheme:{dark:true,colors:{},fonts:{}},
  NavigationContainer:React.forwardRef(function MountedNavigationContainer(props,ref){return el(core.BaseNavigationContainer,{...props,ref,initialState:initial,
    onUnhandledAction:()=>{}},props.children);})};
h.substitute('@react-navigation/native',nav);
delete require.cache[h.req.resolve('../ui/primitives')];
Module._extensions['.png'] = m=>{m.exports=1;};
Module._extensions['.jpg'] = m=>{m.exports=1;};
Module._load=function(spec,parent,isMain){
  if (parent?.filename.endsWith('RootNavigator.tsx') && spec.startsWith('../screens/')) return lazyScreens(parent.filename,spec);
  if (spec==='@react-navigation/native-stack') return pkg('./node_modules/@react-navigation/native-stack/lib/module/navigators/createNativeStackNavigator.js');
  if (spec.includes('views/NativeStackView') && parent?.filename.includes('createNativeStackNavigator')) return {NativeStackView:stackView};
  if(spec==='@react-navigation/bottom-tabs') return {createBottomTabNavigator:()=>core.createNavigatorFactory(function BottomTabs(props){
    const state=core.useNavigationBuilder(routers.TabRouter,props);
    return state.render(state.descriptors[state.state.routes[state.state.index].key].render());
  })(),BottomTabBar:host('TabBar')};
  if (spec==='expo-image') return imageHost;
  if (spec==='react-native-svg') return {...svgHosts,__esModule:true};
  if (spec==='expo-task-manager') return {defineTask(){},isTaskDefined:()=>false};
  if (spec==='expo-audio') return {RecordingPresets:{HIGH_QUALITY:{}}};
  if (spec==='expo-location') return {Accuracy:{Balanced:3,High:4},ActivityType:{AutomotiveNavigation:2}};
  if (spec==='@react-navigation/native') return nav;
  if (spec==='expo'||spec==='expo-modules-core') return {requireNativeModule:()=>({}),requireOptionalNativeModule:()=>null,registerWebModule:()=>({}),EventEmitter:class {}};
  if (/^(expo-(image|video|audio|location|media-library|file-system|sharing|document-picker|image-picker|font|clipboard|haptics|print|av|image-manipulator|updates|device|application|intent-launcher|keep-awake|asset|battery|screen-orientation|calendar)(\/|$)|react-native-maps|@shopify\/react-native-skia)/.test(spec)) return {};
  if (spec==='../data/knowledgeShelf/handoff' && h.native.Platform.OS==='web') return createRequire(parent.filename)(specifierWeb());
  return actualLoad.call(this,spec,parent,isMain);
};
function specifierWeb(){return '../data/knowledgeShelf/handoff.web';}
function descendants(row) {return [...nodes.values()].filter(n=>n.parent===row.id);}
function words(row) {
  const own=React.Children.toArray(row.props.children).filter(x=>typeof x==='string'||typeof x==='number').join('');
  return [own,...descendants(row).map(words)].filter(Boolean).join(' ');
}
function text() {return [...nodes.values()].filter(n=>n.kind==='Text').map(words).join('\n');}
function button(label) {const b=[...nodes.values()].find(n=>n.kind==='Pressable'&&(n.props.accessibilityLabel===label||words(n)===label));assert.ok(b,'Missing mounted control "'+label+'" on '+routeName+'; painted '+text().slice(0,800));return b.props.onPress;}
function dbReply(name,args,port) {
  if(name==='knowledge_shelf_page')return port.page(args.p_request);
  if(name==='knowledge_shelf_document')return port.document(args.p_document,args.p_version);
  if(name==='knowledge_shelf_entry')return port.entry(args.p_entry,args.p_revision);
  if(name==='knowledge_shelf_file')return port.file(args.p_file);
  if(name==='knowledge_shelf_review_report')return port.review(args.p_report);
  if(name==='knowledge_shelf_command')return port.knowledgeCommand(args.p_request);
  if(name==='resolve_content_report'){port.resolveContentReport(args.p_report,args.p_remove);return null;}
  if(name==='content_reports_v2')return port.read(name);
  return [];
}
const ids={entry:'10000000-0000-4000-8000-000000000001',file:'10000000-0000-4000-8000-000000000002',report:'10000000-0000-4000-8000-000000000003'};
const ready=value=>({status:'ready',value});
const missing={status:'unavailable'};
const at='2026-12-01T10:00:00.000123Z';
const sample={kind:'reference',entryId:ids.entry,revision:1,title:'Chain notes',note:'Check chain slack',authorLabel:'Member Sample',
  sharedAt:at,correctedAt:null,latestExplanation:null,sourceLabel:'Reference source',url:'https://example.org/manual',sourceDate:'2026-11-12'};
const sampleFile={fileId:ids.file,name:'Sample.pdf',folder:'Club info',path:'club/info/sample',addedAt:at};
function fixtureReply(name,args) {
  if(name==='knowledge_shelf_page')return ready({scope:args.p_request.scope,query:args.p_request.query,kind:args.p_request.kind,
    clubDay:fixture.clubDay,rows:args.p_request.scope==='mine'||args.p_request.query?[]:fixture.rows,nextCursor:null,canReadBoardFiles:false});
  if(name==='knowledge_shelf_entry')return ready({...sample,actions:{canCorrect:false,canWithdraw:false,canReport:true}});
  if(name==='knowledge_shelf_file')return ready(sampleFile);
  if(name==='knowledge_shelf_review_report')return ready({state:'active',reportId:ids.report,reportedRevision:1,currentRevision:1,entry:sample,actions:['dismiss','remove']});
  if(name==='knowledge_shelf_command')return {status:'applied'};
  if(name==='content_reports_v2')return {ordinary:[],knowledge:{status:'ready',rows:[]}};
  if(name.startsWith('knowledge_shelf_'))return missing;
  return [];
}
const wait=()=>new Promise(resolve=>setImmediate(resolve));
const blocker=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
const ruleStatus=name=>Array.from(nodes.values()).some(row=>row.kind==='Pressable' && (row.props.accessibilityLabel===name || words(row)===name));
function pressLike(fragment){
  const row=[...nodes.values()].find(n=>n.kind==='Pressable' && (n.props.accessibilityLabel||words(n)).includes(fragment));
  assert.ok(row,'Missing '+fragment+' on '+routeName+'; '+text().slice(0,450));return row.props.onPress;
}
function field(label){const row=[...nodes.values()].find(n=>n.kind==='TextInput' && n.props.accessibilityLabel===label);
  assert.ok(row,'Missing input '+label);return row.props;}
function signedBearer(actor) {
  if (!actor) return undefined;
  return 'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({sub:actor.id,session_id:actor.sessionId})).toString('base64url')+'.eA';
}
function featureTree(){
  const {createNativeStackNavigator}=pkg('@react-navigation/native-stack');
  const {KnowledgeShelfScreen,KnowledgeEntryScreen,KnowledgeFileScreen}=pkg('./src/screens/knowledgeShelf');
  const {KnowledgeContributionScreen}=pkg('./src/screens/knowledgeContribution');
  const {KnowledgeReportScreen}=pkg('./src/screens/knowledgeReport');
  const {DocumentScreen}=pkg('./src/screens/documents');
  const {ChatReportsScreen}=pkg('./src/screens/chat');
  const {PostingRulesScreen}=pkg('./src/screens/postingRules');
  const Stack=createNativeStackNavigator();
  const routes={KnowledgeShelf:KnowledgeShelfScreen,KnowledgeEntry:KnowledgeEntryScreen,KnowledgeFile:KnowledgeFileScreen,
    KnowledgeContribution:KnowledgeContributionScreen,KnowledgeReport:KnowledgeReportScreen,ChatReports:ChatReportsScreen,Document:DocumentScreen,PostingRules:PostingRulesScreen};
  return function MountedFeatureRoutes(){return el(nav.NavigationContainer,null,el(Stack.Navigator,null,
    ...Object.entries(routes).map(([name,component])=>el(Stack.Screen,{key:name,name,component}))));};
}
async function mounted(options,work) {
  resetPage();
  const {bridge,role='reader',direct=false,demo=false,profile={},platform='web',start='WhoCanHelp',params,reply}=options;
  const calls=[],oldFetch=global.fetch;
  const actor=bridge?.members.find(m=>m.fixtureRole===role || m.roadName?.toLowerCase()===role);
  const port=bridge?.[role==='reader'?'member':role], token=signedBearer(actor);
  let expectedToken=token,sessionSubscription;
  h.native.Platform.OS=platform;h.native.AppState.currentState='active';document.visibilityState='visible';
  width=options.width??390;
  initial={routes:[{name:start,params}],index:0};
  const respond=async(name,args,url)=>reply?reply(name,args,()=>port?dbReply(name,args,port):fixtureReply(name,args),url):port?dbReply(name,args,port):fixtureReply(name,args);
  global.fetch=async(input,init={})=>{
    const url=new URL(input);assert.equal(url.host,'fixture.invalid');
    const name=url.pathname.includes('/storage/v1/')?'storage-sign':url.pathname.split('/').pop(),args=init.body?JSON.parse(init.body):{};
    const bearer=new Headers(init.headers).get('Authorization');
    if(name.startsWith('knowledge_shelf_')||name==='content_reports_v2'||name==='storage-sign'){
      assert.ok(expectedToken,'A checked fetch requires a current fixture session');
      assert.equal(bearer,'Bearer '+expectedToken);
      assert.equal(init.method,'POST');
    }
    calls.push({name,args,bearer});
    const data=await respond(name,args,url);
    return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
  };
  const liveData=h.req('./liveData'),loadDirectory=liveData.loadClub;
  liveData.loadClub=async(...args)=>{
    const data=await loadDirectory(...args);
    if (!data) return data;
    const members=data.members.map(m=>({...m,...profile}));
    if(bridge)for(const person of bridge.members){
      const match=members.find(x=>x.id===person.id);
      if(match)Object.assign(match,{fullName:person.fullName,roadName:person.roadName});
      else if(members[0])members.push({...members[0],id:person.id,fullName:person.fullName,roadName:person.roadName});
    }
    const directory={...data,members,positions:options.positions??data.positions};
    return options.directory?options.directory(directory):directory;
  };
  const oldRpc=dbHost.supabase;
  dbHost.supabase=()=>({...oldRpc(),rpc:(name,args={})=>options.legacyRpc?.(name,args) ?? (name==='resolve_content_report'?Promise.resolve({data:dbReply(name,args,port),error:null}):emptyQuery)});
  let show=false,mount,mountError;
  const Navigator=direct?featureTree():pkg('./src/navigation/RootNavigator').RootNavigator;
  const {ChatProvider}=pkg('./src/data/chat/ChatProvider');
  const {SocialProvider}=pkg('./src/data/social/SocialProvider');
  const {MemberBookmarksProvider}=pkg('./src/data/MemberBookmarksProvider');
  const {RideVoiceProvider}=pkg('./src/data/rideVoice');
  class CatchErrors extends React.Component{
    state={failed:false};static getDerivedStateFromError(){return {failed:true};}
    componentDidCatch(e){mountError=e;}
    render(){return this.state.failed?null:this.props.children;}
  }
  function Tree(){return el(CatchErrors,null,el(RideVoiceProvider,null,el(ChatProvider,null,el(SocialProvider,null,
    el(direct?React.Fragment:MemberBookmarksProvider,null,show?el(Navigator):null)))));}
  try{
    mount=await h.mount({demo,screen:false,memberId:actor?.id,token,loadGate:options.loadGate??(async()=>{}),extra:Tree});
    expectedToken=token??mount.session.access_token;
    sessionSubscription=dbHost.supabase().auth.onAuthStateChange((_event,session)=>{expectedToken=session?.access_token;}).data.subscription;
    await mount.flush();
    if(options.signedOut){mount.authEvent(null);await mount.flush();}
    if(demo){const officer=mount.club().data.members.find(m=>m.roadName==='Jester')??mount.club().data.members.find(m=>m.status==='full'&&m.approval==='approved');
      assert.ok(officer);mount.select(officer.id);await mount.flush();}
    show=true;
    async function flush(){await mount.flush();await wait();h.flushSync(()=>{});if(mountError)throw mountError;}
    async function act(f){let pending;h.flushSync(()=>{pending=f();});await pending;await flush();}
    async function open(name,parameters){await act(()=>stackNavigation.navigate(name,parameters));}
    await flush();await work({calls,mount,act,flush,open,press:label=>act(button(label)),back:()=>act(()=>stackNavigation.goBack()),
      field:(label,value)=>act(()=>field(label).onChangeText(value)),source:()=>mount.club().knowledgeShelfSource});
  }finally{sessionSubscription?.unsubscribe();mount?.end();global.fetch=oldFetch;liveData.loadClub=loadDirectory;dbHost.supabase=oldRpc;h.native.Platform.OS='web';}
}
async function navigationCases(){
  await mounted({},async v=>{
    assert.equal(routeName,'WhoCanHelp');await v.press('Knowledge shelf');assert.equal(routeName,'KnowledgeShelf');
    assert.ok(snapshot.routeNames.includes('RoadRulesGuide'));assert.ok(snapshot.routeNames.includes('Support'));assert.ok(snapshot.routeNames.includes('Tabs'));
    assert.match(text(),/Find document titles, versions and change notes, and words/);
    const shelf=v.calls.filter(c=>c.name==='knowledge_shelf_page').length;await v.field('Find','zzz');
    assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_page').length,shelf);
    await v.press('Find');assert.match(text(),/No matches/);await v.press('Clear search');assert.match(text(),/Policy or bylaw/);
  });
  await mounted({start:'PostingRulesGate',profile:{postingRulesAcceptedOn:null}},async v=>{
    await v.press('Browse the Knowledge shelf');await v.press('Read and agree to the posting rules');
    assert.equal(routeName,'PostingRulesGate');assert.equal(v.mount.club().me.postingRulesAcceptedOn,null);
  });
  await mounted({start:'Support',signedOut:true},async v=>{assert.equal(v.mount.club().me,null);await v.open('KnowledgeShelf');assert.notEqual(routeName,'KnowledgeShelf');assert.ok(!snapshot.routeNames.includes('KnowledgeReport'));});
  for(const profile of [{approval:'pending',status:'introduced'},{approval:'suspended'},{status:'family'}]){
    await mounted({start:'Support',profile},async v=>{
      for(const name of ['KnowledgeShelf','KnowledgeEntry','KnowledgeContribution','KnowledgeFile','KnowledgeReport']){
        assert.ok(!snapshot.routeNames.includes(name));await v.open(name,{entryId:ids.entry,expectedRevision:1});
        assert.notEqual(routeName,name);
      }
      await v.open('Document',{id:fixture.rows[0].documentId,version:fixture.rows[0].versionId,source:'knowledge'});
      assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_document').length,0);
    });
  }
}
async function documentRows(v){
  const rows=[...nodes.values()].filter(n=>n.kind==='Pressable');
  for(const [i,f] of fixture.rows.entries()){
    const row=rows.find(n=>n.props.accessibilityLabel?.includes(f.title) && n.props.accessibilityLabel.includes(', '+f.label+','));
    assert.ok(row,f.title);const label=row.props.accessibilityLabel;
    for(const word of [f.label,...fixture.labels[i].split(' / '),'01/12/2026'])assert.ok(label.includes(word),label);
  }
  assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_document').length,0);
}
async function documentCases(){await mounted({directory:data=>({...data,documents:[...(data.documents??[]),{id:'empty-shell',chapterId:null,kind:'policy',title:'Ordinary empty shell',asksSignOff:false,reviewMonths:null,reviewedOn:null,createdBy:null,createdAt:at}],
    documentVersions:[...(data.documentVersions??[]),{id:fixture.rows[0].versionId,documentId:fixture.rows[0].documentId,number:1,label:'Cached',body:'Hidden cached text',whatChanged:'',freshSignOff:false,approvingBody:null,approvedOn:null,commencesOn:null,publishedBy:null,publishedAt:at}]})},async v=>{await v.press('Knowledge shelf');await documentRows(v);
  await v.act(pressLike('The policy'));assert.equal(routeName,'Document');
  assert.deepEqual(v.calls.find(c=>c.name==='knowledge_shelf_document').args,{p_document:fixture.rows[0].documentId,p_version:fixture.rows[0].versionId});
  assert.match(text(),/Unavailable/);assert.doesNotMatch(text(),/Hidden cached text/);
  await v.open('Document',{id:'empty-shell'});assert.match(text(),/Nothing has been published/);assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_document').length,1);
});}

async function entryCases() {
  let value={...sample}, hidden=false, own=false, agrees=true, unconfirmed=true;
  const reply=(name,args,fallback)=>{
    if(name==='knowledge_shelf_entry'){
      if(hidden)return missing;
      if(args.p_revision!==null && args.p_revision!==value.revision)return {status:'changed'};
      return ready({...value,actions:{canCorrect:own&&agrees,canWithdraw:own,canReport:!own}});
    }
    if(name==='knowledge_shelf_command'){
      const c=args.p_request;
      if(c.operation==='create' && unconfirmed){unconfirmed=false;throw new Error('Dropped acknowledgement');}
      if(c.operation==='withdraw'||c.operation==='report')hidden=true;
      return {status:'applied'};
    }
    return fallback();
  };
  await mounted({direct:true,start:'KnowledgeEntry',params:{entryId:ids.entry,expectedRevision:1},reply},async v=>{
    assert.match(text(),/Member reference/);assert.match(text(),/Shared 01\/12\/2026/);assert.match(text(),/Source dated 12\/11\/2026/);
    const stale=button('Open reference');value={...value,revision:2,correctedAt:'2026-12-03T01:00:00Z',latestExplanation:'Updated link',url:'https://second.org/guide'};
    await v.act(stale);assert.match(text(),/This entry has changed/);assert.doesNotMatch(text(),/second.org|example.org|Check chain slack/);
    await v.press('Read current entry');assert.match(text(),/Updated link/);assert.match(text(),/second.org/);
    await v.press('Incorrect or out of date');assert.doesNotMatch(text(),/Check chain slack|Member Sample/);
  });
  hidden=false;own=true;agrees=false;
  await mounted({direct:true,start:'KnowledgeEntry',params:{entryId:ids.entry,expectedRevision:2},reply,profile:{postingRulesAcceptedOn:null}},async v=>{
    assert.equal(ruleStatus('Correct'),false);await v.press('Withdraw');assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_command').length,0);
    await v.press('Yes, withdraw');assert.equal(v.calls.find(c=>c.name==='knowledge_shelf_command').args.p_request.expectedRevision,2);
    assert.doesNotMatch(text(),/Updated link|Member Sample/);
  });
  await mounted({direct:true,start:'KnowledgeContribution',reply},async v=>{
    await v.field('Title','Notes after the ride');await v.field('Your note','Check the fasteners.');
    await v.press('Review before sharing');assert.match(text(),/Shared with approved club members/);
    await v.press('Share with members');assert.match(text(),/Result unconfirmed/);assert.match(text(),/Check the fasteners/);
    const retry=button('Retry this attempt');await v.act(retry);
    const writes=v.calls.filter(c=>c.name==='knowledge_shelf_command').map(c=>c.args.p_request);
    assert.equal(writes.length,2);assert.deepEqual(writes[0],writes[1]);
    await v.act(retry);assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_command').length,2);
    await v.field('Title','Temporary words');const who=v.mount.club().me.id;
    await v.act(()=>{v.mount.authEvent(null);v.mount.authEvent(who);});
    assert.doesNotMatch(text(),/Temporary words/);const inputs=[...nodes.values()].filter(n=>n.kind==='TextInput');
    assert.ok(inputs.every(n=>n.props.value!=='Temporary words'));
  });
}
async function lostShareAndRestart(){
  let submitted=0,mine=false;
  const actor='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const duplicates=Array.from({length:21},(_,i)=>({kind:'tip',entryId:'48000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
    revision:1,title:'Duplicate note',authorLabel:'Current member',sharedAt:at,correctedAt:null}));
  const reply=(name,args,fallback)=>{
    if(name==='knowledge_shelf_command'){submitted++;mine=true;throw Error('Lost reply');}
    if(name==='knowledge_shelf_page' && args.p_request.scope==='mine' && mine){
      const q=args.p_request,rows=q.cursor?duplicates.slice(20):duplicates.slice(0,20);
      const cursor=q.cursor?null:'ks1|'+require('node:crypto').createHash('sha256')
        .update(['ks1',actor,q.scope,q.query,q.kind].map(s=>Buffer.byteLength(s)+':'+s).join('')).digest('hex')+'|'+at+'|2|'+Buffer.from(duplicates[19].entryId).toString('hex');
      return ready({scope:q.scope,query:q.query,kind:q.kind,clubDay:fixture.clubDay,canReadBoardFiles:false,rows,nextCursor:cursor});
    }
    if(name==='knowledge_shelf_entry')return ready({kind:'tip',entryId:args.p_entry,revision:1,title:'Duplicate note',note:'Current source words',
      authorLabel:'Current member',sharedAt:at,correctedAt:null,latestExplanation:null,actions:{canCorrect:true,canWithdraw:true,canReport:false}});
    return fallback();
  };
  await mounted({direct:true,start:'KnowledgeContribution',reply},async v=>{
    await v.field('Title','Duplicate note');await v.field('Your note','Current source words');await v.press('Review before sharing');await v.press('Share with members');
    assert.match(text(),/Result unconfirmed/);assert.equal(submitted,1);
  });
  await mounted({direct:true,start:'KnowledgeShelf',reply},async v=>{
    await v.press('Your contributions');await v.press('More');await v.act(pressLike('Duplicate note'));
    assert.equal(snapshot.routes[snapshot.index].params.entryId,duplicates[20].entryId);assert.match(text(),/Current source words/);assert.equal(submitted,1);
  });
}
async function handoffCases(platform) {
  const openCounts={sheet:[],phone:[],web:[]};
  let held, changed=false, replaced=false, fileRead=0, fail=false, guardStep=0, deferred;
  sheetOpen=(url,options)=>{openCounts.sheet.push({url,options});if(fail)throw Error('device');return held?.promise??Promise.resolve({type:platform==='ios'?'dismiss':'opened'});};
  phoneOpen=async url=>{openCounts.phone.push(url);if(fail)throw Error('no handler');};
  assign=url=>{openCounts.web.push(url);if(fail)throw Error('location');};
  const count=()=>openCounts.sheet.length+openCounts.phone.length+openCounts.web.length;
  let link=sample.url;
  let fileFailure=false;
  const reply=async(name,args,fallback,url)=>{
    if(name==='knowledge_shelf_entry'){
      if(guardStep===1 && deferred)await deferred.promise;
      return ready({...sample,url:changed?'https://other.org/changed':link,actions:{canCorrect:false,canWithdraw:false,canReport:true}});
    }
    if(name==='knowledge_shelf_file'){
      fileRead++;if(guardStep===fileRead && deferred)await deferred.promise;
      return replaced && fileRead>=3 ? missing : ready(sampleFile);
    }
    if(name==='storage-sign'){
      if(fileFailure)throw new Error('Signing unavailable');
      assert.equal(args.expiresIn,600);assert.ok(url.pathname.endsWith('/board-files/club/info/sample'));
      if(guardStep===-1 && deferred)await deferred.promise;
      return {signedURL:'/object/sign/board-files/club/info/sample?token=lease'};
    }
    return fallback();
  };
  const ref={direct:true,platform,start:'KnowledgeEntry',params:{entryId:ids.entry,expectedRevision:1},reply};
  const file={direct:true,platform,start:'KnowledgeFile',params:{fileId:ids.file},reply};
  await mounted(ref,async v=>{
    const press=button('Open reference'),before=count();await v.act(()=>{void press();void press();});await v.flush();
    assert.equal(count(),before+1);if(platform==='web')assert.equal(openCounts.web.at(-1),link);
    else {assert.equal(openCounts.sheet.at(-1).url,link);assert.equal(openCounts.phone.length,0);}
    if(platform==='ios')assert.ok(v.calls.filter(c=>c.name==='knowledge_shelf_entry').length>=3,'sheet dismissal rereads exact source');
    if(platform==='web'){await v.act(()=>{page.dispatchEvent(new Event('pagehide'));});assert.doesNotMatch(text(),/Check chain slack/);
      await v.act(()=>{const e=new Event('pageshow');Object.defineProperty(e,'persisted',{value:true});page.dispatchEvent(e);});assert.match(text(),/Check chain slack/);}
    assert.equal(count(),before+1);
  });
  if(platform!=='web'){
    link='https://www.youtube.com/watch?v=sample';const sheetCount=openCounts.sheet.length;
    await mounted(ref,async v=>{await v.press('Open reference');assert.equal(openCounts.phone.at(-1),link);assert.equal(openCounts.sheet.length,sheetCount);});
    link=sample.url;
    for(const retired of [true,false]){
      held=blocker();const before=count(),phones=openCounts.phone.length;
      await mounted(ref,async v=>{
        h.flushSync(()=>{void button('Open reference')();});await v.flush();
        assert.equal(count(),before+1);
        if(retired)await v.act(()=>{h.native.AppState.currentState='background';h.os.emit('change','background');});
        held.reject(Error('sheet rejected'));await v.flush();
        assert.equal(openCounts.phone.length,phones);assert.equal(count(),before+1);
        if(retired)assert.doesNotMatch(text(),/Couldn’t load|Check chain slack/);
        else assert.match(text(),/Couldn’t load/);
      });held=null;
    }
  }
  await mounted(ref,async v=>{changed=true;const before=count();await v.press('Open reference');
    assert.equal(count(),before);assert.match(text(),/other.org/);changed=false;});
  await mounted(ref,async v=>{
    guardStep=1;deferred=blocker();const before=count(),press=button('Open reference');
    h.flushSync(()=>{void press();});await v.flush();
    if(platform==='web'){await v.act(()=>page.dispatchEvent(new Event('blur')));guardStep=0;await v.act(()=>page.dispatchEvent(new Event('focus')));}
    else {await v.act(()=>v.source().retire());guardStep=0;}
    deferred.resolve();await v.flush();assert.equal(count(),before);deferred=null;
  });
  if(platform==='web')await mounted(ref,async v=>{fail=true;await v.press('Open reference');assert.match(text(),/Couldn’t load/);fail=false;});
  await mounted(file,async v=>{const before=count();fileFailure=true;await v.press('Open file');assert.equal(count(),before);assert.match(text(),/Couldn’t load/);fileFailure=false;});
  for (const stage of [2,-1,3]) {
    fileRead=0;guardStep=0;deferred=blocker();
    await mounted(file,async v=>{
      assert.match(text(),/Sample.pdf/);guardStep=stage;const before=count(),press=button('Open file');
      h.flushSync(()=>{void press();});await v.flush();
      if(platform==='web') {document.visibilityState='hidden';document.dispatchEvent(new Event('visibilitychange'));}
      else {h.native.AppState.currentState='background';h.os.emit('change','background');}
      deferred.resolve();await v.flush();assert.equal(count(),before);assert.doesNotMatch(text(),/Sample.pdf/);
    });guardStep=0;deferred=null;
  }
  fileRead=0;await mounted(file,async v=>{const before=count();replaced=true;await v.press('Open file');assert.equal(count(),before);replaced=false;});
  fileRead=0;await mounted(file,async v=>{const before=count();await v.press('Open file');assert.equal(count(),before+1);
    const url=platform==='web'?openCounts.web.at(-1):openCounts.sheet.at(-1).url;assert.match(url,/storage\/v1\/object\/sign\/board-files\/club\/info\/sample/);});
}
async function mixedQueueCase() {
  const ordinary={id:'32000000-0000-4000-8000-000000000001',kind:'profile',target_id:ids.entry,author_id:ids.entry,
    reporter_id:ids.file,reason:'Review the profile',snapshot:'Ordinary profile evidence',created_at:'2026-12-01T10:00:00Z'};
  const summary={id:ids.report,kind:'knowledge_entry',reportedRevision:1,concern:'Posting rules concern',createdAt:'2026-12-03T10:00:00Z'};
  let status='ready',empty=false;
  const reply=(name,args,fallback)=>name==='content_reports_v2'?{ordinary:empty?[]:[ordinary],knowledge:{status,rows:status==='ready'?[summary]:[]}}:fallback();
  await mounted({start:'ChatReports',reply},async v=>{
    assert.match(text(),/Ordinary profile evidence/);assert.ok(ruleStatus('Remove it'));assert.ok(ruleStatus('Leave it up'));
    const control=[...nodes.values()].find(n=>n.kind==='Pressable'&&words(n)==='Review report');assert.ok(control,'ChatReports did not paint the checked knowledge row alongside the ordinary report');
    let card=control;while(card && !words(card).includes('Reported revision'))card=nodes.get(card.parent);
    assert.ok(card);const cardActions=[];function collect(n){if(n.kind==='Pressable')cardActions.push(words(n));for(const child of descendants(n))collect(child);}collect(card);
    assert.deepEqual(cardActions,['Review report']);await v.press('Review report');assert.equal(routeName,'KnowledgeReport');
    assert.deepEqual(snapshot.routes[snapshot.index].params,{reportId:ids.report});await v.back();
    status='club_day_changed';await v.act(()=>v.source().retire());assert.match(text(),/Ordinary profile evidence/);assert.ok(ruleStatus('Check reports again'));assert.doesNotMatch(text(),/All clear/);
    empty=true;status='unavailable';await v.press('Check reports again');assert.doesNotMatch(text(),/All clear/);assert.ok(ruleStatus('Check reports again'));
  });
}
async function reportCases(){
  let active=true,visible=true,revision=1;
  const reply=(name,args,fallback)=>{
    if(name==='knowledge_shelf_review_report')return !visible?missing:active?ready({state:'active',reportId:ids.report,reportedRevision:1,currentRevision:revision,
      entry:{...sample,revision,correctedAt:revision>1?'2026-12-03T00:00:00Z':null,latestExplanation:revision>1?'Correction':null},actions:['dismiss','remove']}):
      ready({state:'entry_unavailable',reportId:ids.report,actions:['dismiss']});
    return fallback();
  };
  await mounted({direct:true,start:'KnowledgeReport',params:{reportId:ids.report},reply},async v=>{
    const dismissalScope='Dismissing closes all open reports about this entry. The entry stays up.';
    const checkDismissalScope=()=>{assert.ok(text().includes(dismissalScope));
      const control=[...nodes.values()].find(n=>n.kind==='Pressable' && words(n)==='Dismiss report');
      assert.equal(control?.props.accessibilityLabel,'Dismiss report. '+dismissalScope);};
    checkDismissalScope();assert.match(text(),/Reported revision 1 · Current revision 1/);assert.match(text(),/https:\/\/example.org/);assert.equal(ruleStatus('Open reference'),false);
    await v.press('Remove entry');const stale=button('Confirm removal');revision=2;await v.act(stale);
    assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_command').length,0);
    assert.match(text(),/Current revision 2/);active=false;await v.act(()=>v.source().retire());
    checkDismissalScope();assert.match(text(),/Entry unavailable/);assert.equal(ruleStatus('Dismiss report'),true);assert.equal(ruleStatus('Remove entry'),false);
    visible=false;await v.act(()=>v.source().retire());assert.equal(ruleStatus('Dismiss report'),false);
  });
}
async function shelfCases(){
  for(const platform of ['ios','android']){
    const actor='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    let state='normal',canBoard=false,pause;
    const records=Array.from({length:22},(_,i)=>({kind:'tip',entryId:'46000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),revision:1,
      title:i===21?'Last duplicate':'Duplicate contribution',authorLabel:'Long member name '.repeat(8).trim(),sharedAt:at,correctedAt:null}));
    const respond=async(name,args,fall)=>{
      if(name!=='knowledge_shelf_page')return fall();
      const q=args.p_request;
      if(q.query==='slow' && pause)await pause.promise;
      if(state==='day')return {status:'club_day_changed'};
      if(state==='unavailable')return missing;
      if(state==='offline')throw Error('Offline');
      if(state==='corrupt')return {status:'ready',value:{}};
      const list=q.scope==='mine'?(q.cursor?records.slice(20):records.slice(0,20)):(q.query?[]:fixture.rows);
      const next=q.scope==='mine'&&!q.cursor?'ks1|'+require('node:crypto').createHash('sha256')
        .update(['ks1',actor,q.scope,q.query,q.kind].map(v=>Buffer.byteLength(v)+':'+v).join('')).digest('hex')+'|'+at+'|2|'+Buffer.from(records[19].entryId).toString('hex'):null;
      return ready({scope:q.scope,kind:q.kind,query:q.query,clubDay:fixture.clubDay,canReadBoardFiles:canBoard,rows:list,nextCursor:next});
    };
    await mounted({direct:true,start:'KnowledgeShelf',platform,width:platform==='ios'?320:390,reply:respond},async v=>{
      await documentRows(v);
      const row=[...nodes.values()].find(n=>n.props.accessibilityLabel?.includes('The policy'));
      const style=h.native.StyleSheet.flatten(row.props.style({focused:true}));assert.equal(style.minHeight,platform==='android'?48:44);assert.ok(style.outlineWidth>0);
      assert.ok(!ruleStatus('Board files'));canBoard=true;await v.press('Refresh');assert.match(text(),/file names/);assert.ok(ruleStatus('Board files'));
      await v.press('Your contributions');const rows=[...nodes.values()].filter(n=>n.props.accessibilityLabel?.startsWith('Duplicate contribution,'));
      assert.equal(rows.length,20);assert.ok(rows.every(n=>n.props.accessibilityRole==='button'));
      await v.press('More');assert.match(text(),/Last duplicate/);assert.equal(ruleStatus('More'),false);await v.press('Refresh');assert.doesNotMatch(text(),/Last duplicate/);
      await v.press('Browse the shelf');pause=blocker();await v.field('Find','slow');h.flushSync(()=>{void button('Find')();});await v.flush();
      await v.field('Find','fast');await v.press('Find');pause.resolve();await v.flush();assert.match(text(),/No matches/);assert.ok(ruleStatus('Clear search'));
      await v.press('Clear search');state='offline';await v.press('Refresh');assert.match(text(),/Couldn’t load/);assert.doesNotMatch(text(),/The policy/);
      state='corrupt';await v.press('Retry');assert.match(text(),/Couldn’t load/);state='day';await v.press('Retry');assert.match(text(),/club day changed/);
      state='unavailable';await v.press('Refresh');assert.match(text(),/Shelf unavailable/);assert.doesNotMatch(text(),/Nothing to show/);
    });
  }
  const pending=blocker();
  await mounted({direct:true,start:'KnowledgeShelf',loadGate:()=>pending.promise},async v=>{
    assert.doesNotMatch(text(),/The policy|The procedure/);assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_page').length,0);
    pending.resolve();await v.flush();await v.act(()=>v.source().retire());assert.match(text(),/The policy/);
  });
}
async function demoCases(){
  await mounted({demo:true,direct:true,start:'KnowledgeShelf'},async v=>{
    assert.equal(routeName,'KnowledgeShelf');await v.press('Share a tip or reference');await v.field('Title','Synthetic demo tip');
    await v.field('Your note','Demo words for members');await v.press('Review before sharing');await v.press('Share with members');
    await v.open('KnowledgeShelf');await v.press('Your contributions');assert.match(text(),/Synthetic demo tip/);
    await v.act(pressLike('Synthetic demo tip'));assert.match(text(),/Demo words for members/);
  });
}
// A separate process keeps the owner's provider/session independent while the officer's
// checked review and armed confirmation stay mounted in this process.
function withdrawAsOwner(bridge,targets) {
  const child=require('node:child_process').fork(pkg.resolve('./src/screens/knowledgeShelfMounted.testkit.cjs'),['owner-withdrawal'],{execArgv:['--import','tsx'],silent:true});
  let diagnostics='',failure='',transportError,completed=false;
  child.stderr.on('data',chunk=>{diagnostics+=chunk.toString();});
  child.stdout.resume();
  return new Promise((resolve,reject)=>{
    const deadline=setTimeout(()=>{transportError=Error('Owner withdrawal timed out');child.kill();},45000);
    function send(message) {
      if(!child.connected){transportError??=Error('Owner IPC disconnected before reply');return;}
      child.send(message,error=>{if(error)transportError??=error;});
    }
    child.on('message',async message=>{
      if(message.type==='failed'){failure=message.diagnostic;return;}
      if(message.type==='complete'){completed=true;return;}
      if(message.type!=='rpc')return;
      try {
        assert.ok(['knowledge_shelf_entry','knowledge_shelf_command','content_reports_v2','knowledge_shelf_page'].includes(message.name));
        const value=await dbReply(message.name,message.args,bridge.owner);
        send({type:'result',key:message.key,value});
      } catch(error){send({type:'result',key:message.key,error:error.stack??String(error)});}
    });
    child.on('error',error=>{transportError??=error;});
    child.once('close',(code,signal)=>{
      clearTimeout(deadline);
      if(code===0 && completed && !failure && !transportError){resolve();return;}
      reject(Error([failure||diagnostics.trim(),transportError?.message,
        'Owner withdrawal worker closed (code '+code+', signal '+signal+', complete '+completed+')'].filter(Boolean).join('\n')));
    });
    send({type:'start',members:bridge.members,targets});
  });
}
function ownerWorker() {
  const waiting=new Map(),pending=new Set();
  let key=0,firstRpcError;
  const send=message=>new Promise((resolve,reject)=>process.send(message,error=>error?reject(error):resolve()));
  function rpc(name,args) {
    const id=++key;
    const reply=new Promise((resolve,reject)=>{
      waiting.set(id,{resolve,reject});
      send({type:'rpc',key:id,name,args}).catch(error=>{waiting.delete(id);reject(error);});
    });
    pending.add(reply);
    reply.then(()=>pending.delete(reply),error=>{pending.delete(reply);firstRpcError??=error;});
    return reply;
  }
  async function drain() {
    while(pending.size)await Promise.allSettled([...pending]);
    if(firstRpcError)throw firstRpcError;
  }
  process.on('message',async message=>{
    if(message.type==='result'){
      const reply=waiting.get(message.key);
      assert.ok(reply,'Received an owner RPC reply without its request');
      waiting.delete(message.key);
      if(message.error)reply.reject(Error(message.error));else reply.resolve(message.value);
      return;
    }
    if(message.type!=='start')return;
    let outcome,postWriteRead;
    const {entryId,revision}=message.targets;
    const owner={
      entry:async(p_entry,p_revision)=>{
        const after=outcome?.status==='applied';
        const result=await rpc('knowledge_shelf_entry',{p_entry,p_revision});
        if(after && p_entry===entryId && p_revision===revision)postWriteRead=result;
        return result;
      },
      knowledgeCommand:async p_request=>{
        assert.equal(p_request.operation,'withdraw');assert.equal(p_request.entryId,entryId);assert.equal(p_request.expectedRevision,revision);
        outcome=await rpc('knowledge_shelf_command',{p_request});return outcome;
      },
      read:name=>rpc(name,{}),page:p_request=>rpc('knowledge_shelf_page',{p_request}),
    };
    try {
      await mounted({bridge:{members:message.members,owner},role:'owner',direct:true,start:'KnowledgeEntry',params:{entryId,expectedRevision:revision}},async v=>{
        async function until(label,predicate) {
          const end=Date.now()+12000;
          while(!predicate() && Date.now()<end){
            if(firstRpcError)throw firstRpcError;
            await new Promise(resolve=>setTimeout(resolve,15));await v.flush();
          }
          if(firstRpcError)throw firstRpcError;
          assert.ok(predicate(),label+'; painted '+text()+'; RPCs '+v.calls.map(c=>c.name).join(', '));
        }
        await until('Expected owner withdrawal control',()=>ruleStatus('Withdraw'));
        await v.press('Withdraw');await v.press('Yes, withdraw');
        await until('Expected checked withdrawal reply',()=>outcome!==undefined);
        assert.equal(outcome.status,'applied','Checked withdrawal returned '+JSON.stringify(outcome));
        await until('Expected a post-withdrawal exact read and unavailable entry',()=>postWriteRead && text().includes('Unavailable'));
        assert.equal(postWriteRead.status,'unavailable');
        assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_command').length,1);
        assert.equal(ruleStatus('Withdraw'),false);assert.doesNotMatch(text(),/Current synthetic tip/);
      });
      await drain();
      await send({type:'complete'});
    } catch(error) {
      process.exitCode=1;
      let diagnostic=error.stack??String(error);
      try{await drain();}catch(rpcError){if(rpcError!==error)diagnostic+='\n'+(rpcError.stack??String(rpcError));}
      console.error(diagnostic);
      try{await send({type:'failed',diagnostic});}catch(channelError){console.error(channelError);}
    } finally {
      if(process.connected)process.disconnect();
    }
  });
}
const exactEntry={entryId:ids.entry,expectedRevision:1};
const ownerEntry=()=>ready({...sample,actions:{canCorrect:true,canWithdraw:true,canReport:false}});
const writes=v=>v.calls.filter(c=>c.name==='knowledge_shelf_command').map(c=>c.args.p_request);
async function previewCase(operation,lost=false){
  const correct=operation==='correct';
  let dispatched=0;
  const reply=(name,args,fallback)=>{
    if(name==='knowledge_shelf_entry')return ownerEntry();
    if(name==='knowledge_shelf_command' && ++dispatched===1 && lost)throw Error('Lost acknowledgement');
    return fallback();
  };
  await mounted({direct:true,start:'KnowledgeContribution',params:correct?exactEntry:undefined,reply},async v=>{
    await v.field('Title','Prior title');
    if(correct)await v.field('What did you correct?','First correction');
    else await v.field('Your note','Check before riding.');
    const review=correct?'Review correction':'Review before sharing',confirm=correct?'Confirm correction':'Share with members';
    await v.press(review);
    const first=button(confirm);
    if(!lost){
      await v.press('Edit');await v.field('Title','Current title');
      if(correct)await v.field('What did you correct?','Current correction');
      await v.press(review);await v.act(first);
      assert.equal(writes(v).length,0,'An edited preview cannot submit its previous confirmation');
      await v.press(confirm);assert.equal(writes(v).length,1);assert.equal(writes(v)[0].draft.title,'Current title');
      if(correct)assert.equal(writes(v)[0].explanation,'Current correction');
    }else{
      const oldEdit=button('Edit');
      await v.act(first);assert.match(text(),/Result unconfirmed/);await v.act(oldEdit);await v.act(first);
      assert.equal(writes(v).length,1,'Original confirmation cannot replace an unconfirmed attempt');
      await v.press('Retry this attempt');assert.deepEqual(writes(v),[writes(v)[0],writes(v)[0]]);
    }
  });
}
async function cancelledRemovalSession(){
  let watchFinalRead=false,holdNext=false,reads=0;
  const reply=(name,args,fallback)=>{
    if(name==='knowledge_shelf_review_report'){reads++;if(watchFinalRead){watchFinalRead=false;holdNext=true;}}
    return fallback();
  };
  await mounted({direct:true,start:'KnowledgeReport',params:{reportId:ids.report},reply},async v=>{
    await v.press('Remove entry');
    const before=reads,auth=dbHost.supabase().auth,original=auth.getSession,session=blocker();
    let paused=false;
    auth.getSession=async function(...args){
      if(holdNext){holdNext=false;paused=true;await session.promise;}
      return original.apply(this,args);
    };
    try {
      watchFinalRead=true;
      let pending;h.flushSync(()=>{pending=button('Confirm removal')();});await v.flush();
      assert.equal(reads,before+1,'Confirmation must complete its exact report check');
      assert.ok(paused,'The following command session read must still be pending');assert.equal(writes(v).length,0);
      await v.press('Cancel');assert.equal(ruleStatus('Confirm removal'),false);
      session.resolve();await pending;await v.flush();
      assert.equal(writes(v).length,0,'Cancel remains effective while the command checks its session');
      await v.press('Remove entry');await v.press('Confirm removal');
      assert.deepEqual(writes(v),[{operation:'remove',reportId:ids.report,expectedRevision:1}]);
    } finally {session.resolve();auth.getSession=original;}
  });
}
async function cancelledRemovalAfterDispatch(outcome){
  const response=blocker();
  let received=false,terminal=false;
  const reply=async(name,args,fallback)=>{
    if(name==='knowledge_shelf_review_report'){
      assert.equal(args.p_report,ids.report);
      return terminal?missing:fallback();
    }
    if(name!=='knowledge_shelf_command')return fallback();
    assert.deepEqual(args.p_request,{operation:'remove',reportId:ids.report,expectedRevision:1});
    terminal=outcome!=='day' && outcome!=='lost';
    received=true;
    await response.promise;
    if(outcome==='lost')throw Error('Fixture lost the removal response');
    return {status:outcome==='day'?'club_day_changed':'applied'};
  };
  await mounted({direct:true,start:'KnowledgeReport',params:{reportId:ids.report},reply},async v=>{
    const reviews=()=>v.calls.filter(call=>call.name==='knowledge_shelf_review_report').length;
    const initialRevision=v.source().revision();
    await v.press('Remove entry');
    const confirm=button('Confirm removal');
    let pending;
    try {
      h.flushSync(()=>{pending=confirm();});
      await v.flush();
      assert.ok(received,'The fixture must have received the actual command before Cancel');
      assert.equal(writes(v).length,1);
      const before=reviews();
      await v.press('Cancel');
      assert.equal(ruleStatus('Confirm removal'),false);
      if(outcome==='route'){await v.open('KnowledgeShelf');assert.equal(routeName,'KnowledgeShelf');}
      if(outcome==='session'){await v.act(()=>v.mount.authEvent(null));assert.equal(v.mount.club().me,null);}
      const retired=outcome==='route' || outcome==='session';
      if(retired)assert.doesNotMatch(text(),/Check chain slack/);
      response.resolve();await pending;await v.flush();
      await v.act(confirm);
      assert.equal(writes(v).length,1,'A retained confirmation cannot send another removal');
      if(retired){
        assert.equal(reviews(),before,'A retired review cannot reconcile into a new route or session');
        assert.doesNotMatch(text(),/Check chain slack|Result unconfirmed|This attempt made no change/);
        assert.equal(ruleStatus('Remove entry'),false);
      }else if(outcome==='applied'){
        assert.equal(reviews(),before+1,'The applied removal requires one exact report reload');
        assert.ok(v.source().revision()>initialRevision,'The confirmed removal must advance its source');
        assert.match(text(),/Unavailable/);
        assert.doesNotMatch(text(),/Check chain slack/);
        for(const label of ['Remove entry','Confirm removal','Dismiss report'])assert.equal(ruleStatus(label),false);
      }else if(outcome==='day'){
        assert.equal(reviews(),before+1,'The provider checks the report once after the confirmed day rollback');
        assert.match(text(),/This attempt made no change/);
        assert.doesNotMatch(text(),/Check chain slack|Result unconfirmed/);
        assert.equal(ruleStatus('Remove entry'),false);
        await v.press('Refresh');assert.equal(reviews(),before+2);assert.ok(ruleStatus('Remove entry'));
      }else{
        assert.equal(reviews(),before);
        assert.match(text(),/Result unconfirmed/);assert.doesNotMatch(text(),/This attempt made no change/);
        assert.equal(ruleStatus('Retry this attempt'),false);
      }
    } finally {response.resolve();}
  });
}
async function entryDayOtherControl(held){
  let remaining=0,reads=0,opens=0;assign=()=>{opens++;};
  const reply=(name,args,fallback)=>{
    if(name==='knowledge_shelf_entry'){reads++;if(remaining>0){remaining--;return {status:'club_day_changed'};}}
    return fallback();
  };
  await mounted({direct:true,start:'KnowledgeEntry',params:exactEntry,reply},async v=>{
    const report=button('Incorrect or out of date'),auth=dbHost.supabase().auth,original=auth.getSession,session=blocker();
    let holdNext=held,paused=false;
    auth.getSession=async function(...args){if(holdNext){holdNext=false;paused=true;await session.promise;}return original.apply(this,args);};
    try{
      if(held){h.flushSync(()=>{void report();});await v.flush();assert.ok(paused);assert.equal(writes(v).length,0);}
      const before=reads;remaining=2;await v.press('Open reference');
      assert.match(text(),/The club day changed. Refresh to check again/);assert.equal(reads,before+2);assert.equal(opens,0);
      await v.act(report);
      assert.equal(writes(v).length,0,'An entry report cannot use the expired source view');
      await v.act(()=>v.source().retire());assert.equal(reads,before+2,'Source updates cannot acknowledge the displayed day change');assert.ok(ruleStatus('Refresh'));
      await v.press('Refresh');assert.equal(reads,before+3);await v.act(report);
      session.resolve();await v.flush();assert.equal(writes(v).length,0,'A previous choice cannot gain the refreshed view’s authority');
      await v.press('Incorrect or out of date');assert.deepEqual(writes(v),[{operation:'report',entryId:ids.entry,expectedRevision:1,concern:'Incorrect or out of date'}]);
    }finally{session.resolve();auth.getSession=original;}
  });
}
async function officerDayOtherControl(action){
  let remaining=0,reads=0;
  const reply=(name,args,fallback)=>{
    if(name==='knowledge_shelf_review_report'){reads++;if(remaining>0){remaining--;return {status:'club_day_changed'};}}
    return fallback();
  };
  await mounted({direct:true,start:'KnowledgeReport',params:{reportId:ids.report},reply},async v=>{
    const label=action==='inspect'?'Remove entry':'Dismiss report',old=button(label),before=reads;
    remaining=2;await v.press('Remove entry');
    assert.match(text(),/The club day changed. Refresh to check again/);assert.equal(reads,before+2);
    await v.act(old);assert.equal(reads,before+2,'The previous officer control must not start another read');assert.equal(writes(v).length,0);
    await v.press('Refresh');assert.equal(reads,before+3);await v.act(old);assert.equal(reads,before+3);
    const start=v.calls.length;await v.press(label);
    if(action==='inspect'){assert.equal(reads,before+4);assert.ok(ruleStatus('Confirm removal'));await v.press('Confirm removal');}
    else assert.deepEqual(v.calls.slice(start).filter(c=>c.name==='knowledge_shelf_review_report' || c.name==='knowledge_shelf_command').map(c=>c.name),
      ['knowledge_shelf_review_report','knowledge_shelf_command','knowledge_shelf_review_report'],'Fresh Dismiss rechecks, writes, then reloads the acknowledged source');
    assert.equal(writes(v).length,1);assert.equal(writes(v)[0].operation,action==='inspect'?'remove':'dismiss');
  });
}

async function cancelledRemovalCase(during){
  let pause;
  const reply=async(name,args,fallback)=>{if(name==='knowledge_shelf_review_report' && pause)await pause.promise;return fallback();};
  await mounted({direct:true,start:'KnowledgeReport',params:{reportId:ids.report},reply},async v=>{
    await v.press('Remove entry');const remove=button('Confirm removal'),cancel=button('Cancel');
    if(during){pause=blocker();h.flushSync(()=>{void remove();});await v.flush();}
    await v.act(cancel);
    if(during){const hold=pause;pause=null;hold.resolve();await v.flush();}
    else await v.act(remove);
    assert.equal(writes(v).length,0,'Cancelled inspection must not remove');
    await v.press('Remove entry');const fresh=button('Confirm removal');await v.act(remove);
    assert.equal(writes(v).length,0,'A later inspection cannot revive a cancelled confirmation');
    await v.act(fresh);await v.act(fresh);assert.equal(writes(v).length,1);assert.equal(writes(v)[0].operation,'remove');
  });
}
async function androidWindowCase(before){
  let opens=0,reads=0,hold;
  sheetOpen=async()=>{opens++;return {type:'opened'};};
  const reply=async(name,args,fallback)=>{if(name==='knowledge_shelf_entry'){reads++;if(hold)await hold.promise;}return fallback();};
  await mounted({platform:'android',direct:true,start:'KnowledgeEntry',params:exactEntry,reply},async v=>{
    if(before)hold=blocker();
    const press=button('Open reference');h.flushSync(()=>{void press();});await v.flush();
    assert.equal(reads,2);assert.equal(opens,before?0:1);
    await v.act(()=>h.os.emit('blur'));
    if(before){const p=hold;hold=null;p.resolve();await v.flush();assert.equal(opens,0,'Blur during verification cannot dispatch');}
    assert.equal(h.native.AppState.currentState,'active');assert.doesNotMatch(text(),/Check chain slack/);
    await v.act(()=>h.os.emit('focus'));assert.equal(reads,3,'Android window focus requires a new exact source read');
    assert.match(text(),/Check chain slack/);assert.equal(opens,before?0:1);await v.act(press);assert.equal(opens,before?0:1);
  });
}
async function currentEntryDayCase(form){
  let stage='changed',reads=0;
  const reply=(name,args,fallback)=>{
    if(name!=='knowledge_shelf_entry')return fallback();
    reads++;
    if(stage==='changed')return {status:'changed'};
    if(stage==='day')return {status:'club_day_changed'};
    return ownerEntry();
  };
  await mounted({direct:true,start:form?'KnowledgeContribution':'KnowledgeEntry',params:exactEntry,reply},async v=>{
    const stale=button('Read current entry');stage='day';await v.act(stale);assert.equal(reads,3);assert.match(text(),/The club day changed/);
    stage='ready';await v.act(stale);assert.equal(reads,3);await v.press('Refresh');assert.equal(reads,4);
    assert.match(text(),form?/What did you correct/ : /Check chain slack/);
  });
}
async function entryDayCase(action){
  let remaining=0,reads=0,opens=0;assign=()=>{opens++;};
  const reply=(name,args,fallback)=>{
    if(name==='knowledge_shelf_entry'){reads++;if(remaining>0){remaining--;return {status:'club_day_changed'};}return ownerEntry();}
    return fallback();
  };
  const correct=action==='correct';
  await mounted({direct:true,start:correct?'KnowledgeContribution':'KnowledgeEntry',params:exactEntry,reply},async v=>{
    if(correct){await v.field('What did you correct?','Check the wording');await v.press('Review correction');}
    if(action==='withdraw')await v.press('Withdraw');
    const initial=reads;remaining=2;
    const stale=button(correct?'Confirm correction':action==='withdraw'?'Yes, withdraw':'Open reference');await v.act(stale);
    assert.equal(reads-initial,2,'Do not start a third read on an exhausted day check');
    assert.match(text(),/The club day changed. Refresh to check again/);
    assert.equal(opens,0);assert.equal(writes(v).length,0);
    await v.act(stale);assert.equal(reads-initial,2,'A retired handler cannot bypass explicit Refresh');
    await v.press('Refresh');assert.equal(reads-initial,3);assert.equal(writes(v).length,0);
  });
}
function roadDirectory(data){
  const actor=data.members[0].id;
  const seat={...data.positions[0],id:ids.file,memberId:actor,chapterId:null,role:'nec_chair',endedOn:null,covers:null,actingUntil:null};
  return {...data,positions:[seat],roadRules:[{number:3,body:'Approved road reading sample.',changes:'Clarified club hand signals.',fresh:true,publishedAt:at,publishedBy:actor}],roadRulesSignoffs:[]};
}
async function restrictedLibrary(v){
  await v.press('Browse the Knowledge shelf');
  const library=[...nodes.values()].find(n=>n.kind==='Pressable' && n.props.accessibilityRole==='button' && words(n)==='Open the Club documents library');
  assert.ok(library);await v.act(library.props.onPress);assert.equal(routeName,'Documents');
}
async function readGuide(v){
  await v.act(pressLike('Illustrated Road Rules'));assert.equal(routeName,'RoadRulesGuide');assert.match(text(),/Illustrated Road Rules/);
  const guide=pkg('./src/domain/roadRulesGuide');const rule=guide.GUIDE_RULES[0],diagram=guide.DIAGRAMS[0];
  await v.act(pressLike(rule.title));assert.equal(routeName,'RoadRulesRule');assert.equal(snapshot.routes[snapshot.index].params.number,rule.number);await v.back();
  await v.act(pressLike('See all'));assert.equal(routeName,'RoadRulesDiagrams');
  await v.act(pressLike(guide.diagramLabel(diagram)));assert.equal(routeName,'RoadRulesDiagram');assert.equal(snapshot.routes[snapshot.index].params.id,diagram.id);
  await v.back();await v.back();assert.equal(routeName,'RoadRulesGuide');
  await v.back();assert.equal(routeName,'RoadRules');
}
async function agreedGuide(){await mounted({start:'RoadRules',directory:roadDirectory},readGuide);}
async function consentRoadRules(){
  await mounted({start:'PostingRulesGate',profile:{postingRulesAcceptedOn:null},directory:roadDirectory},async v=>{
    await restrictedLibrary(v);await v.act(pressLike('Road Rules'));assert.equal(routeName,'RoadRules');
    assert.equal(v.mount.club().me.postingRulesAcceptedOn,null);assert.match(text(),/Version 3/);assert.match(text(),/Approved road reading sample/);
    for(const label of ['Publish a new version','Sign the Road Rules','Adopt the Road Rules']) assert.equal(ruleStatus(label),false);
    for(const name of ['EditRoadRules','RoadRulesSignoffs','Tabs','NewDocument','MemberDetail'])assert.ok(!snapshot.routeNames.includes(name));
    await readGuide(v);await v.back();assert.equal(routeName,'Documents');
  });
}
async function publisherLibrary(restricted){
  const opts=restricted?{start:'PostingRulesGate',profile:{postingRulesAcceptedOn:null}}:{start:'Documents'};
  await mounted({...opts,directory:roadDirectory},async v=>{
    if(restricted){await restrictedLibrary(v);assert.equal(ruleStatus('Add a document'),false,'The restricted library must omit Add a document');assert.ok(!snapshot.routeNames.includes('NewDocument'));}
    else{await v.press('Add a document');assert.equal(routeName,'NewDocument');}
  });
}
async function roadSign(retire){
  // The base harness supplies its directory loader only. Keep the actual signing helpers for this mounted action.
  const liveModule=h.req.resolve('./liveData'),cached=require.cache[liveModule];
  delete require.cache[liveModule];const live=h.req('./liveData');require.cache[liveModule]=cached;
  Object.assign(cached.exports,{reloadOnNewerVersion:live.reloadOnNewerVersion,signRoadRulesArgs:live.signRoadRulesArgs,
    isRoadRulesVersionRefusal:live.isRoadRulesVersionRefusal});
  let consent='2026-12-01',signs=0;
  const directory=data=>({...roadDirectory(data),members:data.members.map(m=>({...m,postingRulesAcceptedOn:consent}))});
  const legacyRpc=(name,args)=>{if(name==='sign_road_rules'){assert.equal(args.p_version,3);signs++;return {data:null,error:null};}return null;};
  await mounted({start:'RoadRules',directory,legacyRpc},async v=>{
    assert.match(text(),/Approved road reading sample/);const stale=button('Sign the Road Rules');
    if(retire){consent=null;await v.act(()=>v.mount.club().refresh());assert.equal(v.mount.club().me.postingRulesAcceptedOn,null);}
    await v.act(stale);assert.equal(signs,retire?0:1,retire?'A sign control from the previous consent state must not dispatch':'A current sign control must reach the actual sign RPC: '+text());
  });
}
async function partialChatCase(remove){
  let fail=true,chatOpen=true,fetches=0;const decisions=[];
  const chatRow={id:ids.report,reason:'Check message',created_at:at,reporter_id:ids.entry,
    message:{id:ids.file,conversation_id:ids.entry,author_id:ids.file,body:'A reported chat message',media_count:0,created_at:at},
    chat:{id:ids.entry,kind:'direct',created_at:at}};
  const legacyRpc=(name,args)=>{
    if(name==='chat_reports')return {data:chatOpen?[chatRow]:[],error:null};
    if(name==='resolve_report'){decisions.push(args);chatOpen=false;return {data:null,error:null};}
    return null;
  };
  const reply=(name,args,fallback)=>{if(name==='content_reports_v2'){fetches++;if(fail)throw Error('Content queue offline');}return fallback();};
  await mounted({start:'ChatReports',reply,legacyRpc},async v=>{
    assert.match(text(),/A reported chat message/);assert.doesNotMatch(text(),/All clear/);
    const stale=button('Leave it up');
    if(remove){await v.act(()=>v.source().retire());await v.act(stale);assert.equal(decisions.length,0);
      await v.press('Remove the message');await v.press('Yes, remove it');}
    else await v.act(stale);
    assert.deepEqual(decisions,[{p_report:ids.report,p_remove:remove}]);assert.doesNotMatch(text(),/A reported chat message|All clear/);
    const before=fetches;fail=false;await v.press('Retry');assert.ok(fetches>before);assert.match(text(),/All clear/);
  });
}

const readerDocument=fixture.rows[0].documentId, inForce=fixture.rows[0].versionId, awaiting=ids.entry;
const sourceVersions=[
  {id:awaiting,number:2,label:'P2',publishedAt:at,approvingBody:null,approvedOn:null,commencesOn:null},
  {id:inForce,number:1,label:'P1',publishedAt:at,approvingBody:'nec',approvedOn:'2026-12-01',commencesOn:'2026-12-02'},
];
function readerModel(version,privileged){
  const selected=sourceVersions.find(x=>x.id===version);assert.ok(selected);
  const isAwaiting=version===awaiting;
  return ready({clubDay:'2026-12-04',documentId:readerDocument,documentKind:'policy',title:'Checked reader policy',chapterLabel:null,
    asksSignOff:true,reviewMonths:null,reviewedOn:null,selected:{...selected,body:isAwaiting?'Awaiting source body':'In-force source body',whatChanged:'',freshSignOff:true,publisherLabel:null},
    versions:sourceVersions.map(x=>({...x,state:x.id===awaiting?'awaiting':'in_force'})),state:isAwaiting?'awaiting':'in_force',inForceId:inForce,
    banner:isAwaiting?null:{kind:'newer',targetId:awaiting,state:'awaiting'},signStatus:'unsigned',signedAt:null,canSave:true,canSign:!isAwaiting,
    publisher:privileged?{currentVersionId:inForce,reviewDueOn:null,reviewStatus:null,asked:2,signed:0,canPublish:true,canRecordApproval:isAwaiting,canReview:false,canShowSignoffs:true}:null});
}
async function readerDayAuthority(writeDay){
  let dayReads=0,rollWrite=writeDay,signed=false;
  const reply=(name,args,fallback)=>{
    if(name==='knowledge_shelf_document'){
      if(dayReads){dayReads--;return {status:'club_day_changed'};}
      const response=readerModel(args.p_version,true);
      if(signed){response.value.signedAt=at;response.value.signStatus='signed';response.value.publisher.signed=1;}
      return response;
    }
    if(name==='knowledge_shelf_command'){assert.equal(args.p_request.operation,'sign');
      if(rollWrite){rollWrite=false;return {status:'club_day_changed'};}
      signed=true;return {status:'applied'};
    }
    return fallback();
  };
  await mounted({start:'Document',params:{id:readerDocument,version:inForce,source:'knowledge'},reply},async v=>{
    const sign=pressLike('Sign Checked reader policy'),publish=button('Publish a new version');
    if(writeDay)await v.act(sign);else{dayReads=2;await v.press('Save for later');}
    assert.match(text(),writeDay?/This attempt made no change/:/The club day changed. Refresh to check again/);
    const calls=v.calls.length;await v.act(sign);await v.act(publish);
    const attempted=v.calls.slice(calls).map(c=>c.name).filter(name=>name!=='member_bookmarks' && name!=='member_saved_collections');
    assert.deepEqual(attempted,[]);assert.equal(routeName,'Document');assert.equal(writes(v).length,writeDay?1:0);
    await v.press('Refresh');const start=v.calls.length;await v.act(pressLike('Sign Checked reader policy'));
    const checked=v.calls.slice(start).filter(c=>c.name.startsWith('knowledge_shelf_'));
    assert.deepEqual(checked.map(c=>c.name),['knowledge_shelf_document','knowledge_shelf_command','knowledge_shelf_document','knowledge_shelf_document'],
      'Fresh Sign must reach the checked command and both the acknowledged refresh and the new reader');
    assert.ok(checked.filter(c=>c.name==='knowledge_shelf_document').every(c=>c.args.p_document===readerDocument && c.args.p_version===inForce));
    assert.ok(signed);assert.match(text(),/Signed on 01\/12\/2026/);assert.equal(writes(v).length,writeDay?2:1);
  });
}
async function readerAuthority(action){
  const settings={
    save:['Save for later',null],publish:['Publish a new version','PublishDocument'],
    approval:['Record P2’s approval','DocumentApproval'],signoffs:['Who’s signed','DocumentSignoffs'],
  };
  const [label,destination]=settings[action],params={id:readerDocument,version:awaiting,source:'knowledge'};
  const saveWrites=v=>v.calls.filter(x=>x.name==='set_member_bookmark');
  let hold,allowed=true;
  const reply=async(name,args,fallback)=>{
    if(name==='knowledge_shelf_document'){
      assert.equal(args.p_document,readerDocument);
      if(hold){const p=hold;hold=null;await p.promise;}
      if(!allowed && action==='save')return missing;
      return readerModel(args.p_version,allowed);
    }
    if(name==='set_member_bookmark')return null;
    return fallback();
  };
  await mounted({start:'Document',params,reply},async v=>{
    const control=()=>pressLike(label);
    assert.match(text(),/Awaiting source body/);const denied=control();allowed=false;await v.act(denied);
    assert.equal(routeName,'Document');assert.equal(saveWrites(v).length,0);
    assert.ok(v.calls.filter(x=>x.name==='knowledge_shelf_document').length>=2);
    if(action==='save')assert.match(text(),/Unavailable/);else assert.ok(!text().includes(label));
    allowed=true;await v.act(()=>v.source().retire());const stale=control();
    const pending=blocker();hold=pending;h.flushSync(()=>{void stale();});await v.flush();
    assert.equal(hold,null,'Tapped control must have reached its exact recheck');
    await v.act(()=>v.source().retire());pending.resolve();await v.flush();
    assert.equal(routeName,'Document');assert.equal(saveWrites(v).length,0);
    const reads=v.calls.filter(x=>x.name==='knowledge_shelf_document').length;
    await v.act(stale);assert.equal(v.calls.filter(x=>x.name==='knowledge_shelf_document').length,reads);
    await v.act(control());assert.equal(v.calls.filter(x=>x.name==='knowledge_shelf_document').length,reads+1);
    if(destination){assert.equal(routeName,destination);assert.deepEqual(snapshot.routes[snapshot.index].params,
      action==='approval'?{versionId:awaiting}:{id:readerDocument});}
    else{assert.equal(saveWrites(v).length,1);assert.deepEqual(saveWrites(v)[0].args,{p_kind:'document',p_target:readerDocument,p_saved:true});}
  });
}
async function awaitingSelection(){
  const reply=(name,args,fallback)=>name==='knowledge_shelf_document'?readerModel(args.p_version,true):fallback();
  await mounted({start:'Document',params:{id:readerDocument,version:inForce,source:'knowledge'},reply},async v=>{
    assert.match(text(),/In-force source body/);
    await v.act(pressLike('P2 Awaiting approval'));
    assert.equal(snapshot.routes[snapshot.index].params.version,awaiting);assert.match(text(),/AWAITING APPROVAL/);
    assert.match(text(),/Awaiting source body/);assert.doesNotMatch(text(),/In-force source body/);assert.ok(ruleStatus('Record P2’s approval'));
  });
}
const wireDocument={id:readerDocument,chapter_id:null,kind:'policy',title:'Ordinary reader policy',asks_sign_off:false,review_months:null,
  reviewed_on:null,created_by:null,created_at:at};
function wireVersion(id,number,label){return {id,document_id:readerDocument,number,label,what_changed:'',fresh_sign_off:false,
  approving_body:'nec',approved_on:'2026-11-01',commences_on:'2026-11-02',published_by:null,published_at:at};}
async function ordinaryBodyCase(){
  const current=wireVersion(inForce,1,'Ordinary v1');
  const library=pkg('./src/data/documentsLive').toDocuments({documents:[wireDocument],versions:[current],signoffs:[]},{});
  let attempts=0;
  const legacyRpc=(name,args)=>{
    if(name!=='document_body')return null;
    assert.equal(args.p_version,inForce);return {data:++attempts===1?null:'Recovered ordinary body',error:null};
  };
  await mounted({start:'Document',params:{id:readerDocument},legacyRpc,directory:data=>({...data,...library})},async v=>{
    assert.match(text(),/Couldn’t load the text/);await v.press('Try again');
    assert.match(text(),/Recovered ordinary body/);assert.equal(attempts,2);
    assert.equal(v.calls.filter(x=>x.name==='knowledge_shelf_document').length,0);
  });
}
async function savedCurrentCase(){
  const target={title:'Saved current policy',excerpt:null,conversation_id:null,archived:false,version_id:awaiting};
  const library={documents:[wireDocument],versions:[wireVersion(awaiting,2,'Saved v2'),wireVersion(inForce,1,'Saved v1')],signoffs:[]};
  const reply=(name,args,fallback)=>{
    if(name==='member_bookmarks')return [{kind:'document',target_id:readerDocument,saved_at:at,target}];
    if(name==='member_bookmark_target')return target;
    if(name==='member_bookmark_content')return {kind:'document',target_id:readerDocument,target,library,version_id:awaiting,body:'Current body from Saved'};
    return fallback();
  };
  await mounted({start:'Document',params:{id:readerDocument,saved:true},reply},async v=>{
    assert.match(text(),/Current body from Saved/);assert.match(text(),/Saved v2 \(number 2\)/);
    const opens=v.calls.filter(x=>x.name==='member_bookmark_content');
    assert.ok(opens.length);assert.equal(opens[0].args.p_version,null);
    assert.ok(opens.every(x=>x.args.p_target===readerDocument&&(x.args.p_version===null||x.args.p_version===awaiting)));
    assert.equal(v.calls.filter(x=>x.name==='knowledge_shelf_document').length,0);
  });
}

async function ownerWorkerCase() {
  const members=[{fixtureRole:'owner',id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    sessionId:'20000000-0000-4000-8000-000000000002',roadName:'Owner',fullName:'Fixture Owner'}];
  const targets={entryId:ids.entry,revision:1};
  let applied=false,readsAfter=0,writes=0;
  const owner={
    read:()=>({ordinary:[],knowledge:{status:'ready',rows:[]}}),
    entry:async(id,revision)=>{
      assert.equal(id,targets.entryId);assert.equal(revision,targets.revision);
      if(applied){await wait();readsAfter++;return missing;}
      return ready({...sample,note:'Current synthetic tip',actions:{canCorrect:true,canWithdraw:true,canReport:false}});
    },
    knowledgeCommand:async command=>{
      assert.equal(command.operation,'withdraw');writes++;
      await new Promise(resolve=>setTimeout(resolve,125));
      applied=true;return {status:'applied'};
    },
  };
  await withdrawAsOwner({members,owner},targets);
  assert.equal(writes,1);assert.ok(applied);assert.ok(readsAfter>0,'A fresh entry read must finish after the confirmed write');
  applied=false;
  owner.knowledgeCommand=async()=>({status:'unavailable'});
  await assert.rejects(withdrawAsOwner({members,owner},targets),/Checked withdrawal returned \{"status":"unavailable"\}/);
  owner.knowledgeCommand=async()=>{throw Error('Synthetic owner transport failure');};
  await assert.rejects(withdrawAsOwner({members,owner},targets),/Synthetic owner transport failure/);
}
function reviewControls(){return [...nodes.values()].filter(n=>n.kind==='Pressable' && words(n)==='Review report');}
async function openReviewCard(v,index) {
  const control=reviewControls()[index];assert.ok(control,'Expected mounted Review report');
  await v.act(control.props.onPress);assert.equal(routeName,'KnowledgeReport');
  return snapshot.routes[snapshot.index].params.reportId;
}
async function remainingQueue(v,targets) {
  for(const id of targets.reportIds) {
    await v.open('KnowledgeReport',{reportId:id});await v.act(()=>v.source().retire());
    assert.ok(text().split('\n').includes('Unavailable'));assert.doesNotMatch(text(),/Current synthetic tip|Reported revision/);
    for(const label of ['Dismiss report','Remove entry','Confirm removal'])assert.equal(ruleStatus(label),false);
  }
  await v.open('ChatReports');assert.equal(reviewControls().length,1,'Only the unrelated mounted card survives');
  assert.equal(await openReviewCard(v,0),targets.unrelatedReportId);
  assert.ok(ruleStatus('Dismiss report'));assert.ok(ruleStatus('Remove entry'));
}
async function queueSurvivorCase(){
  const targets={reportIds:[ids.entry,ids.file],unrelatedReportId:ids.report};
  const reply=(name,args,fallback)=>{
    if(name==='content_reports_v2')return {ordinary:[],knowledge:{status:'ready',rows:[{id:ids.report,kind:'knowledge_entry',reportedRevision:1,concern:'Posting rules concern',createdAt:at}]}};
    if(name==='knowledge_shelf_review_report' && args.p_report!==ids.report)return missing;
    return fallback();
  };
  await mounted({start:'ChatReports',reply},v=>remainingQueue(v,targets));
}
async function runKnowledgeShelfMounted(bridge) {
  await mounted({bridge,role:'officer'},async v=>{
    await v.press('Knowledge shelf');assert.match(text(),/file names/);assert.ok(v.calls.some(c=>c.name==='knowledge_shelf_page'));
    await v.open('ChatReports');assert.ok(v.calls.some(c=>c.name==='content_reports_v2'));
    assert.match(text(),/Snapshot other/);assert.match(text(),/Snapshot owner/);assert.equal(ruleStatus('Review report'),true);
    await v.act(button('Leave it up'));assert.ok(!text().includes('Snapshot other'));
    const targets=bridge.mounted.prepareWithdrawal();await v.act(()=>v.source().retire());
    assert.equal(reviewControls().length,3);const mountedIds=[];
    for(let i=0;i<3;i++){mountedIds.push(await openReviewCard(v,i));await v.back();}
    assert.deepEqual(mountedIds.sort(),[...targets.reportIds,targets.unrelatedReportId].sort());
    await v.open('KnowledgeReport',{reportId:targets.reportIds[0]});
    await bridge.mounted.withOwnerOfficerBlock(async()=>{await v.act(()=>v.source().retire());assert.match(text(),/Current revision/);});
    await bridge.mounted.withSuspendedMember('owner',async()=>{await v.act(()=>v.source().retire());assert.match(text(),/Entry unavailable/);assert.ok(ruleStatus('Dismiss report'));});
    await v.act(()=>v.source().retire());await v.press('Remove entry');const stale=button('Confirm removal');
    await bridge.mounted.withOfficerSeatEnded(async()=>{await v.act(()=>v.source().retire());assert.equal(ruleStatus('Dismiss report'),false);});
    await v.act(()=>v.source().retire());await v.press('Remove entry');const beforeWithdrawal=button('Confirm removal');
    const writes=v.calls.filter(c=>c.name==='knowledge_shelf_command').length;
    await withdrawAsOwner(bridge,targets);
    await v.act(beforeWithdrawal);await v.act(stale);assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_command').length,writes);
    await remainingQueue(v,targets);
    const queue=bridge.officer.read('content_reports_v2').knowledge.rows;
    assert.ok(targets.reportIds.every(id=>queue.every(x=>x.id!==id)));assert.ok(queue.some(x=>x.id===targets.unrelatedReportId));
  });
}
async function runKnowledgeShelfMountedClock(bridge) {
  const {setDay,armRollover,documentEvidence,documentIds:d}=bridge.mounted;
  setDay('D0');
  await mounted({bridge,role:'reader',directory:data=>({...data,documentSignoffs:[],positions:data.positions.length?[{...data.positions[0],memberId:bridge.members.find(m=>m.fixtureRole==='reader').id,role:'treasurer',chapterId:data.members[0].chapterId}]:[]})},async v=>{
    await v.press('Knowledge shelf');await documentRows(v);
    await v.open('Document',{id:d.policy,version:d.p1,source:'knowledge'});assert.match(text(),/Sibling body/);assert.ok(ruleStatus('Read the one in force (P2)'));assert.equal(ruleStatus('Publish a new version'),false);
    await v.press('Read the one in force (P2)');assert.match(text(),/bodyonlycobalt/);
    await v.open('Document',{id:d.procedure,version:d.p2,source:'knowledge'});assert.match(text(),/Unavailable/);assert.doesNotMatch(text(),/bodyonlycobalt|Sibling body/);
    await v.open('Document',{id:d.procedure,version:d.r1,source:'knowledge'});assert.match(text(),/COMMENCES 15\/12\/2026/);assert.equal(ruleStatus('Sign'),false);
    await v.open('Document',{id:d.policy,version:d.p2,source:'knowledge'});
    const starting=documentEvidence();armRollover('document',2);await v.act(pressLike('Sign '));
    assert.match(text(),/The club day changed. Refresh to check again./);
    assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_command').length,0);
    setDay('D0');await v.press('Refresh');armRollover('sign');await v.act(pressLike('Sign '));
    assert.match(text(),/This attempt made no change/);assert.equal(documentEvidence().readerP2Signs,starting.readerP2Signs);
    await v.press('Refresh');await v.act(pressLike('Read the one in force'));await v.act(pressLike('Sign '));
    assert.equal(documentEvidence().readerP3Signs,starting.readerP3Signs+1);assert.doesNotMatch(text(),/This attempt made no change/);
  });
  setDay('D0');
  await mounted({bridge,role:'officer',positions:[]},async v=>{
    await v.open('Document',{id:d.policy,version:d.p2,source:'knowledge'});
    assert.ok(ruleStatus('Mark reviewed, no change'));assert.match(text(),/of [0-9]+ signed/);await v.press('Mark reviewed, no change');
    armRollover('review');await v.press('Yes, reviewed today');assert.match(text(),/This attempt made no change/);
    await v.press('Refresh');await v.press('Mark reviewed, no change');await v.press('Yes, reviewed today');
    assert.equal(documentEvidence().reviewedOn,'2026-12-05');assert.match(text(),/Reviewed on 05\/12\/2026/);
  });
}
module.exports={runKnowledgeShelfMounted,runKnowledgeShelfMountedClock};
async function daySearchRecovery(retire){
  const actor='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const rows=Array.from({length:20},(_,i)=>({kind:'tip',entryId:'46000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
    revision:1,title:'Needle '+i,authorLabel:'Member',sharedAt:at,correctedAt:null}));
  let rollover=false;const requests=[];
  const reply=(name,args,fallback)=>{
    if(name!=='knowledge_shelf_page')return fallback();
    const q=args.p_request;requests.push(q);if(rollover)return {status:'club_day_changed'};
    const match=q.scope==='mine' && q.kind==='tip' && q.query==='needle';
    const digest=require('node:crypto').createHash('sha256').update(['ks1',actor,q.scope,q.query,q.kind].map(v=>Buffer.byteLength(v)+':'+v).join('')).digest('hex');
    return ready({scope:q.scope,kind:q.kind,query:q.query,clubDay:fixture.clubDay,canReadBoardFiles:false,
      rows:match?rows:[],nextCursor:match?'ks1|'+digest+'|'+at+'|2|'+Buffer.from(rows[19].entryId).toString('hex'):null});
  };
  await mounted({direct:true,start:'KnowledgeShelf',reply},async v=>{
    await v.press('Your contributions');await v.press('Member tips');await v.field('Find','needle');await v.press('Find');
    assert.match(text(),/Needle 19/);await v.field('Find','unsubmitted words');
    const before=requests.length;rollover=true;await v.press('More');
    assert.equal(requests.length,before+2);assert.ok(requests.at(-1).cursor);assert.match(text(),/The club day changed/);
    rollover=false;
    if(retire==='source'){await v.act(()=>v.source().retire());assert.ok(ruleStatus('Refresh'));assert.equal(requests.length,before+2);}
    if(retire==='session'){
      const member=v.mount.club().me.id, prior=v.calls.filter(c=>c.name==='knowledge_shelf_page').at(-1).bearer;
      await v.act(()=>{v.mount.authEvent(null);v.mount.authEvent(member);});
      assert.notEqual(v.calls.filter(c=>c.name==='knowledge_shelf_page').at(-1).bearer,prior);
      assert.equal(v.mount.club().me.id,member);
    }
    await v.press('Refresh');const q=requests.at(-1);
    if(retire)assert.ok(requests.slice(before+2).every(request=>request.query==='' && request.scope==='shelf'));
    assert.deepEqual([q.scope,q.kind,q.query,q.cursor],retire?['shelf','all','',null]:['mine','tip','needle',null]);
    assert.equal(field('Find').value,retire?'':'needle');assert.doesNotMatch(text(),/unsubmitted words/);
    if(!retire)assert.match(text(),/Needle 19/);
  });
}

async function introducedShelf(agreed){
  const profile={approval:'approved',status:'introduced',postingRulesAcceptedOn:agreed?'2026-09-01':null};
  await mounted({start:agreed?'WhoCanHelp':'PostingRulesGate',profile},async v=>{
    await v.press(agreed?'Knowledge shelf':'Browse the Knowledge shelf');assert.equal(routeName,'KnowledgeShelf');
    assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_page').length,1);assert.match(text(),/The policy/);
    assert.equal(ruleStatus('Share a tip or reference'),agreed);
    assert.equal([...nodes.values()].filter(n=>n.kind==='Pressable' && (n.props.accessibilityLabel||words(n))==='Club documents').length,1);
    await v.press('Open the Club documents library');assert.equal(routeName,'Documents');
  });
}
async function versionSelection(firstReply,staleDay=false){
  const third=ids.file;
  const versions=[{...sourceVersions[0],id:third,number:3,label:'Third revision'}, {...sourceVersions[0],label:'Second revision'}, {...sourceVersions[1],label:'First revision'}];
  function model(id) {
    const v=versions.find(x=>x.id===id), latest=versions[0], r=readerModel(inForce,false).value;
    r.selected={...r.selected,...v,body:'Words for '+v.label};
    r.versions=versions.map(x=>({...x,state:x.id===inForce?'in_force':'awaiting'}));
    r.state=id===inForce?'in_force':'awaiting';r.canSign=id===inForce;
    r.banner=id===third?null:{kind:'newer',targetId:latest.id,state:'awaiting'};
    return ready(r);
  }

  const held=new Map([[awaiting,blocker()],[third,blocker()]]),started=[];
  const reply=async(name,args,fallback)=>{
    if(name!=='knowledge_shelf_document')return fallback();
    const id=args.p_version,hold=held.get(id);
    if(hold && !started.includes(id)){started.push(id);await hold.promise;}
    return staleDay && id===awaiting?{status:'club_day_changed'}:model(id);
  };
  await mounted({start:'Document',params:{id:readerDocument,version:inForce,source:'knowledge'},reply},async v=>{
    const list=pressLike('Second revision'),banner=button('Read Third revision');
    const earlierFirst=firstReply==='earlier';
    const [first,last]=earlierFirst?[list,banner]:[banner,list];
    const [firstId,lastId]=earlierFirst?[awaiting,third]:[third,awaiting];
    try {
      h.flushSync(()=>{void first();});await v.flush();h.flushSync(()=>{void last();});await v.flush();
      assert.deepEqual(started,[firstId,lastId]);
      held.get(earlierFirst?firstId:lastId).resolve();await v.flush();
      if(earlierFirst){assert.match(text(),/Words for First revision/);assert.equal(snapshot.routes[snapshot.index].params.version,inForce);
        assert.equal(v.calls.filter(c=>c.name==='knowledge_shelf_document').length,3,'A superseded answer cannot reload or consume a day retry');}
      held.get(earlierFirst?lastId:firstId).resolve();await v.flush();
      assert.equal(snapshot.routes[snapshot.index].params.version,lastId);
      assert.ok(text().includes(earlierFirst?'Words for Third revision':'Words for Second revision'));
      assert.doesNotMatch(text(),/The club day changed/);
    }finally{for(const gate of held.values())gate.resolve();}
  });
}
async function referenceSiblingCase(fails,action){
  const owner=action==='withdraw',gate=blocker();
  let pendingRead=false,entered=false,opened=0;
  assign=()=>{opened++;if(fails)throw Error('Fixture assignment failed');};
  const reply=async(name,args,fallback)=>{
    if(name!=='knowledge_shelf_entry')return fallback();
    if(pendingRead){pendingRead=false;entered=true;await gate.promise;}
    return owner?ownerEntry():fallback();
  };
  await mounted({direct:true,start:'KnowledgeEntry',params:exactEntry,reply},async v=>{
    const correct=owner?button('Correct'):null,open=button('Open reference');
    const auth=dbHost.supabase().auth,original=auth.getSession;let holdSession=false;
    auth.getSession=async function(...args){if(holdSession){holdSession=false;entered=true;await gate.promise;}return original.apply(this,args);};
    try{
      if(owner)await v.press('Withdraw');
      const oldAction=button(owner?'Yes, withdraw':'Incorrect or out of date');
      if(owner)pendingRead=true;else holdSession=true;
      h.flushSync(()=>{void oldAction();});await v.flush();assert.ok(entered);
      await v.act(open);assert.equal(opened,1);assert.match(text(),fails?/Couldn’t load/:/Checking/);
      gate.resolve();await v.flush();await v.act(oldAction);if(correct)await v.act(correct);
      assert.equal(routeName,'KnowledgeEntry');assert.equal(writes(v).length,0);assert.doesNotMatch(text(),/Check chain slack/);
      if(fails)await v.press('Retry');else await v.act(()=>page.dispatchEvent(new Event('pageshow')));
      assert.match(text(),/Check chain slack/);await v.act(oldAction);if(correct)await v.act(correct);
      assert.equal(routeName,'KnowledgeEntry');assert.equal(writes(v).length,0);
      if(owner){await v.press('Correct');assert.equal(routeName,'KnowledgeContribution');}
      else{await v.press('Incorrect or out of date');assert.equal(writes(v).length,1);}
    }finally{gate.resolve();auth.getSession=original;}
  });
}
async function historicalReference(){
  await mounted({direct:true,start:'KnowledgeContribution'},async v=>{
    await v.press('Member reference');await v.field('Title','Old notes');await v.field('Source or publisher','Club archive');
    await v.field('HTTPS link','https://example.org/archive');
    await v.field('Source dated (optional)','31/02/0999');await v.press('Review before sharing');
    assert.match(text(),/Check the title/);assert.equal(ruleStatus('Share with members'),false);
    await v.field('Source dated (optional)','05/12/0999');await v.press('Review before sharing');
    assert.ok(text().includes('Source dated 05/12/0999'));await v.press('Share with members');
    assert.equal(writes(v).length,1);assert.equal(writes(v)[0].draft.sourceDate,'0999-12-05');
  });
}

const tests={
  'day-search':()=>daySearchRecovery(false),'day-search-retired':()=>daySearchRecovery('source'),
  'day-search-session':()=>daySearchRecovery('session'),
  'introduced-agreed':()=>introducedShelf(true),
  'introduced-consent':()=>introducedShelf(false),
  'version-earlier':()=>versionSelection('earlier'),
  'version-newest':()=>versionSelection('newest'),
  'version-stale-day':()=>versionSelection('earlier',true),
  'sibling-success':()=>referenceSiblingCase(false,'withdraw'),
  'sibling-failure':()=>referenceSiblingCase(true,'withdraw'),
  'sibling-report':()=>referenceSiblingCase(true,'report'),
  'historical-reference':historicalReference,
  'day-reader-recheck':()=>readerDayAuthority(false), 'day-reader-command':()=>readerDayAuthority(true),
  'cancel-session':cancelledRemovalSession,
  'cancel-sent-applied':()=>cancelledRemovalAfterDispatch('applied'),
  'cancel-sent-lost':()=>cancelledRemovalAfterDispatch('lost'),
  'cancel-sent-day':()=>cancelledRemovalAfterDispatch('day'),
  'cancel-sent-route':()=>cancelledRemovalAfterDispatch('route'),
  'cancel-sent-session':()=>cancelledRemovalAfterDispatch('session'),
  'day-cross-report':()=>entryDayOtherControl(false),
  'day-pending-report':()=>entryDayOtherControl(true),
  'day-officer-inspect':()=>officerDayOtherControl('inspect'),
  'day-officer-dismiss':()=>officerDayOtherControl('dismiss'),
  'reader-save':()=>readerAuthority('save'),
  'reader-publish':()=>readerAuthority('publish'),
  'reader-approval':()=>readerAuthority('approval'),
  'reader-signoffs':()=>readerAuthority('signoffs'),
  'reader-awaiting':awaitingSelection,
  'reader-null-body':ordinaryBodyCase,
  'saved-current':savedCurrentCase,
  'restricted-publisher':()=>publisherLibrary(true), 'agreed-publisher':()=>publisherLibrary(false), 'retired-road-sign':()=>roadSign(true), 'agreed-road-sign':()=>roadSign(false), 'agreed-guide':agreedGuide,
  'queue-survivor':queueSurvivorCase,
  'retired-create':()=>previewCase('create'),
  'retired-correction':()=>previewCase('correct'),
  'unconfirmed-share':()=>previewCase('create',true),
  'cancel-removal':()=>cancelledRemovalCase(false),
  'cancel-delayed':()=>cancelledRemovalCase(true),
  'android-lookup-blur':()=>androidWindowCase(true),
  'android-return':()=>androidWindowCase(false),
  'day-current-entry':()=>currentEntryDayCase(false), 'day-current-form':()=>currentEntryDayCase(true),
  'day-reference':()=>entryDayCase('reference'),
  'day-withdraw':()=>entryDayCase('withdraw'),
  'day-correct':()=>entryDayCase('correct'),
  'consent-road-rules':consentRoadRules,
  'partial-chat-dismiss':()=>partialChatCase(false),
  'partial-chat-remove':()=>partialChatCase(true),
  'owner-worker':ownerWorkerCase,restart:lostShareAndRestart,queue:mixedQueueCase,shelf:shelfCases,navigation:navigationCases,documents:documentCases,entries:entryCases,reports:reportCases,demo:demoCases,
  'handoff-web':()=>handoffCases('web'),'handoff-ios':()=>handoffCases('ios'),'handoff-android':()=>handoffCases('android')};
if(require.main===module){if(process.argv[2]==='owner-withdrawal')ownerWorker();else tests[process.argv[2]]().catch(e=>{console.error(e);process.exitCode=1;});}
