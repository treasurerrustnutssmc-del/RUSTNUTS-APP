import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildDemoData} from './demoData';
import {createQuietChatHoursDemo} from './quietChatHoursDemo';
test('demo preferences are private, default off, reject stale capabilities and erase with the account',async()=>{
 const members=buildDemoData(new Date()).members;let me=members.find(m=>m.id==='m-spanner')!;
 const store=createQuietChatHoursDemo();const api=store.api(()=>me);const setting={enabled:true,start:'22:00',end:'07:00'};
 assert.equal((await api.load(()=>true)).settings.enabled,false);await api.save(setting,()=>true);
 me=members.find(m=>m.id==='m-torque')!;await assert.rejects(api.save({...setting,enabled:false},()=>true));
 assert.equal((await store.api(()=>me).load(()=>true)).settings.enabled,false);
 me=members.find(m=>m.id==='m-spanner')!;assert.equal((await store.api(()=>me).load(()=>true)).settings.enabled,true);
 store.erase(me.id);assert.equal((await store.api(()=>me).load(()=>true)).settings.enabled,false);
 me={...me,approval:'suspended'};await assert.rejects(store.api(()=>me).load(()=>true));
});
