import React,{createContext,useCallback,useContext,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {randomUUID} from 'expo-crypto';
import {MAINTENANCE_ACCOUNT,MaintenanceError} from '../domain/bikeMaintenance';
import type {MaintenanceCostInput,MaintenanceCostReceipt,MaintenanceCostsApi} from '../domain/maintenanceCosts';
import {useClub} from './clubContext';import {useBikeMaintenance} from './BikeMaintenanceProvider';
import {BikeMaintenanceDemoContext} from './bikeMaintenanceDemoContext';
import {createMaintenanceCostsDemoStore} from './maintenanceCostsDemo';
import {createMaintenanceCostsApi} from './maintenanceCostsApi';
import {createMaintenanceCostSubmissions,createMaintenanceCostsLifetime} from './maintenanceCostsState';
import {maintenanceRpc,maintenanceTransport} from './bikeMaintenanceLive';
import {SUPABASE_PUBLISHABLE_KEY,SUPABASE_URL} from './config';import {supabase} from './supabase';
import {DemoHomeSafeLifetime,LiveHomeSafeLifetime} from './homeSafeLifetime';
type Submissions=ReturnType<typeof createMaintenanceCostSubmissions>;
interface Value{api():MaintenanceCostsApi;submissions:Submissions;submit(input:MaintenanceCostInput):Promise<MaintenanceCostReceipt>}
const Context=createContext<Value|null>(null);
const LifetimeContext=createContext<ReturnType<typeof createMaintenanceCostsLifetime>|null>(null);
/** Outside the journal's keyed account session; navigation/access refresh retains exact retries. */
export function MaintenanceCostsLifetimeProvider({children}:{children:React.ReactNode}){
 const [lifetime]=useState(createMaintenanceCostsLifetime);const {isDemo}=useClub();
 const demoSource=useContext(DemoHomeSafeLifetime);const liveSource=useContext(LiveHomeSafeLifetime);
 useLayoutEffect(()=>{
  const source=isDemo?demoSource:liveSource;return source?.onErase(id=>lifetime.erase(isDemo?'demo':'live',id));
 },[isDemo,demoSource,liveSource,lifetime]);
 useLayoutEffect(()=>{
  if(isDemo){
   // The demo source selects personas explicitly; nullable rendered profiles are never authority.
   const changed=()=>{if(demoSource?.owns(null))lifetime.clear();};changed();return demoSource?.subscribe(changed);
  }
  let active=true;let epoch=0;const auth=supabase().auth;
  const {data:{subscription}}=auth.onAuthStateChange((event,session)=>{
   if(!active||event==='INITIAL_SESSION'&&epoch>0)return;
   epoch++;if(!session)lifetime.clear();
  });
  const started=epoch;
  void auth.getSession().then(({data,error})=>{if(active&&epoch===started&&!error&&!data.session)lifetime.clear();}).catch(()=>{});
  return()=>{active=false;epoch++;subscription.unsubscribe();};
 },[isDemo,demoSource,lifetime]);
 useLayoutEffect(()=>()=>lifetime.clear(),[lifetime]);
 return <LifetimeContext.Provider value={lifetime}>{children}</LifetimeContext.Provider>;
}
const demoStores=new WeakMap<NonNullable<React.ContextType<typeof BikeMaintenanceDemoContext>>,ReturnType<typeof createMaintenanceCostsDemoStore>>();
export function MaintenanceCostsProvider({children}:{children:React.ReactNode}){
 const club=useClub();const {capture}=useBikeMaintenance();const demo=useContext(BikeMaintenanceDemoContext);const latest=useRef(club);
 useLayoutEffect(()=>{latest.current=club;},[club]);
 const demoState=useMemo(()=>{if(!demo)return null;let stored=demoStores.get(demo);if(!stored){stored=createMaintenanceCostsDemoStore(demo);demoStores.set(demo,stored);}return stored;},[demo]);
 const lifetime=useContext(LifetimeContext);if(!lifetime)throw new Error('Recorded costs need their app-session lifetime provider.');
 const currentSubmissions=useMemo(()=>lifetime.forOwner(club.isDemo?'demo':'live',club.me?.id??''),[lifetime,club.isDemo,club.me?.id]);
 const api=useCallback(()=>{const c=latest.current;const owner=c.me;const current=capture();const guard=()=>{if(!current()||latest.current.me?.id!==owner?.id)throw new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed');};guard();if(!owner)throw new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed');
  if(c.isDemo){if(!demoState)throw new Error('The private demo journal is unavailable.');return demoState.api(()=>({me:latest.current.me,bikes:latest.current.data.bikes}),guard);}
  return createMaintenanceCostsApi((name,args)=>maintenanceRpc({auth:supabase().auth,transport:(token,valid)=>maintenanceTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,valid)},owner.id,current,name,args),owner.id);
 },[capture,demoState]);
 const submit=useCallback((input:MaintenanceCostInput)=>{const current=capture();const transport=api();return currentSubmissions.submit(input,randomUUID,current,a=>transport.set(a));},[api,currentSubmissions,capture]);
 return <Context.Provider value={{api,submissions:currentSubmissions,submit}}>{children}</Context.Provider>;
}
export function useMaintenanceCosts(){const value=useContext(Context);if(!value)throw new Error('Recorded costs need their private provider.');return value;}
