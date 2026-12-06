import { isApprovedMember } from './access';
import { trimWords, type Block } from './chat';
import { addDays, isRealIsoDate } from './dates';
import { postingRulesProblem } from './postingRules';
import { melbourneDate } from './rides';
import type { Member } from './types';

export const LENDING_CATEGORIES = ['tools', 'trailer', 'radio', 'camping', 'other'] as const;
export type LendingCategory = typeof LENDING_CATEGORIES[number];
export type ItemState = 'listed' | 'paused' | 'archived';
export const LOAN_STATES = ['requested','reserved','out','return_claimed','withdrawn','declined','cancelled','returned'] as const;
export type LoanState = typeof LOAN_STATES[number];
export const LOAN_ACTIONS = ['withdraw','decline','accept','acknowledge','cancel','handover','claim_return','withdraw_return_claim','confirm_return','remove_my_history'] as const;
export type LoanAction = typeof LOAN_ACTIONS[number];
export interface LendingItemInput { category: LendingCategory; title: string; description: string; area: string; audienceChapterId: string | null; state: ItemState }
export interface LendingItem extends LendingItemInput { id: string; ownerId: string | null; revision: number; createdAt: string; updatedAt: string; takenDownAt: string | null }
export interface LendingTerms { title: string; description: string; category: LendingCategory; area: string }
export interface LendingLoan {
  id: string; itemId: string; ownerId: string | null; borrowerId: string | null; state: LoanState; dueOn: string;
  itemRevision: number; revision: number; terms: LendingTerms | null;
  acceptedCondition: string; returnCondition: string; receiptCondition: string; ownerVisible: boolean; borrowerVisible: boolean;
  acceptedAt: string | null; acknowledgedAt: string | null; handedOverAt: string | null; returnClaimedAt: string | null;
  returnClaimWithdrawnAt: string | null; returnedAt: string | null; endedAt: string | null; endedReason: string | null;
  createdAt: string; updatedAt: string;
}
export type LendingStoredLoan = Omit<LendingLoan,'state'> & {state:LoanState|'date_requested'|'date_held';pickupOn?:string|null};
export type LendingWindow = {pickupOn:string;dueOn:string};
export interface LendingContext {
  me: Member | null; members: readonly Member[]; authIds: readonly string[]; blocks: readonly Block[];
  reports: readonly { targetId: string; reporterId: string }[]; today: string;
}
export interface LoanRequestInput { dueOn: string; expectedItemRevision: number }
export interface LendingItemView extends LendingItem { available: boolean }
export interface LendingLoanView {
  id: string; itemId: string; revision: number; state: LoanState; dueOn: string; role: 'owner' | 'borrower';
  visibility: 'participant' | 'settlement'; itemTitle: string; counterparty: { id: string; name: string } | null;
  terms: LendingTerms | null; acceptedCondition: string; returnCondition: string; receiptCondition: string;
  acknowledgedAt: string | null; handedOverAt: string | null; returnClaimedAt: string | null; returnedAt: string | null;
  endedAt: string | null; endedReason: string | null; createdAt: string; updatedAt: string;
  timing: 'current' | 'expired' | 'overdue' | 'ended'; actions: LoanAction[];
}
export const LENDING_GONE = 'This item or loan is unavailable.';
export const LENDING_CHANGED = 'This record changed. Refresh it before trying again.';
export const LENDING_DENIED = 'Only approved members can do that.';
export const LENDING_RESTRICTED = 'This arrangement is no longer available for collection. You can still settle an existing loan.';
export const LENDING_ACTIVE = 'This item already has an accepted or current loan.';
export const LENDING_DATE_OVERLAP = 'This item has a collection reserved within those dates.';
const LENDING_LATE_COLLECTION = 'This item has a later collection reserved. Cancel this reservation and make a fresh request.';
export const LENDING_HIDDEN_TITLE = 'Item no longer listed';
export const LENDING_REMOVE_COPY = 'This removes your view and your condition notes. The other participant may keep their own record.';
export const LENDING_CONSENT = 'Both of you can keep a loan record. Removing your history clears your view and notes, not the other person’s record. Deleting your account removes your account identity from that record.';
export const defaultLendingDue = (now: string) => addDays(melbourneDate(now), 7);

export function lendingDueProblem(dueOn: string | null, today: string): string | null {
  if (!dueOn || !isRealIsoDate(dueOn)) return 'Enter a real date in DD/MM/YYYY format.';
  if (dueOn < today) return 'Choose today or a later date.';
  return null;
}
export const activeCustody = (l: Pick<LendingStoredLoan, 'state'>) => ['reserved','out','return_claimed'].includes(l.state);
export const terminalLoan = (l: Pick<LendingStoredLoan, 'state'>) => ['withdrawn','declined','cancelled','returned'].includes(l.state);
export const uncollectedLoan = (l: Pick<LendingStoredLoan, 'state'>) => ['requested','reserved','date_requested','date_held'].includes(l.state);
export function legacyVisibleLoan(row:LendingStoredLoan):row is LendingLoan {
  return (row.pickupOn == null || row.handedOverAt != null) && (LOAN_STATES as readonly string[]).includes(row.state);
}
export function windowsOverlap(a:LendingWindow,b:LendingWindow):boolean {
  return a.pickupOn <= b.dueOn && b.pickupOn <= a.dueOn;
}
export function dateHoldConflict(itemId:string, window:LendingWindow, rows:readonly LendingStoredLoan[], ignoreId?:string):boolean {
  return rows.some(row => row.itemId === itemId && row.id !== ignoreId && row.state === 'date_held' && row.pickupOn != null &&
    windowsOverlap(window, {pickupOn:row.pickupOn, dueOn:row.dueOn}));
}
export const lendingActorAllowed = (c: LendingContext) => !!c.me && c.authIds.includes(c.me.id) && isApprovedMember(c.me);
const actorProblem = (c: LendingContext) => lendingActorAllowed(c) ? null : LENDING_DENIED;
const member = (c: LendingContext, id: string | null) => id === c.me?.id ? c.me : c.members.find(m => m.id === id) ?? null;
const eligible = (c: LendingContext, id: string | null) => !!id && c.authIds.includes(id) && isApprovedMember(member(c,id));
const blocked = (c: LendingContext, a: string, b: string) => c.blocks.some(x => x.blockerId===a && x.blockedId===b || x.blockerId===b && x.blockedId===a);
const reported = (c: LendingContext, id: string, actor: string) => c.reports.some(r => r.targetId===id && r.reporterId===actor);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v==='object' && !Array.isArray(v);
export const lendingKeys = (v: unknown, keys: readonly string[]) => object(v) && Object.keys(v).every(k=>keys.includes(k));
const itemKeys = ['category','title','description','area','audienceChapterId','state'];
export function cleanLendingItem(v: LendingItemInput): LendingItemInput {
  return { category:v.category, title:trimWords(v.title), description:trimWords(v.description), area:trimWords(v.area), audienceChapterId:v.audienceChapterId, state:v.state };
}
export function itemProblem(c: LendingContext, raw: unknown, existing?: LendingItem, loans: readonly LendingStoredLoan[] = []): string | null {
  const access=actorProblem(c); if(access || !c.me) return access;
  if(existing && existing.ownerId!==c.me.id) return 'Only the owner can change this item.';
  if(existing && (existing.state==='archived' || existing.takenDownAt)) return 'This item is archived or removed.';
  if(existing && loans.some(l=>l.itemId===existing.id && activeCustody(l))) return 'Settle the current loan before changing the item’s description.';
  if(existing && loans.some(l=>l.itemId===existing.id && l.state==='date_held')) return 'Close the planned collection before changing the item’s details.';
  if(!lendingKeys(raw,itemKeys) || !object(raw) || typeof raw.title!=='string' || typeof raw.description!=='string' || typeof raw.area!=='string' ||
    typeof raw.category!=='string' || !(LENDING_CATEGORIES as readonly string[]).includes(raw.category) || typeof raw.state!=='string' || !['listed','paused','archived'].includes(raw.state) ||
    raw.audienceChapterId!==null && typeof raw.audienceChapterId!=='string') return 'Check the item details.';
  const i=cleanLendingItem(raw as unknown as LendingItemInput);
  if(!i.title || [...i.title].length>80) return 'Name the item in 1 to 80 characters.';
  if([...i.description].length>1000) return 'Keep the description to 1,000 characters at most.';
  if([...i.area].length>60) return 'Keep the area to 60 characters at most.';
  if(i.audienceChapterId!==null && i.audienceChapterId!==c.me.chapterId) return 'Choose your chapter or the whole club.';
  if(!existing && i.state==='archived') return 'Choose Available or Paused for a new item.';
  if(existing && i.state!==existing.state) return 'Use the item’s availability controls to change its state.';
  return postingRulesProblem(c.me);
}
/** The owner can manage an archived item; other members only see its current catalogue offer. */
export function canReadLendingItem(c: LendingContext, i: LendingItem): boolean {
  if(!lendingActorAllowed(c) || !c.me || reported(c,i.id,c.me.id)) return false;
  if(i.ownerId===c.me.id) return true;
  return !!i.ownerId && i.state==='listed' && !i.takenDownAt && eligible(c,i.ownerId) &&
    (i.audienceChapterId===null || i.audienceChapterId===c.me.chapterId) && !blocked(c,c.me.id,i.ownerId);
}
/** Collection requires both parties to retain source access, even when the owner is acting. */
export function lendingPairAllowed(c: LendingContext, i: LendingItem, l: Pick<LendingStoredLoan,'ownerId'|'borrowerId'>): boolean {
  const borrower=member(c,l.borrowerId);
  return !!l.ownerId && !!l.borrowerId && i.ownerId===l.ownerId && i.state!=='archived' && !i.takenDownAt &&
    eligible(c,l.ownerId) && eligible(c,l.borrowerId) && (i.audienceChapterId===null || i.audienceChapterId===borrower?.chapterId) &&
    !blocked(c,l.ownerId,l.borrowerId) && !reported(c,i.id,l.borrowerId) && !reported(c,i.id,l.ownerId);
}
export function lendingParticipant(c:LendingContext, i:LendingItem, l:LendingStoredLoan) {
  if(!lendingActorAllowed(c) || !c.me || l.itemId!==i.id) return null;
  const owner=l.ownerId===c.me.id; const borrower=l.borrowerId===c.me.id;
  if(!owner && !borrower || owner && !l.ownerVisible || borrower && !l.borrowerVisible) return null;
  const full=lendingPairAllowed(c,i,l); const other=full?member(c,owner?l.borrowerId:l.ownerId):null;
  return {role:owner?'owner' as const:'borrower' as const,full,counterparty:other?{id:other.id,name:other.roadName||other.fullName}:null};
}
export function catalogueItem(c: LendingContext, i: LendingItem, loans: readonly LendingStoredLoan[]): LendingItemView | null {
  if(!canReadLendingItem(c,i)) return null;
  return { id:i.id, ownerId:i.ownerId, category:i.category, title:i.title, description:i.description, area:i.area,
    audienceChapterId:i.audienceChapterId, state:i.state, revision:i.revision, createdAt:i.createdAt, updatedAt:i.updatedAt, takenDownAt:i.takenDownAt,
    available:i.state==='listed' && !i.takenDownAt && eligible(c,i.ownerId) && !loans.some(l=>l.itemId===i.id && activeCustody(l)) &&
      !dateHoldConflict(i.id,{pickupOn:c.today,dueOn:c.today},loans) };
}
export function loanRequestProblem(c: LendingContext, i: LendingItem, raw: unknown, loans: readonly LendingStoredLoan[]): string | null {
  const access=actorProblem(c); if(access || !c.me) return access;
  if(!canReadLendingItem(c,i) || i.state!=='listed' || i.takenDownAt) return LENDING_GONE;
  if(i.ownerId===c.me.id) return 'You cannot borrow your own item.';
  if(!lendingKeys(raw,['dueOn','expectedItemRevision']) || !object(raw)) return 'Check the borrowing request.';
  if(raw.expectedItemRevision!==i.revision) return LENDING_CHANGED;
  if(typeof raw.dueOn!=='string' || lendingDueProblem(raw.dueOn,c.today)) return 'Choose today or a future real date.';
  if(loans.some(l=>l.itemId===i.id && activeCustody(l))) return LENDING_ACTIVE;
  if(dateHoldConflict(i.id,{pickupOn:c.today,dueOn:raw.dueOn},loans)) return LENDING_DATE_OVERLAP;
  if(loans.some(l=>l.itemId===i.id && l.borrowerId===c.me!.id && l.state==='requested')) return 'You already have an open request for this item.';
  return postingRulesProblem(c.me);
}
export function newLoan(c: LendingContext, i: LendingItem, input: LoanRequestInput, id: string, now: string): LendingLoan {
  const denied=loanRequestProblem(c,i,input,[]); if(denied) throw new Error(denied);
  return { id,itemId:i.id,ownerId:i.ownerId,borrowerId:c.me!.id,state:'requested',dueOn:input.dueOn,itemRevision:i.revision,revision:1,terms:null,
    acceptedCondition:'',returnCondition:'',receiptCondition:'',ownerVisible:true,borrowerVisible:true,acceptedAt:null,acknowledgedAt:null,
    handedOverAt:null,returnClaimedAt:null,returnClaimWithdrawnAt:null,returnedAt:null,endedAt:null,endedReason:null,createdAt:now,updatedAt:now };
}
export function loanActionProblem(c: LendingContext, i: LendingItem, l: LendingStoredLoan, action: LoanAction, raw: unknown, loans: readonly LendingStoredLoan[]): string | null {
  const access=actorProblem(c); if(access || !c.me) return access;
  const owner=l.ownerId===c.me.id; const borrower=l.borrowerId===c.me.id;
  if(!legacyVisibleLoan(l) || l.itemId!==i.id || !owner && !borrower || owner && !l.ownerVisible || borrower && !l.borrowerVisible) return LENDING_GONE;
  if(!(LOAN_ACTIONS as readonly string[]).includes(action)) return 'Choose a loan action.';
  const takesNote=['accept','claim_return','confirm_return'].includes(action);
  if(!lendingKeys(raw,takesNote?['conditionNote']:[]) || !object(raw) || raw.conditionNote!==undefined && typeof raw.conditionNote!=='string') return 'Check this loan action.';
  const note=typeof raw.conditionNote==='string'?trimWords(raw.conditionNote):'';
  if([...note].length>500) return 'Keep the condition note to 500 characters at most.';
  let valid=false;
  switch(action) {
    case 'withdraw': valid=borrower && l.state==='requested'; break;
    case 'decline': valid=owner && l.state==='requested'; break;
    case 'accept': valid=owner && l.state==='requested'; break;
    case 'acknowledge': valid=borrower && l.state==='reserved' && !l.acknowledgedAt; break;
    case 'cancel': valid=l.state==='reserved'; break;
    case 'handover': valid=owner && l.state==='reserved' && !!l.acknowledgedAt; break;
    case 'claim_return': valid=borrower && l.state==='out'; break;
    case 'withdraw_return_claim': valid=borrower && l.state==='return_claimed'; break;
    case 'confirm_return': valid=owner && ['out','return_claimed'].includes(l.state); break;
    case 'remove_my_history': valid=terminalLoan(l) || borrower && l.ownerId===null && ['out','return_claimed'].includes(l.state); break;
  }
  if(!valid) return 'That action is not available for this loan.';
  if(['accept','acknowledge','handover'].includes(action) && !lendingPairAllowed(c,i,l)) return LENDING_RESTRICTED;
  if(action==='accept') {
    if(i.state!=='listed') return 'This item is paused.';
    if(i.revision!==l.itemRevision) return LENDING_CHANGED;
    if(l.dueOn<c.today) return 'This request has expired. Ask for a new request.';
    if(loans.some(other=>other.itemId===i.id && other.id!==l.id && activeCustody(other))) return LENDING_ACTIVE;
  }
  if(action==='accept' || action==='acknowledge' || action==='handover') {
    if(l.dueOn>=c.today && dateHoldConflict(i.id,{pickupOn:c.today,dueOn:l.dueOn},loans,l.id)) return LENDING_DATE_OVERLAP;
    if(l.dueOn<c.today && loans.some(other=>other.itemId===i.id && other.id!==l.id && other.state==='date_held' && other.dueOn>=c.today))
      return LENDING_LATE_COLLECTION;
  }
  return note || action==='accept' ? postingRulesProblem(c.me) : null;
}
export function applyLoanAction(c: LendingContext, i: LendingItem, l: LendingStoredLoan, action: LoanAction, raw: unknown, loans: readonly LendingStoredLoan[], now: string) {
  const denied=loanActionProblem(c,i,l,action,raw,loans); if(denied) throw new Error(denied);
  if(!legacyVisibleLoan(l)) throw new Error(LENDING_GONE);
  const next:LendingLoan & Pick<LendingStoredLoan,'pickupOn'>={...l,revision:l.revision+1,updatedAt:now};
  let nextItem={...i};
  const note=object(raw) && typeof raw.conditionNote==='string'?trimWords(raw.conditionNote):'';
  switch(action) {
    case 'withdraw': next.state='withdrawn'; next.endedAt=now; break;
    case 'decline': next.state='declined'; next.endedAt=now; break;
    case 'cancel': next.state='cancelled'; next.endedAt=now; break;
    case 'accept': next.state='reserved'; next.acceptedAt=now; next.acceptedCondition=note;
      next.terms={title:i.title,description:i.description,category:i.category,area:i.area}; break;
    case 'acknowledge': next.acknowledgedAt=now; break;
    case 'handover': next.state='out'; next.handedOverAt=now; break;
    case 'claim_return': next.state='return_claimed'; next.returnClaimedAt=now; next.returnCondition=note; break;
    case 'withdraw_return_claim': next.state='out'; next.returnClaimedAt=null; next.returnCondition=''; next.returnClaimWithdrawnAt=now; break;
    case 'confirm_return': next.state='returned'; next.returnedAt=now; next.endedAt=now; next.receiptCondition=note;
      nextItem={...i,state:i.state==='archived'?'archived':'paused',revision:i.revision+1,updatedAt:now}; break;
    case 'remove_my_history':
      if(c.me!.id===l.ownerId) {next.ownerVisible=false;next.acceptedCondition='';next.receiptCondition='';}
      else {next.borrowerVisible=false;next.returnCondition='';} break;
  }
  return {item:nextItem,loan:next};
}
export function setItemState(c: LendingContext, i: LendingItem, loans: readonly LendingLoan[], state: ItemState, now: string):{item:LendingItem;loans:LendingLoan[]};
export function setItemState(c: LendingContext, i: LendingItem, loans: readonly LendingStoredLoan[], state: ItemState, now: string):{item:LendingItem;loans:LendingStoredLoan[]};
export function setItemState(c: LendingContext, i: LendingItem, loans: readonly LendingStoredLoan[], state: ItemState, now: string) {
  if(actorProblem(c) || i.ownerId!==c.me?.id) throw new Error('Only the approved owner can change availability.');
  if(!['listed','paused','archived'].includes(state) || i.state==='archived' || i.takenDownAt) throw new Error('This item is archived or removed.');
  if(state==='listed' && loans.some(l=>l.itemId===i.id && activeCustody(l))) throw new Error(LENDING_ACTIVE);
  if(state==='listed') {const denied=postingRulesProblem(c.me);if(denied) throw new Error(denied);}
  return {item:{...i,state,revision:i.revision+1,updatedAt:now}, loans:loans.map(l=>l.itemId===i.id && state==='archived' && uncollectedLoan(l)
    ? {...l,state:'cancelled' as const,endedAt:now,endedReason:'Item archived',revision:l.revision+1,updatedAt:now}:l)};
}
export function loanView(c: LendingContext, i: LendingItem, l: LendingStoredLoan, loans: readonly LendingStoredLoan[] = [l]): LendingLoanView | null {
  if(!legacyVisibleLoan(l)) return null;
  const participant=lendingParticipant(c,i,l);
  if(!participant) return null;
  const {role,full,counterparty}=participant;
  const owner=role==='owner'; const borrower=role==='borrower';
  return {id:l.id,itemId:l.itemId,revision:l.revision,state:l.state,dueOn:l.dueOn,role,visibility:full?'participant':'settlement',
    itemTitle:full || owner?i.title:LENDING_HIDDEN_TITLE,counterparty,
    terms:full?l.terms:null,acceptedCondition:full || owner?l.acceptedCondition:'',returnCondition:full || borrower?l.returnCondition:'',
    receiptCondition:full || owner?l.receiptCondition:'',acknowledgedAt:l.acknowledgedAt,handedOverAt:l.handedOverAt,
    returnClaimedAt:l.returnClaimedAt,returnedAt:l.returnedAt,endedAt:l.endedAt,endedReason:l.endedReason,createdAt:l.createdAt,updatedAt:l.updatedAt,
    timing:terminalLoan(l)?'ended':l.dueOn<c.today?l.state==='requested'?'expired':'overdue':'current',
    actions:LOAN_ACTIONS.filter(a=>!loanActionProblem(c,i,l,a,{},loans))};
}
/** Erasure clears authored fields and identity; actual physical custody is never inferred. */
export function eraseLendingAccount(actor:string,items:readonly LendingItem[],loans:readonly LendingLoan[],now:string):{items:LendingItem[];loans:LendingLoan[]};
export function eraseLendingAccount(actor:string,items:readonly LendingItem[],loans:readonly LendingStoredLoan[],now:string):{items:LendingItem[];loans:LendingStoredLoan[]};
export function eraseLendingAccount(actor: string, items: readonly LendingItem[], loans: readonly LendingStoredLoan[], now: string) {
  const nextLoans=loans.map(l=>{
    if(l.ownerId!==actor && l.borrowerId!==actor) return l;
    const owner=l.ownerId===actor; const uncollected=uncollectedLoan(l);
    return {...l,ownerId:owner?null:l.ownerId,borrowerId:owner?l.borrowerId:null,ownerVisible:owner?false:l.ownerVisible,borrowerVisible:owner?l.borrowerVisible:false,
      acceptedCondition:owner?'':l.acceptedCondition,receiptCondition:owner?'':l.receiptCondition,returnCondition:owner?l.returnCondition:'',terms:owner?null:l.terms,
      state:uncollected?'cancelled' as const:l.state,endedAt:uncollected?now:l.endedAt,endedReason:uncollected?'Account no longer available':l.endedReason,
      revision:l.revision+1,updatedAt:now};
  }).filter(l=>!!l.ownerId && l.ownerVisible || !!l.borrowerId && l.borrowerVisible);
  const nextItems=items.map(i=>i.ownerId===actor?{...i,ownerId:null,title:LENDING_HIDDEN_TITLE,description:'',area:'',audienceChapterId:null,state:'archived' as const,revision:i.revision+1,updatedAt:now}:i)
    .filter(i=>i.ownerId!==null || nextLoans.some(l=>l.itemId===i.id));
  return {items:nextItems,loans:nextLoans};
}
