import { LENDING_CATEGORIES, LOAN_ACTIONS, lendingKeys, type LendingItemView, type LendingLoanView } from '../../domain/lending';
import { isRealIsoDate } from '../../domain/dates';
import { LendingRefused, type LendingCommand, type LendingResult } from './lendingSession';

const unreadable=()=>new Error('The lending record could not be read. Refresh and try again.');
const object=(v:unknown):v is Record<string,unknown>=>!!v && typeof v==='object' && !Array.isArray(v);
const text=(v:unknown,max=2000)=>typeof v==='string' && [...v].length<=max;
const id=(v:unknown)=>text(v,100) && (v as string).length>0;
const revision=(v:unknown)=>Number.isSafeInteger(v) && Number(v)>0;
const timestamp=(v:unknown)=>typeof v==='string' && Number.isFinite(Date.parse(v));
const nullableStamp=(v:unknown)=>v===null || timestamp(v);
const enumValue=(v:unknown,values:readonly string[]):v is string=>typeof v==='string' && values.includes(v);
const itemStates=['listed','paused','archived'];
const loanStates=['requested','reserved','out','return_claimed','withdrawn','declined','cancelled','returned'];
function record(raw:unknown,keys:readonly string[]) {
  if(!object(raw) || !lendingKeys(raw,keys) || keys.some(k=>!(k in raw)))throw unreadable();return raw;
}
export function lendingItemFromJson(raw:unknown):LendingItemView|null {
  if(raw===null)return null;
  const r=record(raw,['id','ownerId','category','title','description','area','audienceChapterId','state','revision','createdAt','updatedAt','takenDownAt','available']);
  if(!id(r.id) || !id(r.ownerId) || !enumValue(r.category,LENDING_CATEGORIES) || !text(r.title,80) || !r.title ||
    !text(r.description,1000) || !text(r.area,60) || r.audienceChapterId!==null && !id(r.audienceChapterId) ||
    !enumValue(r.state,itemStates) || !revision(r.revision) || !timestamp(r.createdAt) || !timestamp(r.updatedAt) || !nullableStamp(r.takenDownAt) || typeof r.available!=='boolean')throw unreadable();
  return {...r} as unknown as LendingItemView;
}
function terms(raw:unknown) {
  if(raw===null)return null;const r=record(raw,['title','description','category','area']);
  if(!text(r.title,80) || !r.title || !text(r.description,1000) || !text(r.area,60) || !enumValue(r.category,LENDING_CATEGORIES))throw unreadable();
  return {...r} as unknown as NonNullable<LendingLoanView['terms']>;
}
export function lendingLoanFromJson(raw:unknown):LendingLoanView|null {
  if(raw===null)return null;
  const r=record(raw,['id','itemId','revision','state','dueOn','role','visibility','itemTitle','counterparty','terms','acceptedCondition','returnCondition','receiptCondition',
    'acknowledgedAt','handedOverAt','returnClaimedAt','returnedAt','endedAt','endedReason','createdAt','updatedAt','timing','actions']);
  if(!id(r.id) || !id(r.itemId) || !revision(r.revision) || !enumValue(r.state,loanStates) || typeof r.dueOn!=='string' || !isRealIsoDate(r.dueOn) ||
    !enumValue(r.role,['owner','borrower']) || !enumValue(r.visibility,['participant','settlement']) || !text(r.itemTitle,80) ||
    !enumValue(r.timing,['current','expired','overdue','ended']) || !timestamp(r.createdAt) || !timestamp(r.updatedAt) ||
    !['acknowledgedAt','handedOverAt','returnClaimedAt','returnedAt','endedAt'].every(k=>nullableStamp(r[k])) || r.endedReason!==null && !text(r.endedReason,100) ||
    !['acceptedCondition','returnCondition','receiptCondition'].every(k=>text(r[k],500)) || !Array.isArray(r.actions) || r.actions.some(a=>!enumValue(a,LOAN_ACTIONS)) || new Set(r.actions).size!==r.actions.length)throw unreadable();
  let counterparty:LendingLoanView['counterparty']=null;
  if(r.counterparty!==null) {const p=record(r.counterparty,['id','name']);if(!id(p.id) || !text(p.name,200))throw unreadable();counterparty={id:p.id as string,name:p.name as string};}
  const acceptedTerms=terms(r.terms);
  if(r.visibility==='settlement' && (counterparty!==null || acceptedTerms!==null || r.role==='borrower' && (r.acceptedCondition!=='' || r.receiptCondition!=='') || r.role==='owner' && r.returnCondition!==''))throw unreadable();
  if(r.visibility==='participant' && counterparty===null)throw unreadable();
  return {...r,counterparty,terms:acceptedTerms,actions:[...r.actions]} as unknown as LendingLoanView;
}
export interface LendingPage<T> {items:T[];nextCursor:string|null}
export function lendingPageFromJson<T>(raw:unknown,parse:(r:unknown)=>T|null):LendingPage<T> {
  const r=record(raw,['items','nextCursor']);
  if(!Array.isArray(r.items) || r.items.length>100 || r.nextCursor!==null && !text(r.nextCursor,1000))throw unreadable();
  const items=r.items.map(parse);if(items.some(i=>i===null))throw unreadable();
  return {items:items as T[],nextCursor:r.nextCursor as string|null};
}
export function lendingResultFromJson(raw:unknown):LendingResult {
  if(!object(raw))throw unreadable();
  if(Object.keys(raw).length===1 && typeof raw.refused==='string')throw new LendingRefused(raw.refused);
  if(Object.keys(raw).length===1 && raw.removed===true)return {removed:true};
  if(!lendingKeys(raw,['itemId','loanId','revision','state']) || !id(raw.itemId) || !revision(raw.revision) ||
    raw.loanId!==undefined && !id(raw.loanId) || !enumValue(raw.state,raw.loanId===undefined?itemStates:loanStates))throw unreadable();
  return {...raw} as LendingResult;
}
export function lendingCommandRpc(c:LendingCommand):{name:string;args:Record<string,unknown>} {
  if(!object(c) || !id(c.requestId) || !object(c.input) || !enumValue(c.operation,['create_item','update_item','set_item_state','request_loan',...LOAN_ACTIONS]))throw new Error('Check this lending action.');
  const sourceKeys=c.operation==='create_item'?[]:c.operation==='request_loan'?['itemId']:
    c.operation==='update_item' || c.operation==='set_item_state'?['itemId','expectedRevision']:['loanId','expectedRevision'];
  const inputKeys=c.operation==='create_item' || c.operation==='update_item'?['category','title','description','area','audienceChapterId','state']:
    c.operation==='set_item_state'?['state']:c.operation==='request_loan'?['dueOn','expectedItemRevision']:
    ['accept','claim_return','confirm_return'].includes(c.operation)?['conditionNote']:[];
  if(!lendingKeys(c,['requestId','operation','input',...sourceKeys]) || !lendingKeys(c.input,inputKeys))throw new Error('Check this lending action.');
  const common={p_request:c.requestId,p_input:c.input};
  if(c.operation==='create_item')return {name:'create_lending_item',args:common};
  if(c.operation==='request_loan') {if(!id(c.itemId))throw unreadable();return {name:'request_lending_loan',args:{...common,p_item:c.itemId}};}
  if(!revision(c.expectedRevision))throw new Error('Refresh this record before changing it.');
  if(c.operation==='update_item' || c.operation==='set_item_state') {
    if(!id(c.itemId))throw unreadable();
    return {name:c.operation==='update_item'?'update_lending_item':'set_lending_item_state',args:{...common,p_item:c.itemId,p_revision:c.expectedRevision}};
  }
  if(!(LOAN_ACTIONS as readonly string[]).includes(c.operation) || !id(c.loanId))throw unreadable();
  return {name:'act_on_lending_loan',args:{...common,p_loan:c.loanId,p_revision:c.expectedRevision,p_action:c.operation}};
}
