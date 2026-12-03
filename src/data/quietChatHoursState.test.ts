import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createQuietChatHoursState} from './quietChatHoursState';
import type {QuietChatHoursSnapshot} from '../domain/quietChatHours';
const snapshot=(enabled=false):QuietChatHoursSnapshot=>({memberId:'me',serverNow:'2026-12-03T01:00:00Z',settings:{enabled,start:'22:00',end:'07:00'}});
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return{promise,resolve};}
test('a stale refresh cannot overwrite a later confirmed preference',async()=>{
 const old=deferred<QuietChatHoursSnapshot>();const state=createQuietChatHoursState({load:()=>old.promise,save:async()=>snapshot(true)},()=>true);
 const loading=state.load();await state.save(snapshot(true).settings);old.resolve(snapshot());await loading;assert.equal(state.get().data?.settings.enabled,true);
});
test('saving is explicit, duplicate writes refused, and failures require a check',async()=>{
 const pending=deferred<QuietChatHoursSnapshot>();let fail=false,writes=0;
 const state=createQuietChatHoursState({load:async()=>snapshot(),save:async()=>{writes++;if(fail)throw Error('offline');return pending.promise;}},()=>true);
 await state.load();const saving=state.save(snapshot(true).settings);assert.equal(state.get().data,null);
 await assert.rejects(state.save(snapshot().settings));assert.equal(writes,1);pending.resolve(snapshot(true));await saving;
 fail=true;await assert.rejects(state.save(snapshot().settings));assert.equal(state.get().data,null);assert.ok(state.get().error);assert.equal(state.get().lastKnown?.settings.enabled,true);
 await state.load();assert.equal(state.get().error,null);
});
test('session disposal clears private state and invalidates pending work even after reactivation',async()=>{
 const old=deferred<QuietChatHoursSnapshot>();let count=0;
 const state=createQuietChatHoursState({load:()=>++count===1?old.promise:Promise.resolve(snapshot()),save:async()=>snapshot()},()=>true);
 const loading=state.load();state.dispose();state.activate();await state.load();old.resolve(snapshot(true));await loading;
 assert.equal(state.get().data?.settings.enabled,false);state.dispose();assert.equal(state.get().lastKnown,null);
});
