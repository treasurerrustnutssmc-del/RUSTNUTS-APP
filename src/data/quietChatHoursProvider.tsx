import React,{createContext,useCallback,useContext,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {AppState} from 'react-native';
import {useClub} from './clubContext';
import {useChat} from './chat/chatContext';
import {accountAuthStorage,supabase} from './supabase';
import {SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY} from './config';
import {DemoHomeSafeLifetime} from './homeSafeLifetime';
import {createQuietChatHoursApi} from './quietChatHoursApi';
import {createQuietChatHoursState,type QuietChatHoursState} from './quietChatHoursState';
import {createQuietChatHoursDemo} from './quietChatHoursDemo';
import {quietChatHoursSuppresses,registerQuietChatFilter} from './quietChatHoursForeground';
import {quietChatHoursOwnerProblem,type QuietChatHours} from '../domain/quietChatHours';

type Hub=ReturnType<typeof createQuietChatHoursDemo>;
type Value=QuietChatHoursState&{now:number;refresh:()=>Promise<void>;save:(settings:QuietChatHours)=>Promise<void>};
const Context=createContext<Value|null>(null);
export function useQuietChatHours(){const value=useContext(Context);if(!value)throw Error('Quiet chat hours needs its provider.');return value;}
export function QuietChatHoursProvider({children}:{children:React.ReactNode}){
 const [hub]=useState(createQuietChatHoursDemo);const {me,isDemo}=useClub();const chat=useChat();
 const session=[isDemo,me?.id,me?.approval,me?.status,chat.homeSafe.sessionKey].join(':');
 return <QuietSession key={session} hub={hub}>{children}</QuietSession>;
}
function QuietSession({children,hub}:{children:React.ReactNode;hub:Hub}){
 const club=useClub();const lifetime=useContext(DemoHomeSafeLifetime);const latest=useRef(club);
 useLayoutEffect(()=>{latest.current=club;},[club]);
 const alive=useRef(true);const owner=club.me?.id??'';
 // The factory installs callbacks only; references are read later by operations.
 // eslint-disable-next-line react-hooks/refs
 const [model]=useState(()=>{
  const member=()=>club.isDemo&&lifetime?lifetime.currentMember(latest.current.me):latest.current.me;
  const current=()=>alive.current&&member()?.id===owner&&!quietChatHoursOwnerProblem(member())&&(!club.isDemo||!lifetime||lifetime.owns(owner));
  const api=club.isDemo?hub.api(member):createQuietChatHoursApi({url:SUPABASE_URL,key:SUPABASE_PUBLISHABLE_KEY,memberId:owner,auth:supabase().auth,storage:accountAuthStorage()});
  return createQuietChatHoursState(api,current);
 });
 const state=useSyncExternalStore(model.subscribe,model.get,model.get);const [clock,setClock]=useState(Date.now);
 const refresh=useCallback(async()=>{await model.load().catch(()=>{});setClock(Date.now());},[model]);
 const save=useCallback(async(settings:QuietChatHours)=>{await model.save(settings);setClock(Date.now());},[model]);
 useLayoutEffect(()=>{
  alive.current=true;model.activate();
  const clear=registerQuietChatFilter(data=>alive.current&&!latest.current.isDemo&&quietChatHoursSuppresses(data,model.get().lastKnown?.settings,Date.now()+model.get().offset));
  const erase=lifetime?.onErase(id=>hub.erase(id));
  return()=>{alive.current=false;clear();erase?.();model.dispose();};
 },[model,lifetime,hub]);
 useEffect(()=>{queueMicrotask(()=>{if(alive.current)void refresh();});const sub=AppState.addEventListener('change',s=>{if(s==='active')void refresh();});return()=>sub.remove();},[refresh]);
 useEffect(()=>{const timer=setTimeout(()=>setClock(Date.now()),60_000-(Date.now()+state.offset)%60_000+5);return()=>clearTimeout(timer);},[clock,state.offset]);
 return <Context.Provider value={{...state,now:clock+state.offset,refresh,save}}>{children}</Context.Provider>;
}
