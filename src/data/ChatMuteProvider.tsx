import React,{createContext,useCallback,useContext,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {AppState} from 'react-native';
import {useClub} from './clubContext';
import {useChat} from './chat/chatContext';
import {accountAuthStorage,supabase} from './supabase';
import {SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY} from './config';
import {DemoHomeSafeLifetime} from './homeSafeLifetime';
import {createChatMuteApi,type ChatMuteApi} from './chatMuteApi';
import {createChatMuteState,type ChatMuteState} from './chatMuteState';
import {chatMuteSuppresses,registerChatMuteFilter} from './chatMuteForeground';
import {chatMuteProblem,mutePreference,effectiveChatMute,type ChatMute,type ChatMuteDuration} from '../domain/chatMute';
import type {Conversation} from '../domain/chat';

type Hub=Map<string,ChatMute[]>;
type Value=ChatMuteState&{now:number;refresh:()=>Promise<void>;save:(id:string,duration:ChatMuteDuration)=>Promise<void>;effective:(conversation:Conversation|undefined)=>ChatMute|null};
const Context=createContext<Value|null>(null);
export function useChatMutes(){const value=useContext(Context);if(!value)throw Error('Chat mute needs its provider.');return value;}
export function ChatMuteProvider({children}:{children:React.ReactNode}){
  const [hub]=useState(()=>new Map<string,ChatMute[]>());
  const {me,isDemo}=useClub();const chat=useChat();
  const session=[isDemo,me?.id,me?.approval,me?.status,chat.homeSafe.sessionKey].join(':');
  return <MuteSession key={session} hub={hub}>{children}</MuteSession>;
}
function MuteSession({children,hub}:{children:React.ReactNode;hub:Hub}){
  const club=useClub();const chat=useChat();const lifetime=useContext(DemoHomeSafeLifetime);
  const latest=useRef({club,chat});
  useLayoutEffect(()=>{latest.current={club,chat};},[club,chat]);
  const alive=useRef(true);const owner=club.me?.id??'';
  // The lazy factory only installs callbacks. References are read later by operations, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [model]=useState(()=>{
    const current=()=>alive.current&&latest.current.club.me?.id===owner&&latest.current.club.me?.approval==='approved'&&(!club.isDemo||!lifetime||lifetime.owns(owner));
    const demoSnapshot=()=>({memberId:owner,serverNow:new Date().toISOString(),mutes:(hub.get(owner)??[]).filter(m=>{
      const source=latest.current;return !chatMuteProblem(source.club.me,source.chat.conversation(m.chatId),source.club.data,'off');
    })});
    const api:ChatMuteApi=club.isDemo?{
      load:async guard=>{if(!guard())throw Error('Your account changed. Open the chat again.');return demoSnapshot();},
      save:async(id,duration,guard)=>{
        if(!guard())throw Error('Your account changed. Open the chat again.');
        const source=latest.current;const denied=chatMuteProblem(source.club.me,source.chat.conversation(id),source.club.data,duration);if(denied)throw Error(denied);
        const rows=(hub.get(owner)??[]).filter(m=>m.chatId!==id);
        if(duration!=='off')rows.push(mutePreference(id,duration,Date.now()));
        hub.set(owner,rows);return demoSnapshot();
      },
    }:createChatMuteApi({url:SUPABASE_URL,key:SUPABASE_PUBLISHABLE_KEY,memberId:owner,auth:supabase().auth,storage:accountAuthStorage()});
    return createChatMuteState(api,current);
  });
  const state=useSyncExternalStore(model.subscribe,model.get,model.get);
  const [clock,setClock]=useState(Date.now);const now=clock+state.offset;
  const refresh=useCallback(async()=>{await model.load().catch(()=>{});setClock(Date.now());},[model]);
  useLayoutEffect(()=>{
    alive.current=true;model.activate();
    const clear=registerChatMuteFilter(data=>alive.current&&!latest.current.club.isDemo&&chatMuteSuppresses(data,model.get().lastKnown?.mutes??[],latest.current.chat.list.map(s=>s.conversation),Date.now()+model.get().offset));
    const erase=lifetime?.onErase(id=>{hub.delete(id);});
    return()=>{alive.current=false;clear();erase?.();model.dispose();};
  },[model,lifetime,hub]);
  useEffect(()=>{queueMicrotask(()=>{if(alive.current)void refresh();});const subscription=AppState.addEventListener('change',value=>{if(value==='active')void refresh();});return()=>subscription.remove();},[refresh]);
  useEffect(()=>{
    const times=(state.data?.mutes??[]).flatMap(m=>m.mutedUntil&&!m.forever?[Date.parse(m.mutedUntil)-Date.now()-state.offset]:[]).filter(t=>t>0);
    const timer=setTimeout(()=>setClock(Date.now()),Math.min(30_000,...times)+5);return()=>clearTimeout(timer);
  },[clock,state.data,state.offset]);
  const save=useCallback(async(id:string,duration:ChatMuteDuration)=>{
    const source=latest.current;const denied=chatMuteProblem(source.club.me,source.chat.conversation(id),source.club.data,duration);if(denied)throw Error(denied);
    await model.save(id,duration);setClock(Date.now());
  },[model]);
  return <Context.Provider value={{...state,now,refresh,save,effective:conversation=>effectiveChatMute(state.data?.mutes??[],conversation,now)}}>{children}</Context.Provider>;
}
