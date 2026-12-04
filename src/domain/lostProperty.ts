import { isApprovedMember } from './access';
import type { Block } from './chat';
import { postingRulesProblem } from './postingRules';
import type { ClubData, Member } from './types';

export const LOST_PROPERTY_DENIED='This lost-property notice is unavailable.';
export const LOST_PROPERTY_CHANGED='This notice changed. Refresh before trying again.';
export const LOST_PROPERTY_CONFLICT='This request was already used. Check the original request.';
export const LOST_PROPERTY_INPUT='Choose Lost or Found and a description of 1–160 characters without line breaks.';
export const LOST_PROPERTY_ACCOUNT='Your account changed. Reopen Lost property.';
export const LOST_PROPERTY_UNKNOWN='The result is not confirmed. Check the same request before trying again.';
export class LostPropertyError extends Error {constructor(message:string,readonly code:'denied'|'invalid'|'changed'|'conflict'|'account'|'uncertain'){super(message);}}
export interface LostPropertyContext {me:Member|null;data:ClubData;blocks:readonly Block[];reports:readonly {targetId:string;reporterId:string}[];now:string}
export interface LostPropertyNotice {id:string;rideId:string;ownerId:string;kind:'lost'|'found';description:string;state:'open'|'resolved'|'withdrawn';revision:number;createdAt:string;updatedAt:string;takenDownAt:string|null}
export interface LostPropertyAttempt {requestId:string;id:string;rideId:string;revision:number;action:'post'|'resolve'|'withdraw';kind?:'lost'|'found';description?:string}
export interface LostPropertyReceipt {requestId:string;outcome:'saved'|'removed';id:string|null;revision:number|null;state:LostPropertyNotice['state']|null}
export interface LostPropertyCursor {createdAt:string;id:string}
export interface LostPropertyQuery {scope:'open'|'mine';cursor?:LostPropertyCursor|null;limit?:number}
export interface LostPropertyPage {items:LostPropertyNotice[];nextCursor:LostPropertyCursor|null}
export interface LostPropertyApi {page(rideId:string,query:LostPropertyQuery):Promise<LostPropertyPage>;get(id:string):Promise<LostPropertyNotice|null>;change(attempt:LostPropertyAttempt):Promise<LostPropertyReceipt>;receipt(requestId:string):Promise<LostPropertyReceipt|null>}
export function lostPropertyActor(ctx:LostPropertyContext):Member|null {const member=ctx.data.members.find(m=>m.id===ctx.me?.id);return isApprovedMember(ctx.me)&&isApprovedMember(member??null)?member!:null;}
export function canReadLostProperty(ctx:LostPropertyContext,n:LostPropertyNotice,hideReported=true):boolean {
 const me=lostPropertyActor(ctx);if(!me||!ctx.data.rides.some(r=>r.id===n.rideId))return false;
 if(hideReported&&ctx.reports.some(r=>r.targetId===n.id&&r.reporterId===me.id))return false;
 if(n.ownerId===me.id)return true;
 const owner=ctx.data.members.find(m=>m.id===n.ownerId);
 return isApprovedMember(owner??null)&&n.state==='open'&&!n.takenDownAt&&!ctx.blocks.some(b=>b.blockerId===me.id&&b.blockedId===n.ownerId||b.blockerId===n.ownerId&&b.blockedId===me.id);
}
export function cleanLostPropertyAttempt(a:LostPropertyAttempt):LostPropertyAttempt {return {requestId:a.requestId,id:a.id,rideId:a.rideId,revision:a.revision,action:a.action,...(a.action==='post'?{kind:a.kind,description:a.description?.trim()}: {})};}
export function lostPropertyProblem(ctx:LostPropertyContext,a:LostPropertyAttempt,old?:LostPropertyNotice):string|null {
 const me=lostPropertyActor(ctx);if(!me||!ctx.data.rides.some(r=>r.id===a.rideId))return LOST_PROPERTY_DENIED;
 if(!a.requestId||!a.id||!Number.isSafeInteger(a.revision)||a.revision<0||!['post','resolve','withdraw'].includes(a.action))return LOST_PROPERTY_INPUT;
 if(a.action==='post'){
  if(old||a.revision!==0)return LOST_PROPERTY_CHANGED;
  if(!['lost','found'].includes(a.kind??'')||typeof a.description!=='string'||![...a.description.trim()].length||[...a.description.trim()].length>160||/\p{Cc}/u.test(a.description))return LOST_PROPERTY_INPUT;
  return postingRulesProblem(me);
 }
 if(!old||old.id!==a.id||old.rideId!==a.rideId||old.ownerId!==me.id||old.takenDownAt)return LOST_PROPERTY_DENIED;
 if(old.revision!==a.revision||old.state==='withdrawn'||a.action==='resolve'&&old.state!=='open')return LOST_PROPERTY_CHANGED;
 return null;
}
export function lostPropertyPage(ctx:LostPropertyContext,rideId:string,rows:readonly LostPropertyNotice[],query:LostPropertyQuery):LostPropertyPage {
 if(!lostPropertyActor(ctx)||!ctx.data.rides.some(r=>r.id===rideId))throw new LostPropertyError(LOST_PROPERTY_DENIED,'denied');
 const limit=query.limit??20;const cursor=query.cursor;
 if(!['open','mine'].includes(query.scope)||!Number.isInteger(limit)||limit<1||limit>50||cursor&&(!cursor.id||!Number.isFinite(Date.parse(cursor.createdAt))))throw new LostPropertyError('Refresh this notice list.','invalid');
 const visible=rows.filter(n=>n.rideId===rideId&&canReadLostProperty(ctx,n)&&(query.scope==='mine'?n.ownerId===ctx.me!.id:n.state==='open'&&!n.takenDownAt))
  .filter(n=>!cursor||n.createdAt<cursor.createdAt||n.createdAt===cursor.createdAt&&n.id<cursor.id)
  .sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id));
 const items=visible.slice(0,limit).map(n=>({...n}));const last=items.at(-1);
 return {items,nextCursor:visible.length>limit&&last?{createdAt:last.createdAt,id:last.id}:null};
}
