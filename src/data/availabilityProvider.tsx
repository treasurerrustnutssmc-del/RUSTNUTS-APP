import React,{createContext,useCallback,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import { AppState,Platform } from 'react-native';
import { isApprovedMember } from '../domain/access';
import { AVAILABILITY_ACCOUNT,canReadAvailability,type AvailabilityApi,type AvailabilityNote } from '../domain/availability';
import { useClub } from './clubContext';
import { useChat } from './chat/ChatProvider';
import { DemoBlockContext } from './chat/demoBlockContext';
import { createAvailabilityDemo } from './availabilityDemo';
import { createAvailabilityApi } from './availabilityApi';
import { availabilityRpc,availabilityTransport,createAvailabilityAuthority } from './availabilityLive';
import { createAvailabilityRead,type AvailabilityReadState } from './availabilityState';
import { createAvailabilityLifecycle } from './availabilityLifecycle';
import { demoSession } from './reviewMode';
import { supabase } from './supabase';
import { SUPABASE_PUBLISHABLE_KEY,SUPABASE_URL } from './config';

interface AvailabilityContextValue extends AvailabilityReadState<AvailabilityNote[]>{sessionKey:string;now:string;api():AvailabilityApi;capture():()=>boolean;refresh():Promise<void>;focus(value:boolean):void}
const Context=createContext<AvailabilityContextValue|null>(null);
export function AvailabilityProvider({children}:{children:React.ReactNode}){
 const club=useClub();const {blocks}=useChat();const allDemoBlocks=useContext(DemoBlockContext);
 const demoEpoch=club.isDemo?demoSession.now().toISOString():'live';
 const demoSource=useMemo(()=>({epoch:demoEpoch,store:createAvailabilityDemo()}),[demoEpoch]);const demo=demoSource.store;
 const readNow=useCallback(()=>club.isDemo?demoSession.now().toISOString():new Date().toISOString(),[club.isDemo]);
 const [now,setNow]=useState(readNow);const [authority]=useState(createAvailabilityAuthority);const [read]=useState(()=>createAvailabilityRead<AvailabilityNote[]>());
 const state=useSyncExternalStore(read.subscribe,read.snapshot,read.snapshot);const [readKey,setReadKey]=useState('');const [authEpoch,setAuthEpoch]=useState(0);
 const key=JSON.stringify([demoEpoch,club.me?.id,club.me?.approval,club.me?.status,club.me?.chapterId,club.me?.postingRulesAcceptedOn,
  club.data.members.map(m=>[m.id,m.approval,m.status,m.chapterId]),blocks,club.isDemo?allDemoBlocks:[]]);
 const latest=useRef({club,blocks,allDemoBlocks,key});
 useLayoutEffect(()=>{latest.current={club,blocks,allDemoBlocks,key};authority.update(club.me?.id??null,key,club.isDemo?'demo':'live');},[club,blocks,allDemoBlocks,key,authority]);
 const api=useCallback(()=>{
  const c=latest.current;const owner=c.club.me;const current=authority.capture();
  const guard=()=>{if(!current()||!isApprovedMember(latest.current.club.me))throw new Error(AVAILABILITY_ACCOUNT);};guard();if(!owner)throw new Error(AVAILABILITY_ACCOUNT);
  if(c.club.isDemo)return demo.api(()=>({me:latest.current.club.me,members:latest.current.club.data.members,blocks:latest.current.allDemoBlocks,now:demoSession.now().toISOString()}),guard);
  return createAvailabilityApi((name,args)=>availabilityRpc({auth:supabase().auth,transport:(token,valid)=>availabilityTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,valid)},owner.id,current,name,args),owner.id);
 },[authority,demo]);
 const readCurrent=useCallback(async()=>{const c=latest.current;setNow(readNow());setReadKey(c.key);if(!isApprovedMember(c.club.me)){read.reset();return;}await read.load(()=>api().list());},[api,read,readNow]);
 const [lifecycle]=useState(()=>createAvailabilityLifecycle({read:async()=>{},reset:read.reset,invalidate:authority.invalidate,
  schedule:(callback,delay)=>setTimeout(callback,delay),cancel:timer=>clearTimeout(timer as ReturnType<typeof setTimeout>)},AppState.currentState==='active'));
 useLayoutEffect(()=>{lifecycle.setRead(readCurrent);},[lifecycle,readCurrent]);
 const visibility=useSyncExternalStore(lifecycle.subscribe,lifecycle.snapshot,lifecycle.snapshot);
 const refresh=lifecycle.refresh;
 useEffect(()=>{read.reset();let mounted=true;queueMicrotask(()=>{if(mounted)void refresh();});return()=>{mounted=false;};},[key,read,refresh]);
 useEffect(()=>{
  lifecycle.appActive(AppState.currentState==='active');
  const change=AppState.addEventListener('change',value=>lifecycle.appActive(value==='active'));
  const blur=Platform.OS==='android'?AppState.addEventListener('blur',()=>lifecycle.appActive(false)):null;
  const focus=Platform.OS==='android'?AppState.addEventListener('focus',()=>lifecycle.appActive(AppState.currentState==='active')):null;
  return()=>{change?.remove();blur?.remove();focus?.remove();lifecycle.appActive(false);};
 },[lifecycle]);
 useEffect(()=>{
  if(club.isDemo)return;
  const {data:{subscription}}=supabase().auth.onAuthStateChange((event,session)=>{
   if(authority.session(session?.user.id??null)||event==='SIGNED_OUT'){
    authority.invalidate();read.reset();setAuthEpoch(n=>n+1);
    if(session)queueMicrotask(()=>{if(latest.current.club.me?.id===session.user.id)void refresh();});
   }
  });return()=>subscription.unsubscribe();
 },[club.isDemo,authority,read,refresh]);
 useEffect(()=>()=>{authority.invalidate();read.reset();},[authority,read]);
 useEffect(()=>{
  if(club.isDemo||!visibility.visible)return;const future=state.items.map(n=>Date.parse(n.expiresAt)).filter(n=>n>Date.parse(now));if(!future.length)return;
  const timer=setTimeout(()=>setNow(readNow()),Math.max(1,Math.min(...future)-Date.now()+1));return()=>clearTimeout(timer);
 },[club.isDemo,state.items,now,readNow,visibility.visible]);
 const visible=visibility.visible&&readKey===key?state:{items:[],loading:true,error:null};
 const items=visible.items.filter(n=>canReadAvailability(club.me,n,club.data.members.find(m=>m.id===n.ownerId),club.isDemo?allDemoBlocks:blocks,now));
 return <Context.Provider value={{...visible,items,sessionKey:`${key}:${authEpoch}:${visibility.epoch}`,now,api,capture:authority.capture,refresh,focus:lifecycle.focus}}>{children}</Context.Provider>;
}
export function useAvailability(){const value=useContext(Context);if(!value)throw new Error('Availability needs its provider.');return value;}
