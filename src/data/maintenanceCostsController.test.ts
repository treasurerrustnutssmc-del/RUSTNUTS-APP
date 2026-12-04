import test from 'node:test';import assert from 'node:assert/strict';
import {loadMaintenanceCosts} from './maintenanceCostsController';
import {createMaintenanceCostSubmissions} from './maintenanceCostsState';
import {MaintenanceError} from '../domain/bikeMaintenance';
test('load traverses every source page, then rechecks owner and revision before total',async()=>{
 const book:any={id:'book',ownerId:'owner',revision:4};let calls=0;
 const report=await loadMaintenanceCosts({book:async()=>book} as any,{page:async(_id:any,c:any)=>{calls++;return{bookRevision:4,items:[{entry:{id:c?'b':'a',bookId:'book'},amountCents:c?null:0}],nextCursor:c?null:'next'};}} as any,'owner','book',()=>true);
 assert.equal(calls,2);assert.deepEqual(report.total,{amountCents:0,recorded:1,unknown:1});
 await assert.rejects(loadMaintenanceCosts({book:async()=>book} as any,{page:async()=>({bookRevision:5,items:[],nextCursor:null})} as any,'owner','book',()=>true),/changed/);
 await assert.rejects(loadMaintenanceCosts({book:async()=>({...book,ownerId:'other'})} as any,{} as any,'owner','book',()=>true));
});
test('unconfirmed mutation retains tuple and request key; changed account never dispatches',async()=>{
 const store=createMaintenanceCostSubmissions();const input={bookId:'b',entryId:'e',revision:1,amountCents:0};let calls=0;let key='';
 await assert.rejects(store.submit(input,()=> 'request',()=>true,async a=>{calls++;key=a.requestId;throw new Error('offline');}));assert.equal(store.pending('b')?.requestId,key);
 await assert.rejects(store.submit({...input,amountCents:100},()=> 'new',()=>true,async()=>{throw new Error('must not dispatch');}),/pending/);
 await assert.rejects(store.submit(input,()=> 'new',()=>false,async()=>{calls++;throw new Error();}),/account changed/);assert.equal(calls,1);
 const result=await store.submit(input,()=> 'new',()=>true,async a=>({requestId:a.requestId,entryId:a.entryId,revision:2,outcome:'saved'}));assert.equal(result.requestId,'request');assert.equal(store.pending('b'),null);
});
test('known refusal releases retry but uncertain receipt survives leaving screen',async()=>{
 const s=createMaintenanceCostSubmissions();const input={bookId:'b',entryId:'e',revision:1,amountCents:null};
 await assert.rejects(s.submit(input,()=> 'r',()=>true,async()=>{throw new MaintenanceError('changed','changed');}));assert.equal(s.pending('b'),null);
 let valid=true;await assert.rejects(s.submit(input,()=> 'r2',()=>valid,async()=>{valid=false;return{requestId:'r2',entryId:'e',revision:2,outcome:'saved'};}));assert.equal(s.pending('b')?.requestId,'r2');
});
test('a failed later page, duplicate page or final revision change never returns a partial total',async()=>{
 const book:any={id:'b',ownerId:'o',revision:1};const journal:any={book:async()=>book};
 const first={bookRevision:1,items:[{entry:{id:'e',bookId:'b'},amountCents:55}],nextCursor:'next'};
 await assert.rejects(loadMaintenanceCosts(journal,{page:async(_b,c)=>{if(c)throw new Error('offline');return first;}} as any,'o','b',()=>true),/offline/);
 await assert.rejects(loadMaintenanceCosts(journal,{page:async()=>first} as any,'o','b',()=>true),/complete/);
 let reads=0;await assert.rejects(loadMaintenanceCosts({book:async()=>({...book,revision:++reads})} as any,{page:async()=>({...first,nextCursor:null})} as any,'o','b',()=>true),/changed/);
 let current=true;await assert.rejects(loadMaintenanceCosts(journal,{page:async()=>{current=false;return first;}} as any,'o','b',()=>current),/account changed/);
});
