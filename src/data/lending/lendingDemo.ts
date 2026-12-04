import {
  activeCustody, applyLoanAction, canReadLendingItem, catalogueItem, cleanLendingItem, dateHoldConflict, eraseLendingAccount,
  itemProblem, legacyVisibleLoan, lendingActorAllowed, lendingKeys, lendingParticipant, loanRequestProblem, loanView,
  newLoan, setItemState, terminalLoan, LENDING_ACTIVE, LENDING_CHANGED, LENDING_DATE_OVERLAP, LENDING_DENIED, LENDING_GONE,
  type ItemState, type LendingContext, type LendingItem, type LendingItemInput, type LendingStoredLoan, type LendingWindow,
  type LoanAction, type LoanRequestInput,
} from '../../domain/lending';
import { trimWords } from '../../domain/chat';
import {
  dateConflict, dateWindowProblem, isLendingDateOperation, LendingDateBusinessRefusal, reservationRecord, sampleLendingInstant,
  type LendingDateOperation, type ReservationAction, type ReservationCard, type ReservationList, type ReservationRecord,
  type ReservationSearch, type ReservationState,
} from '../../domain/lendingReservations';
import { postingRulesProblem } from '../../domain/postingRules';
import { lendingCommandRpc, type LendingPage } from './lendingApi';
import { reservationPageInput } from './lendingReservationApi';
import { canonicalLending, LendingDateFinalRefusal, LendingRefused, LENDING_ACCOUNT_CHANGED, type LendingCommand, type LendingGuard, type LendingResult } from './lendingSession';

export interface LendingDemoReceipt {
  actorId:string;requestId:string;operation:string;fingerprint?:string;itemId?:string;loanId?:string;result?:LendingResult;removed?:true;
}
export interface LendingDemoState {items:LendingItem[];loans:LendingStoredLoan[];receipts:Map<string,LendingDemoReceipt>}
export const emptyLendingDemoState=():LendingDemoState=>({items:[],loans:[],receipts:new Map()});
export interface LendingItemQuery {scope:'available'|'mine';cursor?:string|null;limit?:number}
export interface LendingLoanQuery {scope?:'current'|'history';itemId?:string;cursor?:string|null;limit?:number}
interface DemoIO {context:()=>LendingContext;now:()=>string;newId:()=>string;sha256:(value:string)=>Promise<string>}
const receiptKey=(actor:string,request:string)=>JSON.stringify([actor,request]);
const consumed=(r:LendingDemoReceipt):LendingDemoReceipt=>({actorId:r.actorId,requestId:r.requestId,operation:r.operation,removed:true});
function page<T extends {id:string;createdAt:string}>(all:T[],query:{cursor?:string|null;limit?:number}):LendingPage<T> {
  let after:{id:string;createdAt:string}|null=null;
  if(query.cursor)try {
    after=JSON.parse(query.cursor);
    if(!after || typeof after.id!=='string' || typeof after.createdAt!=='string' || !Number.isFinite(Date.parse(after.createdAt)) || Object.keys(after).length!==2)throw new Error();
  }catch{throw new Error('That page is no longer valid. Refresh the list.');}
  const limit=Math.max(1,Math.min(100,Math.trunc(query.limit||30)));
  const rows=all.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id))
    .filter(row=>!after || row.createdAt<after.createdAt || row.createdAt===after.createdAt && row.id<after.id);
  const items=rows.slice(0,limit);const last=items.at(-1);
  return {items,nextCursor:rows.length>limit && last?JSON.stringify({createdAt:last.createdAt,id:last.id}):null};
}
type DatedPageRow = Pick<ReservationCard,'id'|'createdAt'>;
function datePage<T extends DatedPageRow>(all:T[],{after,limit}:ReturnType<typeof reservationPageInput>):LendingPage<T> {
  const subMilliseconds=(at:string)=>Number((at.match(/\.(\d+)/)?.[1]??'').padEnd(6,'0').slice(3));
  const compare=(a:DatedPageRow,b:DatedPageRow)=>
    Date.parse(a.createdAt)-Date.parse(b.createdAt) ||
    subMilliseconds(a.createdAt)-subMilliseconds(b.createdAt) ||
    (a.id<b.id?-1:a.id>b.id?1:0);
  const rows=all.filter(row=>!after || compare(row,after)<0).sort((a,b)=>compare(b,a));
  const items=rows.slice(0,limit);
  const last=items.at(-1);
  return {items,nextCursor:rows.length>limit && last?JSON.stringify({createdAt:last.createdAt,id:last.id}):null};
}

const currentReservation=(row:LendingStoredLoan)=>row.state==='date_requested' || row.state==='date_held';
const collectionDecision=(op:LendingDateOperation)=>op==='accept_dates' || op==='agree_dates' || op==='handover_dates';
const staleDay='The Melbourne date changed. Refresh and review this action.';
const windowEnded='The collection window has ended. Close this arrangement to request new dates.';

function dateSource(c:LendingContext,item:LendingItem,loan:LendingStoredLoan|undefined,op:LendingDateOperation) {
  if(op==='request_dates'){
    if(item.ownerId===c.me!.id || item.state!=='listed' || !canReadLendingItem(c,item))throw new Error(LENDING_GONE);
  } else {
    const participant=loan && lendingParticipant(c,item,loan);
    if(!loan?.pickupOn || loan.handedOverAt || !participant ||
      (op==='accept_dates' || op==='decline_dates' || op==='handover_dates') && participant.role!=='owner' ||
      (op==='agree_dates' || op==='withdraw_dates') && participant.role!=='borrower' ||
      collectionDecision(op) && (!participant.full || op==='accept_dates' && item.state!=='listed'))throw new Error(LENDING_GONE);
  }
  if(op==='request_dates' || op==='accept_dates'){
    const denied=postingRulesProblem(c.me);
    if(denied)throw new Error(denied);
  }
}

function checkDateConflict(item:LendingItem,window:LendingWindow,day:string,rows:readonly LendingStoredLoan[],loanId?:string,collection=false) {
  const physical=rows.some(row=>row.itemId===item.id && row.id!==loanId && activeCustody(row) &&
    (collection || row.dueOn<day || row.dueOn>=window.pickupOn));
  const blocked='Collection can’t go ahead yet. The owner needs to check the item.';
  if(physical)throw new LendingDateBusinessRefusal('physical_slot',collection?blocked:LENDING_ACTIVE);
  if(dateHoldConflict(item.id,window,rows,loanId))throw new LendingDateBusinessRefusal('overlap',collection?blocked:LENDING_DATE_OVERLAP);
}

function nextDateLoan(c:LendingContext,item:LendingItem,loan:LendingStoredLoan|undefined,op:LendingDateOperation,
  command:LendingCommand,rows:readonly LendingStoredLoan[],now:string,newId:()=>string):LendingStoredLoan & {state:ReservationState|'out'} {
  const input=command.input;
  const note=typeof input.conditionNote==='string'?trimWords(input.conditionNote):'';
  if([...note].length>500)throw new Error('Keep the condition note to 500 characters at most.');
  if(op==='request_dates'){
    // The command mapper validates the shape and real ISO dates before the receipt lookup.
    const pickupOn=input.pickupOn as string;
    const dueOn=input.dueOn as string;
    if(dueOn<pickupOn)throw new Error('Choose a return-by date on or after planned pickup.');
    if(input.expectedDay!==c.today)throw new LendingDateBusinessRefusal('stale_day',staleDay);
    if(input.expectedItemRevision!==item.revision)throw new LendingDateBusinessRefusal('stale_revision',LENDING_CHANGED);
    if(pickupOn<=c.today)throw new LendingDateBusinessRefusal('window_closed','Choose a planned pickup date after today.');
    checkDateConflict(item,{pickupOn,dueOn},c.today,rows);
    if(rows.some(row=>row.itemId===item.id && row.borrowerId===c.me!.id && row.state==='date_requested'))
      throw new LendingDateBusinessRefusal('duplicate_request','You already have an open date request for this item.');
    return {...newLoan(c,item,{dueOn,expectedItemRevision:item.revision},newId(),now),pickupOn,state:'date_requested'};
  }

  const row=loan!;
  if(collectionDecision(op) && input.expectedDay!==c.today)throw new LendingDateBusinessRefusal('stale_day',staleDay);
  if(row.revision!==command.expectedRevision)throw new LendingDateBusinessRefusal('stale_revision',LENDING_CHANGED);
  const allowed:Record<ReservationAction,boolean>={
    accept_dates:row.state==='date_requested', decline_dates:row.state==='date_requested', withdraw_dates:row.state==='date_requested',
    agree_dates:row.state==='date_held' && !row.acknowledgedAt, handover_dates:row.state==='date_held' && !!row.acknowledgedAt,
    cancel_dates:row.state==='date_held', remove_date_history:row.state==='withdrawn' || row.state==='declined' || row.state==='cancelled',
  };
  if(!allowed[op])throw new LendingDateBusinessRefusal('state_changed','That action is not available for this reservation.');
  if(op==='accept_dates' && item.revision!==row.itemRevision)throw new LendingDateBusinessRefusal('stale_revision',LENDING_CHANGED);
  if(collectionDecision(op) && c.today>row.dueOn)throw new LendingDateBusinessRefusal('window_closed',windowEnded);
  if(op==='handover_dates' && c.today<row.pickupOn!)throw new LendingDateBusinessRefusal('window_early','Collection opens on the planned pickup date.');
  if(op==='accept_dates' || op==='handover_dates')checkDateConflict(item,{pickupOn:row.pickupOn!,dueOn:row.dueOn},c.today,rows,row.id,op==='handover_dates');

  const next={...row,revision:row.revision+1,updatedAt:now};
  switch(op){
    case 'accept_dates':
      return {...next,state:'date_held',acceptedAt:now,acceptedCondition:note,
        terms:{title:item.title,description:item.description,category:item.category,area:item.area}};
    case 'agree_dates': return {...next,state:'date_held',acknowledgedAt:now};
    case 'handover_dates': return {...next,state:'out',handedOverAt:now};
    case 'withdraw_dates': return {...next,state:'withdrawn',endedAt:now};
    case 'decline_dates': return {...next,state:'declined',endedAt:now};
    case 'cancel_dates': return {...next,state:'cancelled',endedAt:now};
    case 'remove_date_history': {
      const state=row.state as 'withdrawn'|'declined'|'cancelled';
      return row.ownerId===c.me!.id
        ?{...next,state,ownerVisible:false,acceptedCondition:'',receiptCondition:''}
        :{...next,state,borrowerVisible:false,returnCondition:''};
    }
  }
}
/** In-memory demo transactions. The state stays in this feature provider, never in ClubData. */
export function createLendingDemoStore(io:DemoIO,state:LendingDemoState=emptyLendingDemoState()) {
  let tail:Promise<unknown>=Promise.resolve();const erased=new Set<string>();
  const context=()=>{const c=io.context();return {...c,authIds:c.authIds.filter(id=>!erased.has(id))};};
  const current=()=>{const c=context();if(!lendingActorAllowed(c))throw new Error(LENDING_DENIED);return c;};
  const readContext=()=>({...current(),today:sampleLendingInstant(io.now).day});
  const itemView=(c:LendingContext,id:string)=>{
    const i=state.items.find(row=>row.id===id);
    return i?catalogueItem(c,i,state.loans):null;
  };
  const loanSource=(l:LendingStoredLoan)=>state.items.find(i=>i.id===l.itemId);
  const privateLoan=(c:LendingContext,l:LendingStoredLoan)=>{
    const source=loanSource(l);
    const record=source?reservationRecord(c,source,l,state.loans):null;
    if(record?.kind==='reservation' && record.terms)record.terms={...record.terms};
    return record;
  };
  const ordinaryLoan=(c:LendingContext,l:LendingStoredLoan)=>{
    const source=loanSource(l);
    const view=source?loanView(c,source,l,state.loans):null;
    if(view?.terms)view.terms={...view.terms};
    return view;
  };
  const getItem=(id:string)=>itemView(readContext(),id);
  const getLoan=(id:string)=>{
    const c=readContext();const l=state.loans.find(row=>row.id===id);
    return l?ordinaryLoan(c,l):null;
  };
  const getReservation=(id:string)=>{
    const c=readContext();const l=state.loans.find(row=>row.id===id);
    return l?privateLoan(c,l):null;
  };
  const prune=()=>{
    const removed=new Set(state.loans.filter(l=>(!l.ownerId || !l.ownerVisible) && (!l.borrowerId || !l.borrowerVisible)).map(l=>l.id));
    for(const [key,r] of state.receipts)if(r.loanId && removed.has(r.loanId))state.receipts.set(key,consumed(r));
    state.loans=state.loans.filter(l=>!removed.has(l.id));
    state.items=state.items.filter(i=>i.ownerId!==null || state.loans.some(l=>l.itemId===i.id));
  };
  return {
    getItem,getLoan,getReservation,
    listDateItems(query:ReservationSearch) {
      const c=readContext();
      const bounds=reservationPageInput(query,'demo');
      const denied=dateWindowProblem(query,c.today);
      if(denied)throw new Error(denied);
      const cards=state.items.filter(i=>(query.itemId===undefined || query.itemId===i.id) && i.ownerId!==c.me!.id &&
        canReadLendingItem(c,i) && !dateConflict(i.id,query,c.today,state.loans))
        .map(({id,title,category,area,revision,createdAt}):ReservationCard=>({id,title,category,area,revision,createdAt}));
      return datePage(cards,bounds);
    },
    listMyReservations(query:ReservationList) {
      const c=readContext();
      const bounds=reservationPageInput(query,'demo');
      if(query.scope!=='current' && query.scope!=='history')throw new Error('Choose Current or History.');
      const records=state.loans.filter(l=>l.pickupOn && !l.handedOverAt && (query.scope==='current')===currentReservation(l))
        .map(l=>privateLoan(c,l)).filter((r):r is ReservationRecord=>r?.kind==='reservation');
      return datePage(records,bounds);
    },
    listItems(query:LendingItemQuery) {
      const c=readContext();if(!['available','mine'].includes(query.scope))throw new Error('Choose Available or My items.');
      const rows=state.items.filter(i=>query.scope!=='mine' || i.ownerId===c.me!.id).map(i=>catalogueItem(c,i,state.loans))
        .filter((i):i is NonNullable<typeof i>=>!!i && (query.scope==='mine' || i.available));
      return page(rows,query);
    },
    listMyLoans(query:LendingLoanQuery) {
      const c=readContext();if(query.scope && !['current','history'].includes(query.scope))throw new Error('Choose Current loans or History.');
      const rows=state.loans.filter(legacyVisibleLoan).filter(l=>(!query.itemId || l.itemId===query.itemId) && (!query.scope || (query.scope==='history')===terminalLoan(l)))
        .map(l=>ordinaryLoan(c,l)).filter((l):l is NonNullable<typeof l>=>!!l);
      return page(rows,query);
    },
    async execute(raw:LendingCommand,guard:LendingGuard):Promise<LendingResult> {
      guard();const actor=current().me!.id;lendingCommandRpc(raw);
      const command=JSON.parse(JSON.stringify(raw)) as LendingCommand;const rpc=lendingCommandRpc(command);
      const run=async():Promise<LendingResult>=>{
        const recheck=()=>{guard();const c=current();if(c.me!.id!==actor)throw new Error(LENDING_ACCOUNT_CHANGED);return c;};
        recheck();const key=receiptKey(actor,command.requestId);const receipt=state.receipts.get(key);
        if(receipt?.removed)return {removed:true} as const;
        const {p_request:_request,...payload}=rpc.args;
        const fingerprint=await io.sha256(canonicalLending({name:rpc.name,args:payload}));const actorContext=recheck();
        const operation=command.operation;
        const dated=isLendingDateOperation(operation);
        if(receipt) {
          if(receipt.fingerprint!==fingerprint)throw new Error('This request key was used for a different action.');
          const stored=receipt.loanId && state.loans.find(row=>row.id===receipt.loanId);
          const source=stored && loanSource(stored);
          const visible=receipt.loanId
            ? stored && source && (dated?!!stored.pickupOn:legacyVisibleLoan(stored)) && lendingParticipant(actorContext,source,stored)
            : receipt.itemId && itemView(actorContext,receipt.itemId);
          return visible?{...receipt.result!}:{removed:true} as const;
        }
        const {at:now,day}=sampleLendingInstant(io.now);
        const c={...actorContext,today:day};
        let result:LendingResult;
        let item=state.items.find(i=>i.id===command.itemId);
        let loan=state.loans.find(l=>l.id===command.loanId);
        if(dated){
          const op=operation;
          const source=op==='request_dates'?item:loan && loanSource(loan);
          if(!source)throw new Error(LENDING_GONE);
          dateSource(c,source,loan,op);
          item=source;
          let next:ReturnType<typeof nextDateLoan>;
          try {
            next=nextDateLoan(c,source,loan,op,command,state.loans,now,io.newId);
          } catch(error) {
            if(!(error instanceof LendingDateBusinessRefusal))throw error;
            state.receipts.set(key,consumed({actorId:actor,requestId:command.requestId,operation:op}));
            throw new LendingDateFinalRefusal(error.message);
          }
          state.loans=loan?state.loans.map(row=>row.id===next.id?next:row):[...state.loans,next];
          loan=next;
          result={reservationId:next.id,itemId:source.id,revision:next.revision,state:next.state};
        } else try {
          if(command.operation==='create_item') {
            const denied=itemProblem(c,command.input);if(denied)throw new Error(denied);
            item={...cleanLendingItem(command.input as unknown as LendingItemInput),id:io.newId(),ownerId:actor,revision:1,createdAt:now,updatedAt:now,takenDownAt:null};
            state.items=[...state.items,item];result={itemId:item.id,revision:item.revision,state:item.state};
          } else if(command.operation==='request_loan') {
            if(!item)throw new Error(LENDING_GONE);const denied=loanRequestProblem(c,item,command.input,state.loans);if(denied)throw new Error(denied);
            loan=newLoan(c,item,command.input as unknown as LoanRequestInput,io.newId(),now);state.loans=[...state.loans,loan];result={itemId:item.id,loanId:loan.id,revision:loan.revision,state:loan.state};
          } else if(command.operation==='update_item' || command.operation==='set_item_state') {
            if(!item || item.ownerId!==actor)throw new Error(LENDING_GONE);if(item.revision!==command.expectedRevision)throw new Error(LENDING_CHANGED);
            if(command.operation==='update_item') {
              const denied=itemProblem(c,command.input,item,state.loans);if(denied)throw new Error(denied);
              item={...item,...cleanLendingItem(command.input as unknown as LendingItemInput),revision:item.revision+1,updatedAt:now};
            } else {
              if(!lendingKeys(command.input,['state']))throw new Error('Choose an item state.');
              const changed=setItemState(c,item,state.loans,command.input.state as ItemState,now);item=changed.item;state.loans=changed.loans;
            }
            state.items=state.items.map(i=>i.id===item!.id?item!:i);result={itemId:item.id,revision:item.revision,state:item.state};
          } else {
            if(!loan || !legacyVisibleLoan(loan))throw new Error(LENDING_GONE);
            item=loanSource(loan);if(!item || !lendingParticipant(c,item,loan))throw new Error(LENDING_GONE);
            if(loan.revision!==command.expectedRevision)throw new Error(LENDING_CHANGED);
            const changed=applyLoanAction(c,item,loan,command.operation as LoanAction,command.input,state.loans,now);item=changed.item;loan=changed.loan;
            state.items=state.items.map(i=>i.id===item!.id?item!:i);state.loans=state.loans.map(l=>l.id===loan!.id?loan!:l);
            result={itemId:item.id,loanId:loan.id,revision:loan.revision,state:loan.state};
          }
        } catch(error) {throw new LendingRefused(error instanceof Error?error.message:'This action was refused.');}
        state.receipts.set(key,{actorId:actor,requestId:command.requestId,operation:command.operation,fingerprint,itemId:item?.id,loanId:loan?.id,result});
        if((command.operation==='remove_my_history' || command.operation==='remove_date_history') && loan) {
          for(const [k,r] of state.receipts)if(r.actorId===actor && r.loanId===loan.id)state.receipts.set(k,consumed(r));
          prune();return {removed:true};
        }
        return {...result};
      };
      const pending=tail.then(run);tail=pending.catch(()=>{});return pending;
    },
    eraseAccount(actor:string) {
      erased.add(actor);const removed=eraseLendingAccount(actor,state.items,state.loans,io.now());
      const surviving=new Set(removed.loans.map(l=>l.id));
      for(const [key,r] of state.receipts) {
        if(r.actorId===actor)state.receipts.delete(key);
        else if(r.loanId && !surviving.has(r.loanId))state.receipts.set(key,consumed(r));
      }
      state.items=removed.items;state.loans=removed.loans;prune();
    },
  };
}
export type LendingDemoStore=ReturnType<typeof createLendingDemoStore>;
