import React,{useCallback,useContext,useLayoutEffect,useState,useSyncExternalStore} from 'react';
import {AppState,Platform} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {useClub} from '../data/ClubStore';
import {DemoHomeSafeLifetime,LiveHomeSafeLifetime} from '../data/homeSafeLifetime';
import {supabase} from '../data/supabase';
import {createPlanAuthority} from '../data/social/informalPlansLive';
import {createRideDaySheetController} from '../data/rideDaySheetController';
import {createRideDaySheetDemoSource} from '../data/rideDaySheetDemoSource';
import {createRideDaySheetLiveSource} from '../data/rideDaySheetLiveSource';
import {rideDaySheetTransport} from '../data/rideDaySheetTransport';
import {rideDaySheetAllowed,rideDaySheetTime,RIDE_DAY_SHEET_SCOPE} from '../domain/rideDaySheet';
import type {Member} from '../domain/types';
import {Body,Button,H2,Notice,Screen,Small} from '../ui/primitives';

export interface RideDaySheetScreenProps {route:{params:{rideId:string}}}
export function RideDaySheetScreen({route}:RideDaySheetScreenProps){
 const club=useClub();
 if(club.loading||club.loadError||club.savedAt)return <Screen><Notice>Connect and refresh the ride before preparing a day sheet.</Notice></Screen>;
 if(!club.me||!rideDaySheetAllowed(club.me))return <Screen><Notice>Only currently approved club members can prepare a ride day sheet.</Notice></Screen>;
 return <RideDaySheetPreview key={`${club.mode}:${club.me.id}:${club.me.approval}:${club.me.status}:${route.params.rideId}`} member={club.me} rideId={route.params.rideId}/>;
}
function previewContext(club:ReturnType<typeof useClub>){let value=club;return {read:()=>value,update:(next:typeof club)=>{value=next;}};}
function RideDaySheetPreview({member,rideId}:{member:Member;rideId:string}){
 const club=useClub();const demo=useContext(DemoHomeSafeLifetime);const live=useContext(LiveHomeSafeLifetime);
 const [context]=useState(()=>previewContext(club));const [authority]=useState(()=>createPlanAuthority(member.id));
 const [persona]=useState(()=>demo?.capturePersona(member.id));
 const [identity]=useState(()=>authority.capture(()=>{
  const value=context.read();const owner=club.mode==='demo'?demo?.currentMember(value.me)??null:value.me;
  return value.mode===club.mode&&!value.loading&&!value.loadError&&!value.savedAt&&owner?.id===member.id&&rideDaySheetAllowed(owner)&&(club.mode!=='demo'||!!persona?.());
 }));
 const [controller]=useState(()=>createRideDaySheetController({
  source:club.mode==='live'?createRideDaySheetLiveSource(member.id):createRideDaySheetDemoSource(member.id,()=>{
   const value=context.read();return {me:demo?.currentMember(value.me)??null,data:value.data,ready:!value.loading&&!value.loadError&&!value.refreshError&&!value.savedAt};
  }),current:identity,now:()=>new Date().toISOString(),transport:rideDaySheetTransport,
 }));
 const state=useSyncExternalStore(controller.subscribe,controller.snapshot,controller.snapshot);
 const [foreground,setForeground]=useState(true);const [accountChanged,setAccountChanged]=useState(false);
 useLayoutEffect(()=>{context.update(club);},[club,context]);
 useLayoutEffect(()=>{
  const invalidate=()=>{authority.invalidate();controller.cancel();setAccountChanged(true);};
  if(club.mode==='demo'){
   const changed=()=>{if(!identity())invalidate();};const off=demo?.subscribe(changed);changed();
   return()=>{off?.();authority.invalidate();controller.cancel();};
  }
  const erased=live?.onErase(id=>{if(id===member.id)invalidate();});
  const {data}=supabase().auth.onAuthStateChange((_event,session)=>{
   authority.session(session?.user.id??null);if(session?.user.id!==member.id)invalidate();
  });
  return()=>{erased?.();data.subscription.unsubscribe();authority.invalidate();controller.cancel();};
 },[authority,club.mode,controller,demo,identity,live,member.id]);
 const load=useCallback(()=>controller.load(rideId),[controller,rideId]);
 useFocusEffect(useCallback(()=>{
  void load();const subscription=AppState.addEventListener('change',next=>{
   setForeground(next==='active');if(controller.snapshot().phase==='sharing')return;
   if(next==='active')void load();else controller.cancel();
  });
  return()=>{subscription.remove();controller.cancel();};
 },[controller,load]));
 if(accountChanged)return <Screen><Notice>Your account changed. Leave this screen and open the day sheet again.</Notice></Screen>;
 if(!foreground)return <Screen><Small>Return to the app to view the ride day sheet.</Small></Screen>;
 const busy=state.phase==='loading'||state.phase==='exporting'||state.phase==='sharing';const report=state.report;
 return <Screen onRefresh={async()=>{if(!busy)await load();}}>
  <Body>Keep this ride’s current instructions somewhere you can read them without a connection.</Body>
  <Button label={report?'Refresh preview':'Preview day sheet'} kind={report?'secondary':'primary'} busy={state.phase==='loading'} disabled={busy} onPress={()=>void load()}/>
  {state.phase==='loading'?<Notice title="Preparing preview">Checking access and current ride instructions…</Notice>:null}
  {state.error?<Notice tone="danger">{state.error}</Notice>:null}
  {state.message?<Notice>{state.message}</Notice>:null}
  {report?<>
   <H2>{report.title}</H2><Small>Generated {rideDaySheetTime(report.generatedAt)}</Small>
   <Notice title="Review before copying">{`${RIDE_DAY_SHEET_SCOPE} Check the notes for personal details before choosing who gets a copy.`}</Notice>
   <Button label={Platform.OS==='web'?'Print / save PDF':'Share PDF'} icon={Platform.OS==='web'?'print-outline':'share-outline'} busy={state.phase==='exporting'||state.phase==='sharing'} disabled={busy} onPress={()=>void controller.export()}/>
   <Small>{Platform.OS==='web'?'Choose Save as PDF in the print window if offered.':'Choose where to save the PDF in your phone’s share sheet. The temporary app copy is removed afterwards.'}</Small>
   <Button label="View copyable text" kind="secondary" disabled={busy||state.phase==='text'} onPress={()=>void controller.showText()}/>
   <Small>Text works without a printer or PDF app. Select it and copy it into your chosen destination.</Small>
   {state.text?<><H2>Copyable day sheet</H2><Body selectable>{state.text}</Body></>:<>
    {report.sections.map(section=><React.Fragment key={section.title}><H2>{section.title}</H2>{section.lines.map((line,index)=><Body key={index}>{line}</Body>)}</React.Fragment>)}
    <H2>Source times</H2>{report.sourceTimes.map(source=><Small key={source.label}>{source.label}: {source.value?rideDaySheetTime(source.value):'timestamp unavailable'}</Small>)}
   </>}
  </>:<Small>{RIDE_DAY_SHEET_SCOPE}</Small>}
 </Screen>;
}
