import {
  applyLoanAction, catalogueItem, cleanLendingItem, eraseLendingAccount, itemProblem, lendingActorAllowed, lendingKeys, loanRequestProblem, loanView, newLoan, setItemState, terminalLoan,
  LENDING_CHANGED, LENDING_DENIED, LENDING_GONE, type ItemState, type LendingContext, type LendingItem, type LendingItemInput, type LendingLoan, type LoanAction, type LoanRequestInput,
} from '../../domain/lending';
import { lendingCommandRpc, type LendingPage } from './lendingApi';
import { canonicalLending, LendingRefused, LENDING_ACCOUNT_CHANGED, type LendingCommand, type LendingGuard, type LendingResult } from './lendingSession';

export interface LendingDemoReceipt {
  actorId:string;requestId:string;operation:string;fingerprint?:string;itemId?:string;loanId?:string;result?:LendingResult;removed?:true;
}
export interface LendingDemoState {items:LendingItem[];loans:LendingLoan[];receipts:Map<string,LendingDemoReceipt>}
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
/** In-memory demo transactions. The state stays in this feature provider, never in ClubData. */
export function createLendingDemoStore(io:DemoIO,state:LendingDemoState=emptyLendingDemoState()) {
  let tail:Promise<unknown>=Promise.resolve();const erased=new Set<string>();
  const context=()=>{const c=io.context();return {...c,authIds:c.authIds.filter(id=>!erased.has(id))};};
  const current=()=>{const c=context();if(!lendingActorAllowed(c))throw new Error(LENDING_DENIED);return c;};
  const getItem=(id:string)=>{const c=current();const i=state.items.find(i=>i.id===id);return i?catalogueItem(c,i,state.loans):null;};
  const getLoan=(id:string)=>{const c=current();const l=state.loans.find(l=>l.id===id);const i=l && state.items.find(i=>i.id===l.itemId);return l && i?loanView(c,i,l,state.loans):null;};
  const prune=()=>{
    const removed=new Set(state.loans.filter(l=>(!l.ownerId || !l.ownerVisible) && (!l.borrowerId || !l.borrowerVisible)).map(l=>l.id));
    for(const [key,r] of state.receipts)if(r.loanId && removed.has(r.loanId))state.receipts.set(key,consumed(r));
    state.loans=state.loans.filter(l=>!removed.has(l.id));
    state.items=state.items.filter(i=>i.ownerId!==null || state.loans.some(l=>l.itemId===i.id));
  };
  return {
    getItem,getLoan,
    listItems(query:LendingItemQuery) {
      const c=current();if(!['available','mine'].includes(query.scope))throw new Error('Choose Available or My items.');
      const rows=state.items.filter(i=>query.scope!=='mine' || i.ownerId===c.me!.id).map(i=>catalogueItem(c,i,state.loans))
        .filter((i):i is NonNullable<typeof i>=>!!i && (query.scope==='mine' || i.available));
      return page(rows,query);
    },
    listMyLoans(query:LendingLoanQuery) {
      const c=current();if(query.scope && !['current','history'].includes(query.scope))throw new Error('Choose Current loans or History.');
      const rows=state.loans.filter(l=>(!query.itemId || l.itemId===query.itemId) && (!query.scope || (query.scope==='history')===terminalLoan(l)))
        .map(l=>{const i=state.items.find(i=>i.id===l.itemId);return i?loanView(c,i,l,state.loans):null;}).filter((l):l is NonNullable<typeof l>=>!!l);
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
        const fingerprint=await io.sha256(canonicalLending({name:rpc.name,args:payload}));const c=recheck();
        if(receipt) {
          if(receipt.fingerprint!==fingerprint)throw new Error('This request key was used for a different action.');
          const visible=receipt.loanId?getLoan(receipt.loanId):receipt.itemId?getItem(receipt.itemId):null;
          return visible?{...receipt.result!}:{removed:true} as const;
        }
        let result:LendingResult;const now=io.now();let item=state.items.find(i=>i.id===command.itemId);let loan=state.loans.find(l=>l.id===command.loanId);
        try {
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
            if(!loan)throw new Error(LENDING_GONE);item=state.items.find(i=>i.id===loan!.itemId);if(!item)throw new Error(LENDING_GONE);
            if(!(loan.ownerId===actor && loan.ownerVisible || loan.borrowerId===actor && loan.borrowerVisible))throw new Error(LENDING_GONE);
            if(loan.revision!==command.expectedRevision)throw new Error(LENDING_CHANGED);
            const changed=applyLoanAction(c,item,loan,command.operation as LoanAction,command.input,state.loans,now);item=changed.item;loan=changed.loan;
            state.items=state.items.map(i=>i.id===item!.id?item!:i);state.loans=state.loans.map(l=>l.id===loan!.id?loan!:l);
            result={itemId:item.id,loanId:loan.id,revision:loan.revision,state:loan.state};
          }
        } catch(error) {throw new LendingRefused(error instanceof Error?error.message:'This action was refused.');}
        state.receipts.set(key,{actorId:actor,requestId:command.requestId,operation:command.operation,fingerprint,itemId:item?.id,loanId:loan?.id,result});
        if(command.operation==='remove_my_history' && loan) {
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
