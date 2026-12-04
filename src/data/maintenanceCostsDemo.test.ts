import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {createMaintenanceDemoStore} from './bikeMaintenanceDemo';import {createMaintenanceCostsDemoStore} from './maintenanceCostsDemo';
import type {Member,Bike} from '../domain/types';
async function fixture(){let n=0;let me={id:'owner',approval:'approved',status:'family'} as Member;let bikes=[{id:'bike',memberId:'owner',make:'Honda',model:'CB',year:2000,nickname:null}] as Bike[];const journal=createMaintenanceDemoStore({sha256:async s=>createHash('sha256').update(s).digest('hex'),newId:()=>`id-${++n}`,now:()=> '2026-01-01T00:00:00Z',today:()=> '2026-01-01'});const source=()=>({me,bikes});const api=journal.api(source);const book=await api.openBike('bike');const work={performedOn:'2026-01-01',kind:'service' as const,summary:'Oil',odometerKm:null,parts:'',notes:''};const result=await api.recordWork(book.id,'work',work);const costs=createMaintenanceCostsDemoStore(journal);return{journal,api,book,entry:result.entryId!,costs,source,work,change:(m:Member)=>{me=m;},archive:()=>{journal.archiveBike(bikes[0]);bikes=[];}};}
test('demo owner isolation, CAS, explicit zero and old retry cannot overwrite later cost',async()=>{
 const f=await fixture();const api=f.costs.api(f.source);const a={bookId:f.book.id,entryId:f.entry,revision:1,amountCents:0,requestId:'r'};
 assert.equal((await api.set(a)).revision,2);await assert.rejects(f.api.editWork(f.entry,1,f.work),/changed/);
 await api.set({...a,requestId:'r2',revision:2,amountCents:5});await api.set(a);assert.equal((await api.page(f.book.id)).items[0].amountCents,5);
 const before=f.journal.inspect();await assert.rejects(api.set({...a,requestId:'stale'}),/changed/);assert.deepEqual(f.journal.inspect(),before);
 f.change({id:'other',approval:'approved',status:'family'} as Member);await assert.rejects(api.page(f.book.id),/account changed/);const foreign=f.costs.api(f.source);await assert.rejects(foreign.page(f.book.id),/unavailable/);await assert.rejects(foreign.set({...a,requestId:'foreign'}),/unavailable/);
});
test('demo archive permits clear; deleted work tombstones retry; account erase removes values',async()=>{
 const f=await fixture();const api=f.costs.api(f.source);const a={bookId:f.book.id,entryId:f.entry,revision:1,amountCents:99,requestId:'r'};await api.set(a);f.archive();
 await assert.rejects(api.set({...a,requestId:'bad',revision:2}),/removed/);await api.set({...a,requestId:'clear',revision:2,amountCents:null});
 const rev=(await f.api.book(f.book.id))!.revision;await api.set({...a,requestId:'empty',revision:3,amountCents:null});assert.equal((await f.api.book(f.book.id))!.revision,rev);
 await f.api.removeEntry(f.entry,3);assert.equal((await api.set(a)).outcome,'removed');f.journal.eraseOwner('owner');assert.deepEqual(f.costs.inspect(),{values:[],receipts:[]});
});
test('atomic cost hook throwing guard and erased owner never commits',async()=>{
 const f=await fixture();let committed=0;const before=f.journal.inspect();assert.throws(()=>f.journal.mutateCost(f.source,()=>{throw new Error('account changed');},f.book.id,f.entry,1,false,()=>{committed++;return true;}));assert.equal(committed,0);assert.deepEqual(f.journal.inspect(),before);
 f.journal.eraseOwner('owner');assert.throws(()=>f.journal.mutateCost(f.source,()=>{},f.book.id,f.entry,1,false,()=>{committed++;return true;}));assert.equal(committed,0);
});
test('demo cost list includes every source page and suspended owner may clear only',async()=>{
 const f=await fixture();for(let i=0;i<34;i++)await f.api.recordWork(f.book.id,`work-${i}`,f.work);const api=f.costs.api(f.source);const first=await api.page(f.book.id);const next=await api.page(f.book.id,first.nextCursor!,first.bookRevision);assert.equal(first.items.length,30);assert.equal(next.items.length,5);assert.equal(new Set([...first.items,...next.items].map(r=>r.entry.id)).size,35);
 await api.set({bookId:f.book.id,entryId:f.entry,revision:1,amountCents:0,requestId:'zero'});f.change({id:'owner',approval:'suspended',status:'family'} as Member);
 await assert.rejects(api.set({bookId:f.book.id,entryId:f.entry,revision:2,amountCents:1,requestId:'no'}),/approved owners/);await api.set({bookId:f.book.id,entryId:f.entry,revision:2,amountCents:null,requestId:'clear'});
});
