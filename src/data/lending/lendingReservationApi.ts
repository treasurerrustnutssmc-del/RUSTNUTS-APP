import { LENDING_CATEGORIES, LENDING_HIDDEN_TITLE } from '../../domain/lending';
import {
  isLendingDateOperation, isLendingIsoDate, reservationActionAllowed, RESERVATION_ACTIONS, RESERVATION_STATES,
  type LendingDateOperation, type LendingWindow, type ReservationCard, type ReservationDetail,
  type ReservationRecord, type ReservationResult,
} from '../../domain/lendingReservations';
import {
  counterparty, enumValue, id, object, record, revision, terms, text, timestamp, unreadable, type LendingPage,
} from './lendingApi';
import { LendingDateFinalRefusal, type LendingResultTarget } from './lendingSession';

const reservationTimings = ['upcoming','pickup_day','after_planned_pickup','window_ended','ended'];
const itemKeys = ['id','title','category','area','revision','createdAt'];
const reservationKeys = [
  'kind','id','itemId','revision','state','pickupOn','dueOn','role','visibility','itemTitle','counterparty','terms',
  'acceptedCondition','acknowledgedAt','timing','pickupBlocked','actions','createdAt','updatedAt','endedReason',
];
const instantPattern = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const instant = (raw:unknown):raw is string => timestamp(raw) && raw.trim()===raw && instantPattern.test(raw) && isLendingIsoDate(raw.slice(0,10));
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readWindow(raw:Record<string,unknown>):LendingWindow {
  if(!isLendingIsoDate(raw.pickupOn) || !isLendingIsoDate(raw.dueOn) || raw.pickupOn>raw.dueOn)throw unreadable();
  return {pickupOn:raw.pickupOn,dueOn:raw.dueOn};
}
export function reservationCardFromJson(raw:unknown,expectedItemId?:string):ReservationCard {
  const r=record(raw,itemKeys);
  if(!id(r.id) || expectedItemId!==undefined && r.id!==expectedItemId || !text(r.title,80) || !r.title ||
    !text(r.area,60) || !enumValue(r.category,LENDING_CATEGORIES) || !revision(r.revision) || !instant(r.createdAt))throw unreadable();
  return {...r} as unknown as ReservationCard;
}
export function reservationRecordFromJson(raw:unknown,expectedReservationId?:string):ReservationRecord {
  const r=record(raw,reservationKeys);
  const window=readWindow(r);
  if(r.kind!=='reservation' || !id(r.id) || expectedReservationId!==undefined && r.id!==expectedReservationId ||
    !id(r.itemId) || !revision(r.revision) || !enumValue(r.state,RESERVATION_STATES) ||
    !enumValue(r.role,['owner','borrower']) || !enumValue(r.visibility,['participant','settlement']) ||
    !text(r.itemTitle,80) || !r.itemTitle || !text(r.acceptedCondition,500) || r.acknowledgedAt!==null && !instant(r.acknowledgedAt) ||
    !enumValue(r.timing,reservationTimings) || typeof r.pickupBlocked!=='boolean' || !instant(r.createdAt) || !instant(r.updatedAt) ||
    r.endedReason!==null && !text(r.endedReason,100) || !Array.isArray(r.actions) ||
    r.actions.some(action=>!enumValue(action,RESERVATION_ACTIONS)) || new Set(r.actions).size!==r.actions.length)throw unreadable();

  const other=counterparty(r.counterparty);
  const acceptedTerms=terms(r.terms);
  const current=r.state==='date_requested' || r.state==='date_held';
  const full=r.visibility==='participant';
  const inWindow=r.timing==='pickup_day' || r.timing==='after_planned_pickup';
  if(current===(r.timing==='ended') || r.timing==='after_planned_pickup' && window.pickupOn===window.dueOn ||
    current && r.endedReason!==null || r.pickupBlocked && !(full && r.state==='date_held' && r.acknowledgedAt && inWindow))throw unreadable();
  if(full ? other===null || r.state==='date_held' && acceptedTerms===null :
    other!==null || acceptedTerms!==null || r.role==='borrower' && (r.acceptedCondition!=='' || r.itemTitle!==LENDING_HIDDEN_TITLE))throw unreadable();
  if((r.state==='date_requested' || r.state==='withdrawn' || r.state==='declined') &&
    (r.acknowledgedAt!==null || acceptedTerms!==null || r.acceptedCondition!==''))throw unreadable();
  const view={...r,counterparty:other,terms:acceptedTerms,actions:[...r.actions]} as unknown as ReservationRecord;
  if(view.actions.some(action=>!reservationActionAllowed(view,action)))throw unreadable();
  return view;
}
export function reservationDetailFromJson(raw:unknown,expectedLoanId?:string):ReservationDetail|null {
  if(raw===null)return null;
  if(object(raw) && raw.kind==='loan') {
    const p=record(raw,['kind','loanId','pickupOn','dueOn']);
    if(!id(p.loanId) || expectedLoanId!==undefined && p.loanId!==expectedLoanId)throw unreadable();
    return {kind:'loan',loanId:p.loanId,...readWindow(p)};
  }
  return reservationRecordFromJson(raw,expectedLoanId);
}

const resultStates:Record<LendingDateOperation,readonly Exclude<ReservationResult,{removed:true}>['state'][]>={
  request_dates:['date_requested'],accept_dates:['date_held'],agree_dates:['date_held'],handover_dates:['out'],
  withdraw_dates:['withdrawn'],decline_dates:['declined'],cancel_dates:['cancelled'],remove_date_history:[],
};
export function reservationResultFromJson(raw:unknown,command:LendingResultTarget):ReservationResult {
  if(!isLendingDateOperation(command.operation) || !object(raw))throw unreadable();
  const keys=Object.keys(raw);
  if(keys.length===1 && keys.includes('removed') && raw.removed===true)return {removed:true};
  if(keys.length===2 && keys.includes('refused') && keys.includes('final') && typeof raw.refused==='string' && raw.final===true)
    throw new LendingDateFinalRefusal(raw.refused);
  if(keys.length===1 && keys.includes('refused') && typeof raw.refused==='string')throw new Error(raw.refused);
  const r=record(raw,['reservationId','itemId','revision','state']);
  if(!id(r.reservationId) || !id(r.itemId) || !revision(r.revision) || !enumValue(r.state,resultStates[command.operation]) ||
    command.itemId!==undefined && r.itemId!==command.itemId || command.loanId!==undefined && r.reservationId!==command.loanId)throw unreadable();
  return {...r} as ReservationResult;
}

type ReservationCursor = Pick<ReservationCard,'id'|'createdAt'>;
type ReservationPageMode = 'demo'|'live';
const invalidCursor=()=>new Error('That page is no longer valid. Refresh the list.');
function readCursor(cursor:unknown,mode:ReservationPageMode):ReservationCursor {
  if(!cursorText(cursor))throw invalidCursor();
  try {
    const r=record(JSON.parse(cursor),['id','createdAt']);
    if(!id(r.id) || r.id.trim()!==r.id || mode==='live' && !uuidPattern.test(r.id) || !instant(r.createdAt))throw invalidCursor();
    return {id:r.id,createdAt:r.createdAt};
  } catch {
    throw invalidCursor();
  }
}
function cursorText(cursor:unknown):cursor is string {
  return typeof cursor==='string' && cursor.length>0 && cursor.length<=1000;
}
export function reservationPageInput(query:{cursor?:string|null;limit?:number|null},mode:ReservationPageMode):{limit:number;after:ReservationCursor|null} {
  const requested=query.limit??30;
  if(!Number.isInteger(requested))throw new Error('Choose a whole number of records.');
  return {limit:Math.max(1,Math.min(100,requested)),after:query.cursor==null?null:readCursor(query.cursor,mode)};
}
export function reservationPageFromJson<T extends ReservationCard|ReservationRecord>(raw:unknown,parse:(row:unknown)=>T,mode:ReservationPageMode):LendingPage<T> {
  const r=record(raw,['items','nextCursor']);
  if(!Array.isArray(r.items) || r.items.length>100 || r.nextCursor!==null && !cursorText(r.nextCursor))throw unreadable();
  const items=r.items.map(row=>parse(row));
  if(new Set(items.map(item=>item.id)).size!==items.length)throw unreadable();
  if(r.nextCursor!==null) {
    const after=readCursor(r.nextCursor,mode);
    const last=items.at(-1);
    if(!last || after.id!==last.id || after.createdAt!==last.createdAt)throw unreadable();
  }
  return {items,nextCursor:r.nextCursor};
}
