import {AGREE_FIRST} from '../domain/postingRules';
import {LostPropertyError,LOST_PROPERTY_ACCOUNT,LOST_PROPERTY_CHANGED,LOST_PROPERTY_CONFLICT,LOST_PROPERTY_DENIED,LOST_PROPERTY_INPUT,LOST_PROPERTY_UNKNOWN,cleanLostPropertyAttempt,type LostPropertyApi,type LostPropertyNotice,type LostPropertyReceipt,type LostPropertyCursor} from '../domain/lostProperty';
export type LostPropertyRpc=(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:{message?:string;code?:string}|null}>;
const bad=()=>new LostPropertyError('Lost-property details could not be read. Refresh and try again.','uncertain');
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(v);
const instant=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const revision=(v:unknown):v is number=>Number.isInteger(v)&&Number(v)>0&&Number(v)<=2147483647;
const object=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw bad();return v as Record<string,unknown>;};
export function lostPropertyNoticeFromJson(value:unknown):LostPropertyNotice {
 const n=object(value);if(!uuid(n.id)||!uuid(n.ownerId)||!uuid(n.rideId)||!['lost','found'].includes(String(n.kind))||typeof n.description!=='string'||![...n.description.trim()].length||n.description!==n.description.trim()||/\p{Cc}/u.test(n.description)||[...n.description].length>160||!['open','resolved','withdrawn'].includes(String(n.state))||!revision(n.revision)||!instant(n.createdAt)||!instant(n.updatedAt)||!(n.takenDownAt===null||instant(n.takenDownAt)))throw bad();
 return {id:n.id,ownerId:n.ownerId,rideId:n.rideId,kind:n.kind as LostPropertyNotice['kind'],description:n.description,state:n.state as LostPropertyNotice['state'],revision:n.revision,createdAt:n.createdAt,updatedAt:n.updatedAt,takenDownAt:n.takenDownAt as string|null};
}
function receiptFromJson(value:unknown,requestId:string):LostPropertyReceipt {
 const r=object(value);if(!uuid(r.requestId)||r.requestId!==requestId)throw bad();
 if(r.outcome==='removed'&&r.id===null&&r.revision===null&&r.state===null)return{requestId,outcome:'removed',id:null,revision:null,state:null};
 if(r.outcome!=='saved'||!uuid(r.id)||!revision(r.revision)||!['open','resolved','withdrawn'].includes(String(r.state)))throw bad();
 return {requestId,outcome:'saved',id:r.id,revision:r.revision,state:r.state as LostPropertyNotice['state']};
}
export function createLostPropertyApi(rpc:LostPropertyRpc,ownerId?:string):LostPropertyApi {
 async function call(name:string,args:Record<string,unknown>,write=false){
  let response:Awaited<ReturnType<LostPropertyRpc>>;try{response=await rpc(name,args);}catch(e){if(e instanceof Error&&e.message.includes('account changed'))throw new LostPropertyError(LOST_PROPERTY_ACCOUNT,'account');throw new LostPropertyError(write?LOST_PROPERTY_UNKNOWN:'Lost property could not load. Connect and refresh.','uncertain');}
  if(response.error){const message=response.error.message??'';const known=new Map([[LOST_PROPERTY_DENIED,'denied'],[LOST_PROPERTY_CHANGED,'changed'],[LOST_PROPERTY_CONFLICT,'conflict'],[LOST_PROPERTY_INPUT,'invalid'],[AGREE_FIRST,'invalid'],['Refresh this notice list.','invalid']] as const);
   const code=known.get(message as never);if(code)throw new LostPropertyError(message,code);
   throw new LostPropertyError(write?LOST_PROPERTY_UNKNOWN:'Lost property could not load. Connect and refresh.','uncertain');}
  return response.data;
 }
 return {
  async page(rideId,q){const p=object(await call('lost_property_page',{p_ride:rideId,p_scope:q.scope,p_cursor:q.cursor??null,p_limit:q.limit??20}));if(!Array.isArray(p.items)||p.items.length>(q.limit??20))throw bad();const items=p.items.map(lostPropertyNoticeFromJson);
   if(q.scope==='mine'&&!ownerId||items.some(n=>n.rideId!==rideId||q.scope==='mine'&&n.ownerId!==ownerId||q.scope==='open'&&(n.state!=='open'||n.takenDownAt))||new Set(items.map(n=>n.id)).size!==items.length)throw bad();
   let nextCursor:LostPropertyCursor|null=null;if(p.nextCursor!==null){const c=object(p.nextCursor);const last=items.at(-1);if(!last||c.id!==last.id||!instant(c.createdAt)||Date.parse(c.createdAt)!==Date.parse(last.createdAt))throw bad();nextCursor={id:last.id,createdAt:c.createdAt};}return{items,nextCursor};},
  async get(id){const r=await call('lost_property_notice',{p_id:id});if(r===null)return null;const n=lostPropertyNoticeFromJson(r);if(n.id!==id)throw bad();return n;},
  async change(input){const a=cleanLostPropertyAttempt(input);const r=receiptFromJson(await call('lost_property_change',{p_input:a},true),a.requestId);const expected=a.action==='post'?'open':a.action==='resolve'?'resolved':'withdrawn';if(r.outcome==='saved'&&(r.id!==a.id||r.revision!==a.revision+1||r.state!==expected))throw bad();return r;},
  async receipt(requestId){const r=await call('lost_property_receipt',{p_request:requestId});return r===null?null:receiptFromJson(r,requestId);},
 };
}
