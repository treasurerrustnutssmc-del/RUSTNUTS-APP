import {useIsFocused} from '@react-navigation/native';
import {randomUUID} from 'expo-crypto';
import React,{useCallback,useContext,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {AppState,Platform} from 'react-native';
import {useClub} from '../data/clubContext';
import {useChat} from '../data/chat/ChatProvider';
import {DemoBlockContext} from '../data/chat/demoBlockContext';
import {useSocial} from '../data/social/SocialProvider';
import {useLostPropertyHub} from '../data/lostPropertyHub';
import {lostPropertyLiveApi,lostPropertySelectedContext} from '../data/lostPropertyData';
import {createLostPropertyRead} from '../data/lostPropertyRead';
import {createMyRideJobsAuthority} from '../data/myRideJobsLive';
import {demoSession} from '../data/reviewMode';
import {supabase} from '../data/supabase';
import {isApprovedMember} from '../domain/access';
import {canReadLostProperty,lostPropertyProblem,type LostPropertyAttempt,type LostPropertyContext,type LostPropertyCursor,type LostPropertyNotice,type LostPropertyPage} from '../domain/lostProperty';
import {displayName} from '../domain/profile';
import {formatAuDate} from '../domain/dates';
import {melbourneDate} from '../domain/rides';
import {space} from '../theme';
import {Body,Button,Card,Choices,ConfirmButton,Field,H1,H2,Notice,Screen,Small,Stack} from '../ui/primitives';
import {ReportBox} from '../ui/ReportBox';
import {createPreparationRead,preparationVisibility} from './ridePreparationUi';
export interface LostPropertyScreenProps {rideId:string;onMember(memberId:string):void;onBack():void}
type Authority=ReturnType<typeof createMyRideJobsAuthority>;
export function LostPropertyScreen(props:LostPropertyScreenProps){
 const club=useClub();const chat=useChat();const demoBlocks=useContext(DemoBlockContext);const focused=useIsFocused();
 const [active,setActive]=useState(AppState.currentState==='active');const [epoch,setEpoch]=useState(0);const [authority]=useState(createMyRideJobsAuthority);
 const member=club.data.members.find(m=>m.id===club.me?.id);
 const scope=JSON.stringify([club.isDemo,club.isDemo?demoSession.now().toISOString():null,club.me?.id,club.me?.status,club.me?.approval,member?.status,member?.approval,member?.postingRulesAcceptedOn,chat.blocks,demoBlocks,focused,active,props.rideId]);
 useLayoutEffect(()=>{authority.update(club.me?.id??null,scope,club.isDemo?'demo':'live');},[authority,club.me?.id,club.isDemo,scope]);
 useEffect(()=>{const change=(value:boolean)=>{authority.invalidate();setActive(value);setEpoch(n=>n+1);};const subscription=AppState.addEventListener('change',value=>change(value==='active'));const blur=Platform.OS==='android'?AppState.addEventListener('blur',()=>change(false)):null;const focus=Platform.OS==='android'?AppState.addEventListener('focus',()=>change(AppState.currentState==='active')):null;return()=>{authority.invalidate();subscription.remove();blur?.remove();focus?.remove();};},[authority]);
 useEffect(()=>{if(club.isDemo)return;const {data:{subscription}}=supabase().auth.onAuthStateChange((event,session)=>{if(authority.session(session?.user.id??null)||event==='SIGNED_OUT'){authority.invalidate();setEpoch(n=>n+1);}});return()=>subscription.unsubscribe();},[club.isDemo,authority]);
 if(!focused||!active)return null;
 if(!isApprovedMember(club.me)||!isApprovedMember(member??null))return <Screen><Notice title="Lost property unavailable">This view is for current approved club members.</Notice><Button label="Refresh club records" onPress={()=>void club.refresh()}/><Button label="Back" kind="secondary" onPress={props.onBack}/></Screen>;
 return <FreshLostProperty key={`${scope}:${epoch}`} {...props} scope={scope} authority={authority}/>;
}
function FreshLostProperty(props:LostPropertyScreenProps&{scope:string;authority:Authority}){
 const club=useClub();const latest=useRef(club);useLayoutEffect(()=>{latest.current=club;},[club]);
 const [read]=useState(()=>createPreparationRead(props.scope));const state=useSyncExternalStore(read.subscribe,read.snapshot,read.snapshot);
 const refresh=useCallback(()=>read.refresh(latest.current.refresh,latest.current.data),[read]);
 useEffect(()=>{void refresh();return read.cancel;},[read,refresh]);const visible=preparationVisibility(state,props.scope,club);
 if(visible!=='ready')return <Screen><Notice title={visible==='error'?'Lost property unavailable':'Refreshing club records'}>{visible==='error'?'Connect and refresh before viewing notices.':'Checking your current access.'}</Notice>{visible==='error'?<Button label="Retry" onPress={()=>void refresh()}/>:null}<Button label="Back" kind="secondary" onPress={props.onBack}/></Screen>;
 return <LostPropertyPageScreen {...props} refreshClub={refresh}/>;
}
type Loaded={ctx:LostPropertyContext;page:LostPropertyPage};
function LostPropertyPageScreen(props:LostPropertyScreenProps&{authority:Authority;refreshClub:()=>Promise<void>}){
 const club=useClub();const chat=useChat();const allDemoBlocks=useContext(DemoBlockContext);const social=useSocial();const hub=useLostPropertyHub();
 const hubRevision=useSyncExternalStore(hub.subscribe,hub.snapshot,hub.snapshot);
 const source=club.isDemo?`demo:${demoSession.now().toISOString()}`:'live';const requests=hub.requests(source,club.me!.id,props.rideId);
 useSyncExternalStore(requests.subscribe,requests.snapshot,requests.snapshot);const pending=requests.pending();const busy=requests.busy();
 const [scope,setScope]=useState<'open'|'mine'>('open');const [cursor,setCursor]=useState<LostPropertyCursor|null>(null);
 const [kind,setKind]=useState<'lost'|'found'|''>('');const [description,setDescription]=useState('');const [message,setMessage]=useState<string|null>(null);
 const [read]=useState(()=>createLostPropertyRead<Loaded>());const [revision,setRevision]=useState(0);
 const reports=club.isDemo?hub.demoReports().filter(r=>!r.resolvedAt).map(r=>({targetId:r.targetId,reporterId:r.reporterId})):social.myOpenReports.filter(r=>r.kind==='lost_property').map(r=>({targetId:r.targetId,reporterId:club.me!.id}));
 const key=JSON.stringify([scope,cursor,revision,hubRevision,reports]);
 const snapshot=useCallback(()=>read.snapshot(key,club.data),[read,key,club.data]);const state=useSyncExternalStore(read.subscribe,snapshot,snapshot);
 const latest=useRef({club,key,blocks:club.isDemo?allDemoBlocks:chat.blocks,reports});useLayoutEffect(()=>{latest.current={club,key,blocks:club.isDemo?allDemoBlocks:chat.blocks,reports};},[club,key,allDemoBlocks,chat.blocks,reports]);
 const mounted=useRef(false);useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;read.invalidate();};},[read]);
 const capture=useCallback(()=>{const guard=props.authority.capture();const data=club.data;return()=>mounted.current&&guard()&&latest.current.club.data===data&&latest.current.key===key;},[props.authority,club.data,key]);
 const api=useCallback((ctx:LostPropertyContext,current:()=>boolean)=>club.isDemo?hub.demo().api(()=>{
  const live=latest.current;return{...ctx,me:live.club.me,data:{...live.club.data,rides:ctx.data.rides},blocks:live.blocks,reports:live.reports,now:demoSession.now().toISOString()};
 },current):lostPropertyLiveApi(club.me!.id,current),[club.isDemo,club.me,hub]);
 useEffect(()=>{const current=capture();const c=latest.current;const ctx:LostPropertyContext={me:c.club.me,data:c.club.data,blocks:c.blocks,reports:c.reports,now:club.isDemo?demoSession.now().toISOString():new Date().toISOString()};
  void read.load(key,club.data,current,async()=>{const selected=await lostPropertySelectedContext(club.isDemo,club.me!.id,props.rideId,ctx,current);const page=await api(selected,current).page(props.rideId,{scope,cursor,limit:20});if(!current())throw new Error();return{ctx:selected,page};});return read.invalidate;
 },[read,key,club.data,club.isDemo,club.me,props.rideId,scope,cursor,api,capture]);
 const refresh=async()=>{read.invalidate();setCursor(null);setRevision(n=>n+1);await props.refreshClub();};
 const run=async(a:LostPropertyAttempt)=>{if(!state.value)return;const current=capture();const service=api(state.value.ctx,current);setMessage(null);try{await requests.submit(a,current,service.change);if(!current())return;setDescription('');setKind('');setMessage('Request confirmed. The list shows the current notice state.');hub.changed();setCursor(null);}catch(e){if(current()){setMessage(e instanceof Error?e.message:'The request is not confirmed.');read.invalidate();setRevision(n=>n+1);}}};
 const check=async()=>{if(!state.value)return;const current=capture();try{const result=await requests.check(current,api(state.value.ctx,current).receipt);if(current()){setMessage(result?'Request confirmed. Refreshing the current list.':'Not confirmed yet. Retry keeps the same request.');if(result)hub.changed();}}catch{if(current())setMessage('The request could not be checked. Connect and try again.');}};
 if(state.loading||!state.value)return <Screen><Notice title={state.error?'Lost property unavailable':'Checking ride notices'}>{state.error??'Loading current notices for this ride.'}</Notice>{message?<Notice tone="warn">{message}</Notice>:null}{state.error?<Button label="Refresh" onPress={()=>void refresh()}/>:null}<Button label="Back" kind="secondary" onPress={props.onBack}/></Screen>;
 const {ctx,page}=state.value;const ride=ctx.data.rides[0];
 const contact=async(n:LostPropertyNotice)=>{const current=capture();try{const fresh=await api(ctx,current).get(n.id);if(current()&&fresh&&canReadLostProperty({...ctx,me:latest.current.club.me,data:{...latest.current.club.data,rides:ctx.data.rides},blocks:latest.current.blocks,reports:latest.current.reports},fresh))props.onMember(fresh.ownerId);else if(current())await refresh();}catch{if(current()){setMessage('This notice could not be checked. Refresh before contacting the poster.');read.invalidate();setRevision(v=>v+1);}}};
 const post=()=>{const a:LostPropertyAttempt={requestId:randomUUID(),id:randomUUID(),rideId:props.rideId,revision:0,action:'post',kind:kind||undefined,description};const problem=lostPropertyProblem(ctx,a);if(problem){setMessage(problem);return;}void run(a);};
 return <Screen onRefresh={refresh}>
  <Stack gap={space.sm}><H1>{ride.title}</H1><Small>{formatAuDate(melbourneDate(ride.startsAt))}{ride.cancelledAt?' · Cancelled ride':''}</Small><Body>Lost or found something linked to this ride? Keep identifying proof and contact details out of this club-visible notice. Discuss those privately.</Body></Stack>
  {message?<Notice>{message}</Notice>:null}
  {pending?<Card><H2>Notice request awaiting confirmation</H2><Body>Check its receipt or retry the same request. A fresh notice cannot be posted while this is uncertain.</Body><Button label="Check request" busy={busy} onPress={()=>void check()}/><Button label="Retry same request" kind="secondary" disabled={busy} onPress={()=>void run(pending)}/></Card>:<>
   <Stack gap={space.sm}><H2>Post a notice</H2><Choices label="Notice kind" value={kind} onChange={setKind} minChoiceHeight={48} options={[{value:'lost',label:'Lost'},{value:'found',label:'Found'}]}/><Field label="Brief description" hint={`${[...description].length}/160 characters. Leave identifying details for private chat.`} value={description} onChangeText={setDescription}/><Button label="Post notice" disabled={!kind||!description.trim()||[...description.trim()].length>160} onPress={post}/></Stack>
   <Choices label="Notices" value={scope} onChange={value=>{setScope(value);setCursor(null);}} minChoiceHeight={48} options={[{value:'open',label:'Open'},{value:'mine',label:'My notices'}]}/>
   {!page.items.length?<Notice title="No notices on this page">{scope==='mine'?'Your notices for this ride appear here, including resolved or withdrawn ones.':'Current notices appear here when a member posts one.'}</Notice>:page.items.filter(n=>canReadLostProperty({...ctx,me:club.me,data:{...club.data,rides:ctx.data.rides},blocks:club.isDemo?allDemoBlocks:chat.blocks,reports},n)).map(n=>{
    const mine=n.ownerId===club.me!.id;const poster=club.data.members.find(m=>m.id===n.ownerId);
    return <Card key={n.id}><H2>{n.kind==='lost'?'Lost':'Found'}</H2><Body>{n.description}</Body><Small>{poster?displayName(poster):'Member'} · {formatAuDate(melbourneDate(n.createdAt))}</Small><Small>{n.takenDownAt?'Taken down':n.state==='resolved'?'Marked resolved by the poster':n.state==='withdrawn'?'Withdrawn by the poster':'Open notice'}</Small>
     {mine&&!n.takenDownAt&&n.state!=='withdrawn'?<><Small>Changing this notice does not prove that an item was physically returned.</Small>{n.state==='open'?<ConfirmButton label="Mark resolved" confirmLabel="Mark this notice resolved" onConfirm={()=>run({requestId:randomUUID(),id:n.id,rideId:n.rideId,revision:n.revision,action:'resolve'})}/>:null}<ConfirmButton label="Withdraw notice" confirmLabel="Withdraw this notice" onConfirm={()=>run({requestId:randomUUID(),id:n.id,rideId:n.rideId,revision:n.revision,action:'withdraw'})}/></>:null}
     {!mine?<><Button label="View member to contact" kind="secondary" onPress={()=>void contact(n)}/><Small>Use the member’s existing private-chat, block and report controls.</Small><ReportBox kind="lost_property" targetId={n.id} authorId={n.ownerId}/></>:null}
    </Card>;
   })}
   {page.nextCursor?<Button label="Next page" kind="secondary" onPress={()=>setCursor(page.nextCursor)}/>:null}{cursor?<Button label="First page" kind="secondary" onPress={()=>setCursor(null)}/>:null}
  </>}
  <Button label="Refresh notices" kind="secondary" onPress={()=>void refresh()}/><Button label="Back" kind="secondary" onPress={props.onBack}/>
 </Screen>;
}
