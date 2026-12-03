import { isRealIsoDate } from './dates';
import {
  activeCustody, dateHoldConflict, lendingParticipant, LENDING_HIDDEN_TITLE,
  type LendingContext, type LendingItem, type LendingItemView, type LendingLoanView,
  type LendingStoredLoan, type LendingTerms, type LendingWindow,
} from './lending';
import { postingRulesProblem } from './postingRules';
import { melbourneDate } from './rides';

export { windowsOverlap, type LendingStoredLoan, type LendingWindow } from './lending';

export const RESERVATION_STATES = ['date_requested','date_held','withdrawn','declined','cancelled'] as const;
export type ReservationState = typeof RESERVATION_STATES[number];
export const RESERVATION_ACTIONS = [
  'accept_dates','agree_dates','handover_dates','withdraw_dates','decline_dates','cancel_dates','remove_date_history',
] as const;
export type ReservationAction = typeof RESERVATION_ACTIONS[number];
export type LendingDateOperation = 'request_dates' | ReservationAction;
export type ReservationCard = Pick<LendingItemView,'id'|'title'|'category'|'area'|'revision'|'createdAt'>;
export type ReservationRecord = {
  kind:'reservation'; id:string; itemId:string; revision:number; state:ReservationState;
  pickupOn:string; dueOn:string; role:'owner'|'borrower'; visibility:'participant'|'settlement';
  itemTitle:string; counterparty:LendingLoanView['counterparty']; terms:LendingTerms|null;
  acceptedCondition:string; acknowledgedAt:string|null;
  timing:'upcoming'|'pickup_day'|'after_planned_pickup'|'window_ended'|'ended';
  pickupBlocked:boolean; actions:ReservationAction[]; createdAt:string; updatedAt:string; endedReason:string|null;
};
export type ReservationDetail = ReservationRecord | {kind:'loan';loanId:string;pickupOn:string;dueOn:string};
export type ReservationResult = {reservationId:string;itemId:string;revision:number;state:ReservationState|'out'} | {removed:true};
export type ReservationSearch = LendingWindow & {itemId?:string;cursor?:string|null;limit?:number|null};
export type ReservationList = {scope:'current'|'history';cursor?:string|null;limit?:number|null};

export type LendingInstant = {at:string;day:string};
export function sampleLendingInstant(now:()=>string):LendingInstant {
  const at=now();
  return {at,day:melbourneDate(at)};
}

export type LendingDateFailureCode =
  'stale_day'|'stale_revision'|'overlap'|'physical_slot'|'window_closed'|'window_early'|'duplicate_request'|'state_changed';
export class LendingDateBusinessRefusal extends Error {
  constructor(readonly code:LendingDateFailureCode, message:string) { super(message); }
}

export function isLendingDateOperation(operation:unknown):operation is LendingDateOperation {
  return operation==='request_dates' || typeof operation==='string' && (RESERVATION_ACTIONS as readonly string[]).includes(operation);
}
export function isLendingIsoDate(value:unknown):value is string {
  return typeof value==='string' && value.length===10 && isRealIsoDate(value);
}
export function dateWindowProblem(window:LendingWindow,today:string):string|null {
  if(!isLendingIsoDate(window.pickupOn) || !isLendingIsoDate(window.dueOn)) return 'Choose real planned pickup and return-by dates.';
  if(window.pickupOn<=today) return 'Choose a planned pickup date after today.';
  if(window.dueOn<window.pickupOn) return 'Choose a return-by date on or after planned pickup.';
  return null;
}
export function reservationTiming(state:ReservationState,window:LendingWindow,today:string):ReservationRecord['timing'] {
  if(state!=='date_requested' && state!=='date_held') return 'ended';
  if(today>window.dueOn) return 'window_ended';
  if(today===window.pickupOn) return 'pickup_day';
  return today<window.pickupOn?'upcoming':'after_planned_pickup';
}
export function dateConflict(itemId:string,window:LendingWindow,today:string,rows:readonly LendingStoredLoan[],ignoreId?:string):boolean {
  return dateHoldConflict(itemId,window,rows,ignoreId) ||
    rows.some(row=>row.itemId===itemId && row.id!==ignoreId && activeCustody(row) &&
      (row.dueOn<today || row.dueOn>=window.pickupOn));
}

type ReservationCapability = Pick<ReservationRecord,'role'|'state'|'visibility'|'timing'|'acknowledgedAt'|'pickupBlocked'>;
/** Validate the capabilities implied by the record itself. The current item and actor may restrict them further. */
export function reservationActionAllowed(record:ReservationCapability,action:ReservationAction):boolean {
  const {role,state,visibility,timing,acknowledgedAt,pickupBlocked}=record;
  const full=visibility==='participant';
  switch(action) {
    case 'accept_dates': return full && role==='owner' && state==='date_requested' && timing!=='window_ended';
    case 'agree_dates': return full && role==='borrower' && state==='date_held' && !acknowledgedAt && timing!=='window_ended';
    case 'handover_dates': return full && role==='owner' && state==='date_held' && !!acknowledgedAt && !pickupBlocked &&
      (timing==='pickup_day' || timing==='after_planned_pickup');
    case 'withdraw_dates': return role==='borrower' && state==='date_requested';
    case 'decline_dates': return role==='owner' && state==='date_requested';
    case 'cancel_dates': return state==='date_held';
    case 'remove_date_history': return timing==='ended';
  }
}

export function reservationRecord(c:LendingContext,item:LendingItem,row:LendingStoredLoan,rows:readonly LendingStoredLoan[]):ReservationDetail|null {
  if(!row.pickupOn) return null;
  const participant=lendingParticipant(c,item,row);
  if(!participant) return null;
  const {pickupOn,dueOn}=row;
  if(row.handedOverAt) {
    if(row.state==='out' || row.state==='return_claimed' || row.state==='returned')return {kind:'loan',loanId:row.id,pickupOn,dueOn};
    return null;
  }
  if(row.state==='requested' || row.state==='reserved' || row.state==='out' || row.state==='return_claimed' || row.state==='returned') return null;
  const {role,full,counterparty}=participant;
  const window={pickupOn,dueOn};
  const timing=reservationTiming(row.state,window,c.today);
  const pickupBlocked=full && row.state==='date_held' && !!row.acknowledgedAt &&
    (timing==='pickup_day' || timing==='after_planned_pickup') &&
    (rows.some(other=>other.itemId===item.id && other.id!==row.id && activeCustody(other)) || dateHoldConflict(item.id,window,rows,row.id));
  const record:ReservationRecord={
    kind:'reservation',id:row.id,itemId:row.itemId,revision:row.revision,state:row.state,pickupOn,dueOn,role,
    visibility:full?'participant':'settlement',itemTitle:full || role==='owner'?item.title:LENDING_HIDDEN_TITLE,
    counterparty,terms:full?row.terms:null,acceptedCondition:full || role==='owner'?row.acceptedCondition:'',
    acknowledgedAt:row.acknowledgedAt,timing,pickupBlocked,actions:[],createdAt:row.createdAt,updatedAt:row.updatedAt,endedReason:row.endedReason,
  };
  record.actions=RESERVATION_ACTIONS.filter(action=>reservationActionAllowed(record,action) &&
    (action!=='accept_dates' || item.state==='listed' && item.revision===row.itemRevision && !postingRulesProblem(c.me) &&
      !dateConflict(item.id,window,c.today,rows,row.id)));
  return record;
}
