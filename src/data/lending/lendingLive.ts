import { createClient } from '@supabase/supabase-js';
import { isLendingDateOperation, type ReservationList, type ReservationSearch } from '../../domain/lendingReservations';
import { lendingCommandRpc, lendingItemFromJson, lendingLoanFromJson, lendingPageFromJson, lendingResultFromJson } from './lendingApi';
import {
  reservationCardFromJson, reservationDetailFromJson, reservationPageFromJson, reservationPageInput, reservationRecordFromJson,
  reservationResultFromJson,
} from './lendingReservationApi';
import type { LendingItemQuery, LendingLoanQuery } from './lendingDemo';
import { LENDING_ACCOUNT_CHANGED, type LendingCommand, type LendingGuard } from './lendingSession';

interface RpcResult {data:unknown;error:{message:string}|null}
interface Query extends PromiseLike<RpcResult> {setHeader(name:string,value:string):Query}
export interface LendingClient {
  auth:{getSession():Promise<{data:{session:{user:{id:string};access_token:string}|null};error:unknown}>};
  transport(token:string,guard:LendingGuard):{rpc(name:string,args:Record<string,unknown>):Query};
}
/** The SDK may await auth internally: recheck immediately before its actual network dispatch. */
export function lendingTransport(url:string,key:string,token:string,guard:LendingGuard,fetcher:typeof fetch=fetch) {
  return createClient(url,key,{accessToken:async()=>token,global:{fetch:(input,init)=>{guard();return fetcher(input,init);}}});
}
export async function lendingRpc(db:LendingClient,actor:string,guard:LendingGuard,name:string,args:Record<string,unknown>):Promise<unknown> {
  guard();const {data,error}=await db.auth.getSession();guard();
  if(error || data.session?.user.id!==actor || !data.session.access_token)throw new Error(LENDING_ACCOUNT_CHANGED);
  const reply=await db.transport(data.session.access_token,guard).rpc(name,args).setHeader('Authorization',`Bearer ${data.session.access_token}`);guard();
  if(reply.error)throw new Error(reply.error.message);return reply.data;
}
export function createLendingLive(io:{db:LendingClient;begin:()=>{actor:string;guard:LendingGuard}}) {
  const read=async<T,>(name:string,args:Record<string,unknown>,parse:(data:unknown)=>T)=>{
    const {actor,guard}=io.begin();const raw=await lendingRpc(io.db,actor,guard,name,args);guard();return parse(raw);
  };
  return {
    listItems:(q:LendingItemQuery)=>read('lending_items_page',{p_scope:q.scope,p_cursor:q.cursor??null,p_limit:q.limit??30},r=>lendingPageFromJson(r,lendingItemFromJson)),
    getItem:(id:string)=>read('lending_item',{p_item:id},r=>{const item=lendingItemFromJson(r);if(item && item.id!==id)throw new Error('This item is unavailable.');return item;}),
    listMyLoans:(q:LendingLoanQuery)=>read('my_loans_page',{p_scope:q.scope??null,p_item:q.itemId??null,p_cursor:q.cursor??null,p_limit:q.limit??30},r=>lendingPageFromJson(r,lendingLoanFromJson)),
    getLoan:(id:string)=>read('lending_loan',{p_loan:id},r=>{const loan=lendingLoanFromJson(r);if(loan && loan.id!==id)throw new Error('This loan is unavailable.');return loan;}),
    async listDateItems(q:ReservationSearch) {
      const {limit}=reservationPageInput(q,'live');
      const {itemId}=q;
      return read('lending_date_items_page',{p_pickup_on:q.pickupOn,p_due_on:q.dueOn,p_item:itemId??null,p_cursor:q.cursor??null,p_limit:limit},
        raw=>reservationPageFromJson(raw,row=>reservationCardFromJson(row,itemId),'live'));
    },
    async listMyReservations(q:ReservationList) {
      const {limit}=reservationPageInput(q,'live');
      return read('my_lending_reservations_page',{p_scope:q.scope,p_cursor:q.cursor??null,p_limit:limit},
        raw=>reservationPageFromJson(raw,reservationRecordFromJson,'live'));
    },
    getReservation:(id:string)=>read('lending_reservation',{p_loan:id},raw=>reservationDetailFromJson(raw,id)),
    async execute(command:LendingCommand,guard:LendingGuard) {
      guard();const bound=io.begin();bound.guard();const check=()=>{guard();bound.guard();};const {name,args}=lendingCommandRpc(command);
      const {operation,itemId,loanId}=command;
      const target={operation,itemId,loanId};
      // Serialize the validated input before auth can yield to code holding the command.
      const wireArgs:Record<string,unknown>=JSON.parse(JSON.stringify(args));
      const raw=await lendingRpc(io.db,bound.actor,check,name,wireArgs);check();
      return isLendingDateOperation(operation)?reservationResultFromJson(raw,target):lendingResultFromJson(raw,target);
    },
  };
}
export type LendingLive=ReturnType<typeof createLendingLive>;
