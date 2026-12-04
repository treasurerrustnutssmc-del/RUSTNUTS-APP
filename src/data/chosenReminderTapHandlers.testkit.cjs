const h=require('./chosenRemindersProvider.testkit.cjs');
const assert=require('node:assert/strict');
const React=require('react');
/** @param {boolean} [follow] @param {boolean} [installedHook] */
function taps(follow=false,installedHook=false) {
  const original=globalThis.fetch;
  let reads=0, clears=0, reachable=true,accepted=true;
  /** @type {unknown[]} */ const requests=[];
  globalThis.fetch=async(_url,init)=>{reads++;if(!follow)throw Error('Tap performed a read without explicit screen entry');
    const args=JSON.parse(String(init?.body));requests.push(args);
    const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    return Response.json({memberId:id,consentEpoch:id,revision:0,service:false,borrowed:false,delivery:'held',tap:args.p_open_key?(accepted?'accepted':'unavailable'):'direct'});
  };
  h.native.Platform.OS='android';
  /** @type {any} */ let response=null;
  /** @type {((notice:any)=>void)|null} */ let incoming=null;
  const events=h.bus('Expo response');
  /** @type {string[]} */ const cleared=[];
  /** @param {string} id @param {Record<string,unknown>} data @param {string} [action] */
  function deliverData(id,data,action='open') {
    response={actionIdentifier:action,notification:{request:{identifier:id,content:{data}}}};
    events.emit('receive',response);
  }
  Object.assign(h.native,{
    View:h.boundary('View',true),Text:h.boundary('Text'),Pressable:h.boundary('Pressable',true),StyleSheet:{create:/** @param {any} x */x=>x},
    AccessibilityInfo:{isScreenReaderEnabled:async()=>false,isReduceMotionEnabled:async()=>false,announceForAccessibility:()=>{}},
    Easing:{out:()=>null},Animated:{View:h.boundary('Animated.View',true),Value:class {setValue(){} interpolate(){return 0;}},timing:()=>({start(){}})},
  });
  Object.assign(h.navigation,{getState:()=>({routeNames:reachable?['ChosenReminders']:['Pending']})});
  const emitter={getLastNotificationResponse:()=>response,
    addNotificationResponseReceivedListener:/** @param {(value:any)=>void} f */f=>({remove:events.on('receive',f)}),
    addNotificationResponseClearedListener:/** @param {()=>void} f */f=>({remove:events.on('clear',f)})};
  let useLatest=()=>response;
  if(installedHook) {
    const path=require('node:path');
    const hook=path.resolve('node_modules/expo-notifications/src/useLastNotificationResponse.ts');
    h.substitute(path.resolve('node_modules/expo-notifications/src/NotificationsEmitter.ts'),emitter);
    delete h.req.cache[h.req.resolve(hook)];
    useLatest=h.req(hook).useLastNotificationResponse;
  }
  h.substitute('expo-notifications',{...emitter,DEFAULT_ACTION_IDENTIFIER:'open',useLastNotificationResponse:useLatest,
    clearLastNotificationResponseAsync:async()=>{clears++;cleared.push(response?.notification.request.identifier);response=null;events.emit('clear');}});
  h.substitute('./foregroundNotifications',{presentIncoming:/** @param {any} f */f=>{incoming=f;return ()=>{incoming=null;};}});
  h.substitute('@expo/vector-icons',{Ionicons:()=>null});h.substitute('react-native-safe-area-context',{useSafeAreaInsets:()=>({top:0})});
  for(const name of ['./notificationTaps','../ui/IncomingBanner'])delete h.req.cache[h.req.resolve(name)];
  const {NotificationTaps}=h.req('./notificationTaps'),{IncomingBanner}=h.req('../ui/IncomingBanner');
  const originalNavigate=h.navigation.navigate;
  /** @type {Awaited<ReturnType<typeof h.mount>> | undefined} */ let mounted;
  if(follow)h.navigation.navigate=(...args)=>{originalNavigate(...args);if(args[0]==='ChosenReminders'){
    setImmediate(()=>{mounted?.route(args[1]);mounted?.show(true);});
  }};
  const nav={isReady:()=>true,getRootState:()=>({routeNames:reachable?['ChosenReminders']:[]}),navigate:h.navigation.navigate};
  const extra=()=>h.el(React.Fragment,null,h.el(NotificationTaps),h.el(IncomingBanner,{navigation:nav}));
  return {
    mount:/** @param {boolean} demo */async demo=>{mounted=await h.mount({demo,screen:false,extra});return mounted;},
    requests,withdraw:()=>{accepted=false;},controls:h.controls,
    review:()=>h.mode.startReview(),visits:h.visits,clears:()=>clears,
    routes:/** @param {boolean} value */value=>{reachable=value;h.navEvents.emit('state');},
    deliverData,cleared,pending:()=>response?.notification.request.identifier,
    deliver:/** @param {string} id @param {unknown} openKey */(id,openKey)=>deliverData(id,{kind:'chosen-due',openKey}),
    banner:/** @param {string} id @param {unknown} openKey */(id,openKey)=>h.flushSync(()=>{assert.ok(incoming);incoming({id,title:'Personal reminder',body:'Open Rustnuts',data:{kind:'chosen-due',openKey}});}),
    press:()=>{const p=[...h.controls.values()].find(p=>p.accessibilityLabel==='Personal reminder. Open Rustnuts');assert.ok(p);return p.onPress;},
    end:()=>{globalThis.fetch=original;h.navigation.navigate=originalNavigate;if(!follow)assert.equal(reads,0);},
  };
}
module.exports={taps};
