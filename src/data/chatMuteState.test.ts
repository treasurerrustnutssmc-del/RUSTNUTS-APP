import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChatMuteState } from './chatMuteState';
import type { ChatMuteSnapshot } from '../domain/chatMute';
const snapshot=(forever=false):ChatMuteSnapshot=>({memberId:'me',serverNow:'2026-12-03T01:00:00Z',mutes:forever?[{chatId:'chat',forever:true,mutedUntil:null}]:[]});
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return{promise,resolve};}
test('a stale refresh cannot overwrite a later confirmed mute',async()=>{
  const old=deferred<ChatMuteSnapshot>();const state=createChatMuteState({load:()=>old.promise,save:async()=>snapshot(true)},()=>true,()=>0);
  const loading=state.load();await state.save('chat','forever');old.resolve(snapshot());await loading;
  assert.equal(state.get().data?.mutes[0].forever,true);
});
test('mute is not displayed as saved while pending; double taps are refused',async()=>{
  const pending=deferred<ChatMuteSnapshot>();let writes=0;
  const state=createChatMuteState({load:async()=>snapshot(),save:async()=>{writes++;return pending.promise;}},()=>true,()=>0);
  await state.load();const saving=state.save('chat','forever');assert.equal(state.get().busy,true);assert.equal(state.get().data?.mutes.length,0);
  await assert.rejects(state.save('chat','hour'));assert.equal(writes,1);
  pending.resolve(snapshot(true));await saving;assert.equal(state.get().busy,false);assert.equal(state.get().data?.mutes.length,1);
});
test('failure is unknown, retains only last confirmed suppression, and refresh can recover',async()=>{
  let fail=false;const state=createChatMuteState({load:async()=>snapshot(true),save:async()=>{if(fail)throw Error('offline');return snapshot();}},()=>true,()=>0);
  await state.load();fail=true;await assert.rejects(state.save('chat','off'));
  assert.equal(state.get().data,null);assert.equal(state.get().lastKnown?.mutes.length,1);assert.ok(state.get().error);
  await state.load();assert.equal(state.get().error,null);
});
test('account loss during an operation never publishes its result',async()=>{
  let current=true;const pending=deferred<ChatMuteSnapshot>();const state=createChatMuteState({load:()=>pending.promise,save:()=>pending.promise},()=>current,()=>0);
  const task=state.load();current=false;pending.resolve(snapshot(true));await task;
  assert.equal(state.get().data,null);state.dispose();assert.equal(state.get().lastKnown,null);
});
test('server clock offset is used without extending the saved deadline',async()=>{
  const state=createChatMuteState({load:async()=>snapshot(),save:async()=>snapshot()},()=>true,()=>1000);
  await state.load();assert.equal(state.get().offset,Date.parse(snapshot().serverNow)-1000);
});

test('effect replay restarts the model without reviving an earlier request',async()=>{
  const old=deferred<ChatMuteSnapshot>();let reads=0;
  const state=createChatMuteState({load:()=>++reads===1?old.promise:Promise.resolve(snapshot(true)),save:async()=>snapshot()},()=>true,()=>0);
  const loading=state.load();state.dispose();state.activate();await state.load();
  old.resolve(snapshot());await loading;assert.equal(state.get().data?.mutes.length,1);
});
