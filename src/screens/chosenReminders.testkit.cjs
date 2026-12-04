const host=require('../data/chosenRemindersProvider.testkit.cjs');
/** Mount each actual entry screen with only its unrelated data readers and native I/O replaced. */
function entryScreens() {
  const stub=host.substitute;
  stub('expo-notifications',{});stub('./notifyIntro',{});stub('./alertSoundPreview',{});
  stub('./BikeMaintenanceProvider',{useBikeMaintenance:()=>({sessionKey:1,capture:()=>()=>true})});
  stub('../screens/bikeMaintenance',{useMaintenanceRead:()=>({loading:false,data:null})});
  stub('./lending/LendingProvider',{useLending:()=>({allowed:true,actor:'member',mode:'live'})});
  stub('../screens/lendingHooks',{useLendingRead:()=>({data:null,error:null,loading:false})});
  stub('../screens/lendingBits',{LendingGate:host.boundary('LendingGate',true),LendingPending:()=>null,LendingReadMessage:()=>null});
  stub('../screens/lendingReservations',{});stub('../ui/ReportBox',{});
  const {ServiceRemindersScreen}=host.req('../screens/serviceReminders');
  const {MyLoansScreen}=host.req('../screens/lending');
  const {NotificationSettings}=host.req('../screens/notificationSettings');
  return [ServiceRemindersScreen,MyLoansScreen,NotificationSettings].map(Component=>
    () => host.el(Component,{navigation:host.navigation,route:{params:undefined}}));
}
/** Render the real scrolling screen, cards, label text and Pressables against synthetic native hosts.
 * @param {number} width @param {number} fontScale */
function nativeLayout(width,fontScale) {
  const id=host.req.resolve('../ui/primitives'), saved=host.req.cache[id];
  if(!saved)throw Error('Synthetic UI hosts must be installed before mounting the real controls.');
  const original={...saved.exports}, initial={...host.native};
  host.substitute('@expo/vector-icons',{Ionicons:()=>null});
  host.substitute('react-native-safe-area-context',{useSafeAreaInsets:()=>({top:0,left:0,right:0,bottom:0})});
  for(const suffix of ['','-west','-north','-national'])host.substitute('../../assets/member-disc'+suffix+'.png',1);
  host.native.Platform.OS='android';
  Object.assign(host.native,{ScrollView:host.boundary('ScrollView',true),View:host.boundary('View',true),Text:host.boundary('Text'),
    Pressable:host.boundary('Pressable',true),StyleSheet:{create:/** @param {any} value */value=>value},
    Keyboard:{addListener:()=>({remove(){}})},useWindowDimensions:()=>({width,height:844,fontScale})});
  delete host.req.cache[id];
  const actual=host.req('../ui/primitives');host.req.cache[id]=saved;
  Object.assign(saved.exports,{Button:actual.Button,Card:actual.Card,Screen:actual.Screen,Notice:actual.Notice,H2:actual.H2,Body:actual.Body,Small:actual.Small});
  return ()=>{Object.assign(saved.exports,original);Object.assign(host.native,initial);host.native.Platform.OS='web';};
}
module.exports={entryScreens,nativeLayout};
