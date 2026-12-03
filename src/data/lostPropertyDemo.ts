import {canReadLostProperty,cleanLostPropertyAttempt,lostPropertyActor,lostPropertyPage,lostPropertyProblem,LostPropertyError,LOST_PROPERTY_ACCOUNT,LOST_PROPERTY_CONFLICT,LOST_PROPERTY_DENIED,LOST_PROPERTY_CHANGED,type LostPropertyApi,type LostPropertyContext,type LostPropertyNotice,type LostPropertyReceipt} from '../domain/lostProperty';
export interface LostPropertyDemoState {notices:LostPropertyNotice[]}
export function createLostPropertyDemo(){
 const state:LostPropertyDemoState={notices:[]};
 const receipts=new Map<string,{payload:string;receipt:LostPropertyReceipt;rideId:string}>();
 const erased=new Set<string>();
 return {state,eraseAccount(ownerId:string){erased.add(ownerId);state.notices=state.notices.filter(n=>n.ownerId!==ownerId);for(const key of receipts.keys())if(key.startsWith(`${ownerId}:`))receipts.delete(key);},api(context:()=>LostPropertyContext,current:()=>boolean):LostPropertyApi {
  const actor=()=>{if(!current())throw new LostPropertyError(LOST_PROPERTY_ACCOUNT,'account');const ctx=context();if(!lostPropertyActor(ctx)||erased.has(ctx.me!.id))throw new LostPropertyError(LOST_PROPERTY_DENIED,'denied');return ctx;};
  const receipt=(ctx:LostPropertyContext,requestId:string)=>{const stored=receipts.get(`${ctx.me!.id}:${requestId}`);if(!stored)return null;if(!ctx.data.rides.some(r=>r.id===stored.rideId)||!state.notices.some(n=>n.id===stored.receipt.id)){stored.receipt={requestId,outcome:'removed',id:null,revision:null,state:null};}return {...stored.receipt};};
  return {
   async page(rideId,query){return lostPropertyPage(actor(),rideId,state.notices,query);},
   async get(id){const ctx=actor();const n=state.notices.find(n=>n.id===id);return n&&canReadLostProperty(ctx,n)?{...n}:null;},
   async receipt(requestId){return receipt(actor(),requestId);},
   async change(input){
    const ctx=actor();const a=cleanLostPropertyAttempt(input);const key=`${ctx.me!.id}:${a.requestId}`;const payload=JSON.stringify(a);
    if(!ctx.data.rides.some(r=>r.id===a.rideId))throw new LostPropertyError(LOST_PROPERTY_DENIED,'denied');
    const stored=receipts.get(key);if(stored){if(stored.payload!==payload)throw new LostPropertyError(LOST_PROPERTY_CONFLICT,'conflict');return receipt(ctx,a.requestId)!;}
    const old=state.notices.find(n=>n.id===a.id);const problem=lostPropertyProblem(ctx,a,old);
    if(problem)throw new LostPropertyError(problem,problem===LOST_PROPERTY_DENIED?'denied':problem===LOST_PROPERTY_CHANGED?'changed':'invalid');
    const n:LostPropertyNotice=old?{...old,state:a.action==='resolve'?'resolved':'withdrawn',revision:old.revision+1,updatedAt:ctx.now}:{id:a.id,rideId:a.rideId,ownerId:ctx.me!.id,kind:a.kind!,description:a.description!,state:'open',revision:1,createdAt:ctx.now,updatedAt:ctx.now,takenDownAt:null};
    actor();state.notices=old?state.notices.map(row=>row.id===n.id?n:row):[...state.notices,n];
    const result:LostPropertyReceipt={requestId:a.requestId,outcome:'saved',id:n.id,revision:n.revision,state:n.state};receipts.set(key,{payload,receipt:result,rideId:a.rideId});return {...result};
   },
  };
 }};
}
