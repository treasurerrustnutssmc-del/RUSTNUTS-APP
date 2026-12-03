import React, { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as Crypto from 'expo-crypto';
import { AppState } from 'react-native';
import { isApprovedMember } from '../../domain/access';
import { msUntilNextClubDay } from '../../domain/acting';
import { directProblem } from '../../domain/chat';
import type { LendingInstant } from '../../domain/lendingReservations';
import { useClub } from '../clubContext';
import { useChat } from '../chat/ChatProvider';
import { DemoBlockContext } from '../chat/demoBlockContext';
import { useSocial } from '../social/SocialProvider';
import { supabase } from '../supabase';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../config';
import { useLendingHub, useLendingRevision, DemoLendingReportsContext } from './LendingHub';
import { createLendingLifecycle } from './lendingLifecycle';
import { createLendingLive, lendingRpc, lendingTransport, type LendingLive } from './lendingLive';
import type { LendingDraftCommand, LendingGuard, LendingSession } from './lendingSession';

interface LendingValue {api:LendingLive;scope:string;actor:string|null;allowed:boolean;problem:string|null;capture:()=>LendingGuard;session:LendingSession;
  mode:'demo'|'live';decisionDay:string;decisionInstant:()=>LendingInstant;
  openContact:(id:string)=>Promise<string>;
  submit:(draft?:LendingDraftCommand)=>ReturnType<LendingSession['submit']>}
const Context=createContext<LendingValue|null>(null);
export function useLendingDecisionDay(read:()=>LendingInstant):string {
  const [day,setDay]=useState(()=>read().day);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>;
    const refresh=()=>{
      clearTimeout(timer);
      const {at,day}=read();
      setDay(day);
      timer=setTimeout(refresh,msUntilNextClubDay(at));
    };
    refresh();
    const sub=AppState.addEventListener('change',state=>{if(state==='active')refresh();});
    return ()=>{clearTimeout(timer);sub.remove();};
  },[read]);
  return day;
}

export function LendingProvider({children}:{children:React.ReactNode}) {
  const club=useClub();const chat=useChat();const social=useSocial();const hub=useLendingHub();const revision=useLendingRevision();
  const decisionDay=useLendingDecisionDay(hub.decisionInstant);
  const demoBlocks=useContext(DemoBlockContext);const demoReports=useContext(DemoLendingReportsContext);
  const [life]=useState(createLendingLifecycle);const [authRevision,setAuthRevision]=useState(0);
  const {me,isDemo,data}=club;const mode=isDemo?'demo':'live';
  const problem=!isApprovedMember(me)?'Only approved members can use Borrow gear.':club.loading||!social.ready?'Loading current access…':
    club.loadError||club.refreshError||club.savedAt?'Connect and refresh the club before opening lending records.':null;
  const allowed=!problem;const blocks=isDemo?demoBlocks:chat.blocks;
  // Only authority-relevant primitives. A profile/body/preferences refresh must not cancel a valid action.
  const source=JSON.stringify([me?.chapterId,me?.postingRulesAcceptedOn,data.members.map(m=>[m.id,m.approval,m.status,m.chapterId]),blocks,
    isDemo?demoReports:social.myOpenReports,club.today]);
  life.update({actor:me?.id??null,allowed,mode,source});
  let renderGuard:LendingGuard;let gateProblem=problem;
  try{renderGuard=life.capture();}catch(error){renderGuard=()=>{throw error;};gateProblem=problem??'Your account changed. Refresh access to open lending records.';}
  // Every method belongs to the render that handed it to the caller, even if it is invoked later.
  const capture=()=>{renderGuard();return renderGuard;};
  hub.setContext({me,members:data.members,authIds:data.members.map(m=>m.id),blocks,reports:demoReports,today:club.today});
  const current=useRef({me,mode,allowed,life});current.current={me,mode,allowed,life};
  useEffect(()=>{
    if(isDemo)return;
    const {data:subscription}=supabase().auth.onAuthStateChange((_event,session)=>{if(life.auth(session?.user.id??null))setAuthRevision(v=>v+1);});
    return()=>{subscription.subscription.unsubscribe();life.invalidate();};
  },[isDemo,life]);
  useEffect(()=>()=>life.invalidate(),[life]);
  const [live]=useState(()=>createLendingLive({db:{auth:{getSession:()=>supabase().auth.getSession()},transport:(token,guard)=>lendingTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,guard)},
    begin:()=>({actor:current.current.me?.id??'',guard:life.capture()})}));
  const call=async<T,>(job:()=>T|Promise<T>)=>{const guard=capture();const result=await job();guard();return result;};
  const api:LendingLive={
    listItems:q=>call(()=>isDemo?hub.store.listItems(q):live.listItems(q)),getItem:id=>call(()=>isDemo?hub.store.getItem(id):live.getItem(id)),
    listMyLoans:q=>call(()=>isDemo?hub.store.listMyLoans(q):live.listMyLoans(q)),getLoan:id=>call(()=>isDemo?hub.store.getLoan(id):live.getLoan(id)),
    listDateItems:q=>call(()=>isDemo?hub.store.listDateItems(q):live.listDateItems(q)),
    listMyReservations:q=>call(()=>isDemo?hub.store.listMyReservations(q):live.listMyReservations(q)),
    getReservation:id=>call(()=>isDemo?hub.store.getReservation(id):live.getReservation(id)),
    execute:async(command,guard)=>{capture();try{return await (isDemo?hub.store.execute(command,guard):live.execute(command,guard));}finally{hub.changed();}},
  };
  const session=hub.sessions.get(me?.id??'signed-out',mode);
  const value:LendingValue={api,actor:me?.id??null,allowed:allowed&&!gateProblem,problem:gateProblem,capture,session,
    mode,decisionDay,decisionInstant:hub.decisionInstant,
    scope:JSON.stringify([mode,me?.id,allowed,source,revision,authRevision,decisionDay]),
    submit:async draft=>{const guard=capture();const result=await session.submit(draft,Crypto.randomUUID,guard,c=>api.execute(c,guard));guard();if(result)hub.changed();return result;},
    openContact:async id=>{
      const guard=capture();const denied=directProblem(me,data.members.find(m=>m.id===id),blocks);if(denied)throw new Error(denied);
      const chatId=isDemo?await chat.openDirect(id):await lendingRpc({auth:supabase().auth,transport:(token,g)=>lendingTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,g)},me!.id,guard,'open_direct_chat',{p_member:id});
      guard();if(typeof chatId!=='string')throw new Error('The chat could not be opened.');if(!isDemo){await chat.refresh();guard();}return chatId;
    }};
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useLending(){const value=useContext(Context);if(!value)throw new Error('Lending unavailable.');return value;}
export function useLendingSubmission(){const {session}=useLending();return useSyncExternalStore(session.subscribe,session.snapshot,session.snapshot);}
