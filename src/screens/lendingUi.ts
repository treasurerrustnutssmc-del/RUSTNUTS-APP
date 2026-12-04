import { terminalLoan, type LendingItemView, type LendingLoanView, type LoanAction } from '../domain/lending';
import { isRealIsoDate } from '../domain/dates';
import type { LendingGuard } from '../data/lending/lendingSession';

export const LENDING_CATEGORY_LABEL={tools:'Tools',trailer:'Trailer',radio:'Radio',camping:'Camping',other:'Other'};
export function lendingItemStatus(item:LendingItemView) {return item.takenDownAt?'Taken down':item.state==='archived'?'Archived':item.state==='paused'?'Paused':item.available?'Available':'Accepted or on loan';}
function loanStateWords(loan:LendingLoanView):{status:string;next:string} {
  const owner=loan.role==='owner';
  if(loan.visibility==='settlement'&&['requested','reserved'].includes(loan.state))return {status:loan.state==='requested'?'Request restricted':'Collection restricted',next:'Collection cannot proceed with the current access. Withdraw or cancel this arrangement.'};
  switch(loan.state) {
    case 'requested':
      if(loan.timing==='expired')return {status:'Request expired',next:owner
        ?'The proposed return date has passed. Decline this request so the borrower can choose a new date.'
        :'The proposed return date has passed. Withdraw this request and make a new one if needed.'};
      if(!owner)return {status:'Requested',next:'Your request hasn’t been accepted. If the offer changed, withdraw this request. Review the current details in Borrow gear and make a new request when the item is available.'};
      if(!loan.actions.includes('accept'))return {status:'Requested',next:'You can’t accept this request right now. You can decline it so the borrower can review the current details and make a new request when the item is available.'};
      return {status:'Requested',next:'Review the request and record the condition before accepting.'};
    case 'reserved': {
      const status=loan.acknowledgedAt?'Agreed to collect':'Accepted · agreement needed';
      if(owner&&!loan.acknowledgedAt)return {status,next:'The borrower needs to agree to the recorded condition and return date.'};
      if(!owner&&loan.acknowledgedAt)return {status,next:'You’ve agreed to collect. The owner records any physical handover.'};
      if(loan.actions.includes(owner?'handover':'acknowledge'))return {status,next:owner
        ?'Only mark Handed over when the borrower physically receives the item.'
        :'Review the condition and return date, then choose Agree to collect.'};
      if(!loan.actions.includes('cancel'))return {status,next:'Collection can’t go ahead. Refresh the loan to check your options.'};
      return {status,next:owner
        ?'Collection can’t go ahead. Cancel this collection so the borrower can make a fresh request.'
        :'Collection can’t go ahead. Cancel this collection and make a fresh request if you still need the item.'};
    }
    case 'out':return {status:'On loan',next:owner?'Confirm received back only when the item is physically back with you.':'Return the complete item, then tell the owner you have returned it.'};
    case 'return_claimed':return {status:'Return claimed · awaiting owner',next:'The owner must confirm receipt. This claim does not make the item available again.'};
    case 'returned':return {status:'Received back',next:'The owner confirmed receipt. Confirmation pauses a listed or paused item; archived or taken-down items remain unavailable.'};
    case 'cancelled':return {status:'Cancelled before handover',next:'No handover is recorded for this arrangement.'};
    case 'declined':return {status:'Declined',next:'The owner declined this request.'};
    case 'withdrawn':return {status:'Withdrawn',next:'The borrower withdrew this request.'};
  }
}
export function loanWords(loan:LendingLoanView):{status:string;next:string} {
  const words=loanStateWords(loan);const timing=loan.timing==='expired'?'expired':loan.timing==='overdue'?'overdue':null;
  return timing&&!words.status.toLowerCase().includes(timing)?{...words,status:`${words.status} · ${timing}`}:words;
}
/** Read-only cues for an existing physical loan. Never advances custody or sends a reminder. */
export function loanReturnReminder(loan:LendingLoanView,today:string):{text:string;tone:'normal'|'warn'|'danger'}|null {
  if(loan.state==='return_claimed') {
    if(loan.role==='owner'&&loan.actions.includes('confirm_return'))
      return {text:'Return claimed — confirm only when received',tone:'warn'};
    if(loan.role==='borrower'&&loan.actions.includes('withdraw_return_claim')&&!loan.actions.includes('remove_my_history'))
      return {text:'Return claimed — waiting for receipt',tone:'normal'};
    return {text:'Return claim recorded — open the loan for options',tone:'normal'};
  }
  if(loan.state!=='out'||!isRealIsoDate(today)||!isRealIsoDate(loan.dueOn))return null;
  const days=Math.round((Date.parse(`${loan.dueOn}T00:00:00Z`)-Date.parse(`${today}T00:00:00Z`))/86400000);
  const prefix=loan.role==='owner'?'Due back':'Return due';
  if(days<0)return {text:`Return overdue by ${-days} ${days===-1?'day':'days'}`,tone:'danger'};
  if(days===0)return {text:`${prefix} today`,tone:'warn'};
  if(days===1)return {text:`${prefix} tomorrow`,tone:'warn'};
  return {text:`${prefix} in ${days} days`,tone:'normal'};
}
const ACTION_LABEL:Record<LoanAction,string>={withdraw:'Withdraw request',decline:'Decline request',accept:'Accept request',acknowledge:'Agree to collect',cancel:'Cancel collection',handover:'Handed over',claim_return:'I’ve returned it',withdraw_return_claim:'Withdraw return claim',confirm_return:'Confirm received back',remove_my_history:'Remove from my history'};
export const lendingActionLabel=(action:LoanAction,loan:LendingLoanView)=>action==='remove_my_history'&&!terminalLoan(loan)?'Remove my unresolved record':ACTION_LABEL[action];
export const primaryLoanAction=(loan:LendingLoanView)=>['accept','acknowledge','handover','claim_return','confirm_return'].find(a=>loan.actions.includes(a as LoanAction)) as LoanAction|undefined;
/** The UI has an await boundary beyond the provider; it must check the initiating generation too. */
export async function finishLendingAction<T>(guard:LendingGuard,work:()=>Promise<T>,present:()=>boolean,finish:(result:T)=>void) {
  guard();const result=await work();guard();if(present())finish(result);return result;
}
