import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useLending } from '../data/lending/LendingProvider';
import { createLendingRead, type LendingReadState } from '../data/lending/lendingLifecycle';
import type { LendingLive } from '../data/lending/lendingLive';

export function useLendingRead<T>(query:string,read:(api:LendingLive)=>Promise<T>) {
  const lending=useLending();const [resource]=useState(()=>createLendingRead<T>());
  const latest=useRef({lending,read});useLayoutEffect(()=>{latest.current={lending,read};},[lending,read]);
  const key=`${lending.scope}:${query}`;
  const snapshot=useCallback(()=>resource.snapshot(key),[resource,key]);
  const state=useSyncExternalStore(resource.subscribe,snapshot,snapshot);
  const refresh=useCallback(async()=>{
    const {lending:api,read:load}=latest.current;
    if(!api.allowed){resource.invalidate();return;}
    let guard;try{guard=api.capture();}catch{resource.invalidate();return;}
    await resource.load(key,guard,()=>load(api.api));
  },[resource,key]);
  useFocusEffect(useCallback(()=>{
    void refresh();const subscription=AppState.addEventListener('change',state=>{if(state==='active')void refresh();else resource.invalidate();});
    return()=>{subscription.remove();resource.invalidate();};
  },[refresh,resource]));
  return {...state,refresh};
}
export function useLendingPresent(){
  const focused=useIsFocused();const ref=useRef(focused);
  useLayoutEffect(()=>{ref.current=focused;return()=>{ref.current=false;};},[focused]);return ()=>ref.current;
}
/** Retains the form owner during refresh, never permission to render stale source facts. */
export function useLendingRetainedSource<T>(read:LendingReadState<T>) {
  const [previous,setPrevious]=useState<T|null>(null);
  if(!read.loading&&!read.error&&previous!==read.data)setPrevious(read.data);
  return read.loading||read.error?previous:read.data;
}
