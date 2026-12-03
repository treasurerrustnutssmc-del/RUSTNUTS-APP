import assert from 'node:assert/strict';
import test from 'node:test';
import type { GalleryRemovalRecord } from '../domain/galleryRemoval';
import { createDemoContentReportsStore } from './demoContentReports';
const row=(id:string):GalleryRemovalRecord=>({id,kind:'listing',targetId:'listing',authorId:'author',reporterId:'reader',reason:'Private',snapshot:'Snapshot',createdAt:'2026-12-03T00:00:00Z',resolvedAt:null,resolvedBy:null,outcome:null});
test('canonical report store retains every kind, clones boundaries and notifies after paired source commit',()=>{
 const initial=[row('legacy')];const store=createDemoContentReportsStore(initial);initial[0].reason='External';
 assert.equal(store.get()[0].reason,'Private');const exposed=store.get();exposed[0].reason='External again';assert.equal(store.get()[0].reason,'Private');
 let source='old';const observed:string[]=[];store.subscribe(()=>observed.push(source+':'+store.get().map(r=>r.id).join(',')));
 store.updateTogether(reports=>[...reports,row('new')],()=>{source='new';});
 assert.deepEqual(observed,['new:legacy,new']);
 store.update(reports=>[...reports,row('next')]);assert.equal(store.get().length,3);
});
test('failed transition and reentrant updater never overwrite canonical reports or notify',()=>{
 const store=createDemoContentReportsStore([row('a')]);let calls=0;store.subscribe(()=>{calls++;});
 assert.throws(()=>store.update(()=>{throw new Error('Invalid');}));assert.equal(calls,0);
 assert.throws(()=>store.update(reports=>{store.update(next=>[...next,row('nested')]);return reports;}),/nested/i);
 assert.equal(store.get().length,1);assert.equal(calls,0);
});
