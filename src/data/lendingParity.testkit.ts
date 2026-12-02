// Shared-case adapter for the actual lending demo transaction store.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {addDays} from '../domain/dates';
import {LENDING_GONE,type LendingContext,type LoanAction} from '../domain/lending';
import type {Member} from '../domain/types';
import {createLendingDemoStore} from './lending/lendingDemo';
import type {LendingCommand} from './lending/lendingSession';
import type {ParityCase} from './parityFixture.testkit';

export async function lendingParityAnswer(c:ParityCase,data:{members:Member[]},today:string):Promise<string|null>{
 let members=data.members;let actor='spanner';let sequence=0;
 const context=():LendingContext=>({me:members.find(m=>m.id===actor)??null,members,authIds:members.map(m=>m.id),blocks:[],reports:[],today});
 let current=context;
 const store=createLendingDemoStore({context:()=>current(),now:()=>`${today}T01:00:00.000Z`,newId:()=>`lending-${++sequence}`,sha256:async v=>createHash('sha256').update(v).digest('hex')});
 const execute=(command:Omit<LendingCommand,'requestId'>,requestId=`request-${++sequence}`)=>store.execute({...command,requestId},()=>{});
 const created=await execute({operation:'create_item',input:{category:'tools',title:'Torque wrench',description:'One wrench and case.',area:'Sunshine',audienceChapterId:c.audience==='club'?null:'west',state:'listed'}});
 const itemId=created.itemId!;let loanId:string|undefined;
 const seedState=String(c.seedState??(['lendingReadLoan','lendingAction'].includes(String(c.action))?'requested':''));
 const act=async(who:string,operation:LoanAction)=>{actor=who;const revision=store.getLoan(loanId!)!.revision;return execute({operation,loanId,expectedRevision:revision,input:operation==='accept'?{conditionNote:'Owner condition'}:{}});};
 if(seedState){
  actor='gravel';loanId=(await execute({operation:'request_loan',itemId,input:{dueOn:addDays(today,7),expectedItemRevision:1}})).loanId;
  if(seedState!=='requested')await act('spanner','accept');
  if(['out','return_claimed','returned'].includes(seedState)){await act('gravel','acknowledge');await act('spanner','handover');}
  if(seedState==='return_claimed')await act('gravel','claim_return');
  if(seedState==='returned')await act('spanner','confirm_return');
 }
 actor=c.as??'';
 members=members.map(m=>m.id===actor?{...m,...(c.actorApproval?{approval:c.actorApproval as Member['approval']}:{}),...(c.rulesNotAgreed?{postingRulesAcceptedOn:null}:{})}:m);
 current=()=>({...context(),blocks:c.block?[{blockerId:c.block==='owner'?'spanner':'gravel',blockedId:c.block==='owner'?'gravel':'spanner'}]:[]});
 if(c.eraseOwner)store.eraseAccount('spanner');
 try{
  if(c.action==='lendingReadItem'){
   const i=store.getItem(itemId);if(!i)return LENDING_GONE;
   assert.equal(i.available,true);assert.equal('borrowerId'in i,false);assert.equal('acceptedCondition'in i,false);
  }else if(c.action==='lendingReadLoan'){
   const l=store.getLoan(loanId!);if(!l)return LENDING_GONE;
   if(c.settlement){assert.equal(l.visibility,'settlement');assert.equal(l.counterparty,null);assert.equal(l.terms,null);assert.equal(l.acceptedCondition,'');}
   else if(seedState==='reserved')assert.equal(l.acceptedCondition,'Owner condition');
   if(c.eraseOwner){assert.equal(l.state,'out');assert.equal(l.itemTitle,'Item no longer listed');}
  }else if(c.action==='lendingRequest'){
   const result=await execute({operation:'request_loan',itemId,input:{dueOn:String(c.dueOn??addDays(today,Number(c.dueDays??7))),expectedItemRevision:1}});
   assert.equal(result.state,'requested');assert.equal(store.getItem(itemId)?.available,true);
  }else if(c.action==='lendingAction'){
   const l=store.getLoan(loanId!);const operation=c.loanAction as LoanAction;
   const command:LendingCommand={operation,loanId,expectedRevision:Number(c.expectedRevision??l?.revision??1),requestId:'case-action',input:c.note?{conditionNote:String(c.note)}:{}};
   const first=await store.execute(command,()=>{});
   if(operation==='claim_return'){assert.equal(first.state,'return_claimed');assert.equal(store.getItem(itemId)?.available,false);}
   if(operation==='confirm_return'){assert.equal(first.state,'returned');assert.equal(store.getItem(itemId)?.state,'paused');}
   if(c.retry){
    const replay=await store.execute(c.changedPayload?{...command,input:{conditionNote:'Changed'}}:command,()=>{});assert.deepEqual(replay,first);
    if(operation==='remove_my_history'){assert.deepEqual(replay,{removed:true});assert.equal(store.getLoan(loanId!),null);}
    else assert.equal(store.getLoan(loanId!)?.revision,first.revision);
   }
  }else throw new Error(`Unknown lending parity action: ${String(c.action)}`);
  return null;
 }catch(error){return error instanceof Error?error.message:String(error);}
}
