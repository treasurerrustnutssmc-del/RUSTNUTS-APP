import React,{useCallback,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import { useIsFocused } from '@react-navigation/native';
import { AppState,Platform } from 'react-native';
import { useClub } from '../data/clubContext';
import { demoSession } from '../data/reviewMode';
import { supabase } from '../data/supabase';
import { isApprovedMember } from '../domain/access';
import { createMyRideJobsAuthority } from '../data/myRideJobsLive';
import { loadMyRideJobs } from '../data/myRideJobs';
import { createMyRideJobsRead } from '../data/myRideJobsState';
import type { MyRideJobsCursor } from '../domain/myRideJobs';
import type { RideJobsContext } from '../domain/rideJobs';
import { formatAuDate } from '../domain/dates';
import { melbourneDate,melbourneTime } from '../domain/rides';
import { Body,Button,Card,ListRow,Notice,Screen,Small } from '../ui/primitives';

export interface MyRideJobsScreenProps {onRideJobs:(rideId:string)=>void}
export function MyRideJobsScreen({onRideJobs}:MyRideJobsScreenProps){
 const club=useClub();const focused=useIsFocused();const [active,setActive]=useState(AppState.currentState==='active');
 const [authority]=useState(createMyRideJobsAuthority);const [authEpoch,setAuthEpoch]=useState(0);
 const member=club.data.members.find(m=>m.id===club.me?.id);
 const blocked=club.loading||!!club.loadError||!!club.refreshError||!!club.savedAt;
 const key=JSON.stringify([club.isDemo,club.isDemo?demoSession.now().toISOString():null,club.me?.id,club.me?.status,club.me?.approval,member?.status,member?.approval,blocked,focused,active]);
 useLayoutEffect(()=>{authority.update(club.me?.id??null,key,club.isDemo?'demo':'live');},[authority,club.me?.id,club.isDemo,key]);
 useEffect(()=>{
  const update=(value:boolean)=>{authority.invalidate();setActive(value);};
  const change=AppState.addEventListener('change',value=>update(value==='active'));
  const blur=Platform.OS==='android'?AppState.addEventListener('blur',()=>update(false)):null;
  const focus=Platform.OS==='android'?AppState.addEventListener('focus',()=>update(AppState.currentState==='active')):null;
  return()=>{change?.remove();blur?.remove();focus?.remove();authority.invalidate();};
 },[authority]);
 useEffect(()=>{
  if(club.isDemo)return;
  const {data:{subscription}}=supabase().auth.onAuthStateChange((event,session)=>{
   if(authority.session(session?.user.id??null)||event==='SIGNED_OUT'){authority.invalidate();setAuthEpoch(n=>n+1);}
  });return()=>subscription.unsubscribe();
 },[club.isDemo,authority]);
 if(!focused||!active)return null;
 if(!isApprovedMember(club.me)||!member||!isApprovedMember(member))return <Screen><Notice>Your ride jobs are for current approved club members.</Notice></Screen>;
 if(blocked)return <Screen><Notice title="Your ride jobs are unavailable">Connect and refresh club records before opening private jobs.</Notice><Button label="Refresh club records" onPress={()=>void club.refresh()}/></Screen>;
 return <MyRideJobsPage key={`${key}:${authEpoch}`} ctx={{me:club.me,data:club.data}} isDemo={club.isDemo} authority={authority} onRideJobs={onRideJobs}/>;
}
function MyRideJobsPage({ctx,isDemo,authority,onRideJobs}:MyRideJobsScreenProps&{ctx:RideJobsContext;isDemo:boolean;authority:ReturnType<typeof createMyRideJobsAuthority>}){
 const [read]=useState(createMyRideJobsRead);const state=useSyncExternalStore(read.subscribe,read.snapshot,read.snapshot);
 const latest=useRef(ctx);const mounted=useRef(true);useLayoutEffect(()=>{latest.current=ctx;},[ctx]);
 useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;read.invalidate();};},[read]);
 const load=useCallback((cursor:MyRideJobsCursor|null)=>{
  const valid=authority.capture();return loadMyRideJobs(isDemo,latest.current,{cursor,limit:20},()=>mounted.current&&valid());
 },[authority,isDemo]);
 useEffect(()=>{void read.first(load);},[read,load]);
 useEffect(()=>{if(state.phase==='loading')return;const timer=setTimeout(()=>void read.recheck(load),30_000);return()=>clearTimeout(timer);},[state,load,read]);
 const first=()=>read.first(load);
 return <Screen onRefresh={first}>
  <Body>Open ride jobs currently assigned to you. Open a ride’s checklist to mark a job done. Refresh checks for new assignments.</Body>
  {state.phase==='loading'?<Small>Checking your current assignments…</Small>:null}
  {state.error?<Notice tone="danger">{state.error}</Notice>:null}
  {state.phase==='ready'&&!state.items.length?<Notice title={state.cursor?'No jobs on this page':'No open ride jobs assigned to you'}>{state.cursor?'Assignments may have changed. Return to the first page to check the current list.':'Jobs appear here when a ride manager assigns them to you.'}</Notice>:null}
  {state.items.length?<Card style={{padding:0,gap:0}}>{state.items.map((job,index)=>{
   const when=`${formatAuDate(melbourneDate(job.rideStartsAt))} · ${job.rideAllDay?'All day':melbourneTime(job.rideStartsAt)}`;
   const text=`${job.rideTitle}\n${when}${job.rideCancelledAt?' · Cancelled ride — check remaining jobs with the organiser':''}\n${job.dueOn?`Due ${formatAuDate(job.dueOn)}`:'No due date'}\nOpen ride checklist`;
   return <ListRow key={job.id} title={job.description} subtitle={text} lines="all" last={index===state.items.length-1} onPress={()=>onRideJobs(job.rideId)}/>;
  })}</Card>:null}
  {state.nextCursor?<Button label="Next page" kind="secondary" onPress={()=>void read.next(load)}/>:null}
  {state.previous.length?<Button label="Previous page" kind="secondary" disabled={state.phase==='loading'} onPress={()=>void read.previous(load)}/>:null}
  <Button label={state.cursor?'Return to first page':'Refresh jobs'} kind="secondary" busy={state.phase==='loading'} onPress={()=>void first()}/>
 </Screen>;
}
