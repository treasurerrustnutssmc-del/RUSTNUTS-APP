import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import type {Bike,Member} from '../domain/types';import type {ParityCase} from './parityFixture.testkit';
import {createMaintenanceDemoStore} from './bikeMaintenanceDemo';import {createMaintenanceCostsDemoStore} from './maintenanceCostsDemo';
export async function maintenanceCostsParityAnswer(c:ParityCase,data:{members:Member[];bikes:Bike[]},today:string):Promise<string|null>{
 const owner=data.members.find(m=>m.id===String(c.owner??'spanner'))!;const actor=data.members.find(m=>m.id===c.as)??null;const me=actor&&c.actorApproval?{...actor,approval:c.actorApproval as Member['approval']}:actor;
 const bike={...data.bikes[0],id:'cost-bike',memberId:owner.id};let bikes=[bike];let i=0;
 const journal=createMaintenanceDemoStore({sha256:async s=>createHash('sha256').update(s).digest('hex'),newId:()=>`cost-${++i}`,now:()=>`${today}T00:00:00Z`,today:()=>today});
 const approved={...owner,approval:'approved' as const};const seed=journal.api(()=>({me:approved,bikes}));const book=await seed.openBike(bike.id);const entry=(await seed.recordWork(book.id,'seed',{performedOn:today,kind:'service',summary:'Oil',odometerKm:null,parts:'',notes:''})).entryId!;
 const costs=createMaintenanceCostsDemoStore(journal);let revision=1;
 if(c.seedCost){await costs.api(()=>({me:approved,bikes})).set({bookId:book.id,entryId:entry,revision:1,amountCents:100,requestId:'seed-cost'});revision=2;}
 if(c.archived){journal.archiveBike(bike);bikes=[];}if(c.accountDeleted)journal.eraseOwner(owner.id);
 try{const api=costs.api(()=>({me,bikes}));
  if(c.action==='maintenanceCostRead'){const result=await api.page(book.id);assert.equal(result.items[0].amountCents,c.seedCost?100:null);}
  else{const attempt={bookId:book.id,entryId:entry,revision:Number(c.expectedRevision??revision),amountCents:c.action==='maintenanceCostClear'?null:(c.amountCents??0) as number,requestId:'request'};const first=await api.set(attempt);
   if(c.action==='maintenanceCostRetry'){if(c.erasedResult)await journal.api(()=>({me,bikes})).removeEntry(entry,first.revision!);const again=await api.set({...attempt,...(c.changedPayload?{amountCents:5}:{})});if(c.erasedResult)assert.equal(again.outcome,'removed');else assert.deepEqual(first,again);}
   else assert.equal((await api.page(book.id)).items[0].amountCents,attempt.amountCents);
  }return null;
 }catch(e){return e instanceof Error?e.message:String(e);}
}
