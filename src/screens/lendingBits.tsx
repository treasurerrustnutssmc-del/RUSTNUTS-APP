import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useState } from 'react';
import { useClub } from '../data/clubContext';
import { useChat } from '../data/chat/ChatProvider';
import { useLending, useLendingSubmission } from '../data/lending/LendingProvider';
import type { LendingDraftCommand } from '../data/lending/lendingSession';
import { directProblem } from '../domain/chat';
import type { RootParams } from '../navigation/types';
import { Body, Button, Card, H2, Notice, Screen, Small, Stack } from '../ui/primitives';
import { finishLendingAction } from './lendingUi';
import { useLendingPresent } from './lendingHooks';

export function LendingGate({children}:{children:React.ReactNode}) {
  const lending=useLending();const club=useClub();
  if(!lending.allowed)return <Screen><Notice>{lending.problem}</Notice><Button label="Refresh access" kind="secondary" onPress={()=>void club.refresh()}/></Screen>;
  return <>{children}</>;
}
export function useLendingAction(){
  const lending=useLending();const present=useLendingPresent();const [error,setError]=useState<string|null>(null);
  const run=async(draft?:LendingDraftCommand)=>{
    let guard;try{guard=lending.capture();setError(null);return await finishLendingAction(guard,()=>lending.submit(draft),present,()=>{});}
    catch(e){try{guard?.();if(present())setError(e instanceof Error?e.message:'Could not check this action.');}catch{}return null;}
  };
  return {run,error};
}
export function LendingPending(){
  const lending=useLending();const state=useLendingSubmission();const navigation=useNavigation<NativeStackNavigationProp<RootParams>>();const {run,error}=useLendingAction();
  if(state.phase==='idle')return null;
  if(state.phase==='complete')return <Card><H2>Action saved</H2><Body>{state.result?.removed?'This record is no longer available to you. No new record was created.':'Open the current record to see its latest status.'}</Body>
    <Button label={state.result?.removed?'Back to my borrowing':'Open saved record'} onPress={()=>{
      try{lending.capture()();const result=state.result;if(!lending.session.clearCompleted())return;
        if(result?.removed)navigation.popTo('MyLoans');else if(result?.loanId)navigation.popTo('LendingLoan',{id:result.loanId});else if(result?.itemId)navigation.popTo('LendingItem',{id:result.itemId});
      }catch{}
    }}/></Card>;
  return <Stack>
    {state.phase==='saving'?<Notice>Saving this action…</Notice>:null}
    {state.error||error?<Notice tone="danger">{state.error??error}</Notice>:null}
    {state.phase==='uncertain'?<><Body>The result is not confirmed. Check the original action before making another change. Leaving this screen keeps it pending for this account while the app stays open.</Body><Button label="Check this action" onPress={()=>void run()}/></>:null}
  </Stack>;
}
export function LendingReadMessage({loading,error,missing,refresh}:{loading:boolean;error:string|null;missing?:boolean;refresh:()=>Promise<void>}) {
  if(loading)return <Small>Loading current lending details…</Small>;
  if(error||missing)return <Stack><Notice>{error??'This item or loan is unavailable. It may have been removed or your access changed.'}</Notice><Button label="Try again" kind="secondary" onPress={()=>void refresh()}/></Stack>;
  return null;
}
export function LendingContact({id,name}:{id:string;name:string}) {
  const {me,data}=useClub();const chat=useChat();const lending=useLending();const present=useLendingPresent();const nav=useNavigation<NativeStackNavigationProp<RootParams>>();
  const [busy,setBusy]=useState(false);const [error,setError]=useState<string|null>(null);const target=data.members.find(m=>m.id===id);
  const problem=directProblem(me,target,chat.blocks);
  const send=async()=>{let guard;try{guard=lending.capture();setBusy(true);setError(null);await finishLendingAction(guard,()=>lending.openContact(id),present,chatId=>nav.navigate('Chat',{chatId}));}
    catch(e){try{guard?.();if(present())setError((e as Error).message);}catch{}}
    finally{try{guard?.();if(present())setBusy(false);}catch{}}};
  return <Stack>{problem?<Small>Private messages unavailable: {problem} No contact address is shared here.</Small>:<Button label={`Message ${name}`} kind="secondary" busy={busy} onPress={()=>void send()}/>}{error?<Notice tone="danger">{error}</Notice>:null}</Stack>;
}
