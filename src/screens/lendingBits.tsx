import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useState } from 'react';
import { useClub } from '../data/clubContext';
import { useChat } from '../data/chat/ChatProvider';
import { useLending, useLendingSubmission } from '../data/lending/LendingProvider';
import type { LendingDraftCommand, LendingSession } from '../data/lending/lendingSession';
import { directProblem } from '../domain/chat';
import { LENDING_ACTIVE, LENDING_DATE_OVERLAP } from '../domain/lending';
import { isLendingDateOperation } from '../domain/lendingReservations';
import type { RootParams } from '../navigation/types';
import { Body, Button, Card, H2, Notice, Screen, Small, Stack } from '../ui/primitives';
import { finishLendingAction } from './lendingUi';
import { useLendingPresent } from './lendingHooks';

// The account/mode session keeps refusals after it clears their commands.
const datedSubmission = new WeakSet<LendingSession>();

export function LendingGate({children}:{children:React.ReactNode}) {
  const lending=useLending();const club=useClub();
  if(!lending.allowed)return <Screen><Notice>{lending.problem}</Notice><Button label="Refresh access" kind="secondary" onPress={()=>void club.refresh()}/></Screen>;
  return <>{children}</>;
}
export function useLendingAction(){
  const lending=useLending();const present=useLendingPresent();const [error,setError]=useState<string|null>(null);
  const run=async(draft?:LendingDraftCommand)=>{
    if(!present())return null;
    let guard;
    try{
      guard=lending.capture();setError(null);
      return await finishLendingAction(guard,()=>{
        const result=lending.submit(draft);
        // Submission installs its frozen command synchronously, before awaiting the write.
        const command=lending.session.snapshot().command;
        if(command){
          if(isLendingDateOperation(command.operation))datedSubmission.add(lending.session);
          else datedSubmission.delete(lending.session);
        }
        return result;
      },present,()=>{});
    }
    catch(e){try{guard?.();if(present())setError(e instanceof Error?e.message:'Could not check this action.');}catch{}return null;}
  };
  return {run,error};
}
export function LendingPending({
  dateReservations = false, currentReservation,
}: {
  dateReservations?: boolean;
  currentReservation?: { id: string; refresh: () => Promise<void> };
} = {}){
  const lending=useLending();const state=useLendingSubmission();const navigation=useNavigation<NativeStackNavigationProp<RootParams>>();const {run,error}=useLendingAction();const present=useLendingPresent();
  if(state.phase==='idle')return null;
  if(state.phase==='complete')return <Card>{state.result?.removed?null:<H2>Action saved</H2>}<Body>{state.result?.removed?'This action is closed. Refresh your records to see what is available.':'Open the current record to see its latest status.'}</Body>
    <Button label={state.result?.removed?(dateReservations?'Back to date reservations':'Back to my borrowing'):'Open saved record'} onPress={()=>{
      try{lending.capture()();const result=state.result;if(!present()||lending.session.snapshot()!==state||!lending.session.clearCompleted())return;
        if(result?.removed){if(dateReservations)navigation.popTo('MyLendingReservations');else navigation.popTo('MyLoans');}
        else if(result?.reservationId){
          if(currentReservation?.id===result.reservationId)void currentReservation.refresh();
          navigation.popTo('LendingReservation',{id:result.reservationId});
        }
        else if(result?.loanId)navigation.popTo('LendingLoan',{id:result.loanId});
        else if(result?.itemId)navigation.popTo('LendingItem',{id:result.itemId});
      }catch{}
    }}/></Card>;
  const pendingError=state.error??error;
  // A receipt from another view does not prove that occupancy can be disclosed on this screen.
  const privateError=pendingError&&(pendingError.includes('Collection can’t go ahead yet. The owner needs to check the item.')||
    (dateReservations||datedSubmission.has(lending.session))&&[LENDING_ACTIVE,LENDING_DATE_OVERLAP].some(copy=>pendingError.includes(copy)));
  return <Stack>
    {state.phase==='saving'?<Notice>Saving this action…</Notice>:null}
    {pendingError?<Notice tone="danger">{privateError?'Refresh and review the current record before trying again.':pendingError}</Notice>:null}
    {state.phase==='uncertain'?<><Body>The result is not confirmed. Check the original action before making another change. Leaving this screen keeps it pending for this account while the app stays open.</Body><Button label="Check this action" onPress={()=>void run()}/></>:null}
  </Stack>;
}
export function LendingPaging({next,cursors,setCursors}:{next:string|null;cursors:(string|null)[];setCursors:(v:(string|null)[])=>void}) {
  return <Stack>
    {next?<Button label="Next page" kind="secondary" onPress={()=>setCursors([...cursors,next])}/>:null}
    {cursors.length>1?<Button label="Previous page" kind="quiet" onPress={()=>setCursors(cursors.slice(0,-1))}/>:null}
  </Stack>;
}

export function LendingReadMessage({loading,error,missing,missingMessage,refresh}:{loading:boolean;error:string|null;missing?:boolean;missingMessage?:string;refresh:()=>Promise<void>}) {
  if(loading)return <Small>Loading current lending details…</Small>;
  if(error||missing)return <Stack><Notice>{error??missingMessage??'This item or loan is unavailable. It may have been removed or your access changed.'}</Notice><Button label="Try again" kind="secondary" onPress={()=>void refresh()}/></Stack>;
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
