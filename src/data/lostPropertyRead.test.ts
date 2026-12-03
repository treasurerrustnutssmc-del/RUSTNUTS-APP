import assert from 'node:assert/strict';import test from 'node:test';
import {createLostPropertyRead} from './lostPropertyRead';
test('new source, denied authority, blur and failures hide facts before a later response',async()=>{
 const r=createLostPropertyRead<string>();const source={};let current=true;
 await r.load('A',source,()=>current,async()=>'private notice');assert.equal(r.snapshot('A',source).value,'private notice');
 assert.equal(r.snapshot('A',{}).value,null);current=false;assert.equal(r.snapshot('A',source).value,null);
 current=true;let finish!:(v:string)=>void;const old=r.load('old',source,()=>current,()=>new Promise(resolve=>{finish=resolve;}));
 r.invalidate();await r.load('new',source,()=>current,async()=>{throw Error('private SQL diagnostic');});finish('stale');await old;
 assert.equal(r.snapshot('new',source).value,null);assert.doesNotMatch(r.snapshot('new',source).error!,/SQL/);
});
