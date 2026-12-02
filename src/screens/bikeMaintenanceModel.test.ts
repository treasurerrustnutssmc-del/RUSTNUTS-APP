import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import type {MaintenanceAttempt} from '../data/bikeMaintenanceState';
import {maintenanceBookSource,maintenanceKmInput,findMaintenanceItem,maintenanceWorkAttempt,maintenanceTaskAttempt,maintenanceCompletedDate} from './bikeMaintenanceModel';
test('completed work uses the Melbourne day across UTC midnight boundaries',()=>{
 assert.equal(maintenanceCompletedDate('2026-12-02T13:30:00Z'),'03/12/2026');assert.equal(maintenanceCompletedDate('2026-06-02T14:30:00Z'),'03/06/2026');
});
test('a pending new request never replaces an existing entry or task edit',()=>{
 const attempts:MaintenanceAttempt[]=[{kind:'work',bookId:'b',requestId:'w',input:{performedOn:'2026-01-01',kind:'service',summary:'New oil',odometerKm:null,parts:'',notes:''}},{kind:'task',bookId:'b',requestId:'t',input:{title:'New task',dueOn:null,dueKm:500}}];
 assert.equal(maintenanceWorkAttempt(attempts,'b','existing-entry'),undefined);assert.equal(maintenanceTaskAttempt(attempts,'b','existing-task'),undefined);
 assert.equal(maintenanceWorkAttempt(attempts,'b')?.requestId,'w');assert.equal(maintenanceTaskAttempt(attempts,'b')?.requestId,'t');
});
test('pending self service accepts only an existing book, never a bike or mixed route',()=>{
 assert.deepEqual(maintenanceBookSource({bookId:'book'},false),{bookId:'book'});
 assert.equal(maintenanceBookSource({bikeId:'bike'},false),null);assert.equal(maintenanceBookSource({bookId:'book',bikeId:'bike'},true),null);assert.equal(maintenanceBookSource({},true),null);
 assert.deepEqual(maintenanceBookSource({bikeId:'bike'},true),{bikeId:'bike'});
});
test('blank optional km differs from invalid pasted decimals, separators and unsafe values',()=>{
 assert.equal(maintenanceKmInput(''),null);assert.equal(maintenanceKmInput('0'),0);assert.equal(maintenanceKmInput('2000000'),2000000);
 for(const text of ['1,000','0.5','-1','Infinity','2000001'])assert.ok(Number.isNaN(maintenanceKmInput(text)));
});
test('editing older history resolves source by id across pages and refuses looping cursors',async()=>{
 const seen:(string|undefined)[]=[];assert.deepEqual(await findMaintenanceItem(async(cursor?:string)=>{seen.push(cursor);return cursor?{items:[{id:'old'}],nextCursor:null}:{items:[{id:'new'}],nextCursor:'next'};},'old'),{id:'old'});assert.deepEqual(seen,[undefined,'next']);
 await assert.rejects(findMaintenanceItem(async()=>({items:[],nextCursor:'same'}),'old'),/could not be read/);
});
test('both garages preserve bike editing and add private history; pending has only list/detail',()=>{
 for(const name of ['me','family']){const src=readFileSync(new URL(`./${name}.tsx`,import.meta.url),'utf8');assert.ok(src.includes("navigation.navigate('EditBike', { bikeId: b.id })"),'existing bike edit remains');assert.ok(src.includes("navigation.navigate('BikeMaintenance')"),'private history is discoverable');}
 const nav=readFileSync(new URL('../navigation/RootNavigator.tsx',import.meta.url),'utf8');const pending=nav.split("level === 'pending'")[1]?.split("level === 'family'")[0]??'';
 assert.ok(pending.includes('name="BikeMaintenance"'));assert.ok(pending.includes('name="BikeMaintenanceBook"'));assert.ok(!pending.includes('name="BikeMaintenanceEntry"'));
});
