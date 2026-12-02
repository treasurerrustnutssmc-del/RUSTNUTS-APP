import React,{createContext,useCallback,useContext,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {randomUUID} from 'expo-crypto';
import {canWritePrivateBikeHistory} from '../domain/access';
import {MAINTENANCE_ACCOUNT,MaintenanceError,type MaintenanceApi,type MaintenanceBook,type MaintenanceReceipt,type MaintenanceTaskInput,type MaintenanceWorkInput} from '../domain/bikeMaintenance';
import {useClub} from './clubContext';
import {BikeMaintenanceDemoContext} from './bikeMaintenanceDemoContext';
import {createMaintenanceApi} from './bikeMaintenanceApi';
import {createMaintenanceAuthority,maintenanceRpc,maintenanceTransport} from './bikeMaintenanceLive';
import {createMaintenanceRead,createMaintenanceSubmissions,type MaintenanceAttempt,type MaintenanceReadState} from './bikeMaintenanceState';
import {SUPABASE_PUBLISHABLE_KEY,SUPABASE_URL} from './config';
import {supabase} from './supabase';

interface MaintenanceContextValue extends MaintenanceReadState<MaintenanceBook[]> {
 sessionKey:string;api():MaintenanceApi;capture():()=>boolean;refresh():Promise<void>;attempts:MaintenanceAttempt[];
 submitWork(bookId:string,input:MaintenanceWorkInput,complete?:{taskId:string;revision:number}):Promise<MaintenanceReceipt>;
 submitTask(bookId:string,input:MaintenanceTaskInput):Promise<MaintenanceReceipt>;
 retryAttempt(requestId:string):Promise<MaintenanceReceipt>;
}
const Context=createContext<MaintenanceContextValue|null>(null);
export function BikeMaintenanceProvider({children}:{children:React.ReactNode}){
 const {me,isDemo}=useClub();
 return <MaintenanceSession key={`${isDemo}:${me?.id}:${me?.approval}`}>{children}</MaintenanceSession>;
}
function MaintenanceSession({children}:{children:React.ReactNode}){
 const club=useClub();const demo=useContext(BikeMaintenanceDemoContext);const latest=useRef(club);
 const [authority]=useState(createMaintenanceAuthority);const [read]=useState(()=>createMaintenanceRead<MaintenanceBook[]>([]));const [submissions]=useState(createMaintenanceSubmissions);const [authEpoch,setAuthEpoch]=useState(0);
 const state=useSyncExternalStore(read.subscribe,read.snapshot,read.snapshot);useSyncExternalStore(submissions.subscribe,submissions.version,submissions.version);
 useLayoutEffect(()=>{latest.current=club;authority.update(club.me?.id??null,canWritePrivateBikeHistory(club.me),club.isDemo?'demo':'live');},[club,authority]);
 const api=useCallback(()=>{
  const c=latest.current;const owner=c.me;const current=authority.capture();
  const guard=()=>{if(!current())throw new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed');};guard();if(!owner)throw new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed');
  if(c.isDemo){if(!demo)throw new Error('The private demo journal is unavailable.');return demo.api(()=>({me:latest.current.me,bikes:latest.current.data.bikes}),guard);}
  return createMaintenanceApi((name,args)=>maintenanceRpc({auth:supabase().auth,transport:(token,valid)=>maintenanceTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,valid)},owner.id,current,name,args),owner.id);
 },[authority,demo]);
 const refresh=useCallback(()=>read.load(()=>api().listBooks()),[api,read]);
 useEffect(()=>{if(club.me)void refresh();else read.reset();},[club.me,club.data.bikes,club.today,refresh,read]);
 useEffect(()=>demo?.subscribe(()=>{if(latest.current.me)void refresh();}),[demo,refresh]);
 useEffect(()=>{
  if(club.isDemo)return;
  const {data:{subscription}}=supabase().auth.onAuthStateChange((event,session)=>{
   const changed=authority.session(session?.user.id??null);
   if(changed||event==='SIGNED_OUT'){
    authority.invalidate();read.reset();submissions.clear();setAuthEpoch(n=>n+1);
    if(session)queueMicrotask(()=>{if(latest.current.me?.id===session.user.id)void refresh();});
   }
  });return()=>subscription.unsubscribe();
 },[club.isDemo,authority,read,submissions,refresh]);
 useEffect(()=>()=>{authority.invalidate();read.reset();submissions.clear();},[authority,read,submissions]);
 const submitWork=useCallback((bookId:string,input:MaintenanceWorkInput,complete?:{taskId:string;revision:number})=>{
  const current=authority.capture();const transport=api();return submissions.submit({kind:'work',bookId,input,complete},randomUUID,current,key=>transport.recordWork(bookId,key,input,complete));
 },[authority,api,submissions]);
 const submitTask=useCallback((bookId:string,input:MaintenanceTaskInput)=>{
  const current=authority.capture();const transport=api();return submissions.submit({kind:'task',bookId,input},randomUUID,current,key=>transport.createTask(bookId,key,input));
 },[authority,api,submissions]);
 const retryAttempt=useCallback((requestId:string)=>{
  const current=authority.capture();const transport=api();
  return submissions.retry(requestId,current,attempt=>attempt.kind==='work'?transport.recordWork(attempt.bookId,attempt.requestId,attempt.input,attempt.complete):transport.createTask(attempt.bookId,attempt.requestId,attempt.input));
 },[authority,api,submissions]);
 return <Context.Provider value={{...state,sessionKey:`${club.isDemo}:${club.me?.id}:${club.me?.approval}:${authEpoch}`,api,capture:authority.capture,refresh,attempts:submissions.all(),submitWork,submitTask,retryAttempt}}>{children}</Context.Provider>;
}
export function useBikeMaintenance(){const value=useContext(Context);if(!value)throw new Error('Service history needs its private provider.');return value;}
