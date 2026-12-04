import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
const host: typeof import('./chosenReminderTapHandlers.testkit.cjs')=createRequire(import.meta.url)('./chosenReminderTapHandlers.testkit.cjs');
const key='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
for (const replacement of ['chosen','unrelated','non-default'] as const) {
  test('the installed Expo hook preserves a '+replacement+' replacement when an older state listener runs',async()=>{
    const f=host.taps(false,true), h=await f.mount(false);
    try {
      f.routes(false);f.deliver('older',key);await h.flush();
      const nextKey='bbbbbbbb-1111-1111-1111-111111111111';
      f.deliverData('newer',replacement==='unrelated'?{kind:'feedback'}:{kind:'chosen-due',openKey:nextKey},
        replacement==='non-default'?'custom':'open');
      f.routes(true);
      assert.equal(f.pending(),'newer');assert.deepEqual(f.cleared,[]);assert.deepEqual(f.visits,[]);
      await h.flush();f.routes(true);await h.flush();
      if(replacement==='non-default'){
        assert.equal(f.pending(),'newer');assert.deepEqual(f.cleared,[]);assert.deepEqual(f.visits,[]);
        f.deliver('later-default',nextKey);await h.flush();
        assert.deepEqual(f.cleared,['later-default']);assert.deepEqual(f.visits,[['ChosenReminders',{entry:'key',openKey:nextKey}]]);
      }else{
        assert.deepEqual(f.cleared,['newer']);
        assert.deepEqual(f.visits,[replacement==='unrelated'?['Feedback',undefined]:['ChosenReminders',{entry:'key',openKey:nextKey}]]);
      }
    } finally {h.end();f.end();}
  });
}

test('a deferred native response and a warm banner navigate into real mounted settings with only the requested key',async()=>{
  const f=host.taps(true);
  // First observed by the OS listener before the signed-in UI is mounted.
  f.deliver('cold-before-mount',key);
  let h=await f.mount(true);
  try{
    await h.flush();assert.equal(f.clears(),0);assert.deepEqual(f.requests,[]);h.end();
    h=await f.mount(false);
    for(let i=0;i<8;i++)await h.flush();assert.equal(f.clears(),1);assert.deepEqual(f.requests,[{p_open_key:key}]);
    const button=(label:string)=>[...f.controls.values()].find(p=>p.label===label);
    assert.ok(button('Open service reminders'));
    f.banner('bad',123);await h.flush();f.press()();await h.flush();assert.equal(f.requests.length,1);
    assert.equal(button('Open service reminders'),undefined);button('Open my reminder settings').onPress();await h.flush();
    assert.deepEqual(f.requests[1],{p_open_key:null});
    f.withdraw();f.banner('withdrawn',key);await h.flush();f.press()();await h.flush();assert.deepEqual(f.requests[2],{p_open_key:key});
    assert.equal(button('Open service reminders'),undefined);assert.equal(f.clears(),1);
  }finally{h.end();f.end();}
});
test('native and banner chosen taps reject malformed keys, defer through demo and unreachable stacks, and keep first-seen expiry',async()=>{
  const original=Date.now; let now=original(); Date.now=()=>now;
  const f=host.taps(); let h=await f.mount(false);
  try{
    for(const [i,bad] of [undefined,8,'bad'].entries()){
      const id='bad'+i; f.deliver(id,bad); await h.flush();
      assert.deepEqual(f.visits.at(-1),['ChosenReminders',{entry:'invalid'}]);
      assert.equal(f.clears(),i+1);
      f.banner(id,bad);await h.flush(); f.press()();assert.deepEqual(f.visits.at(-1),['ChosenReminders',{entry:'invalid'}]);
    }
    f.banner('replaced',key);await h.flush();const replaced=f.press();const beforeReplace=f.visits.length;
    f.banner('old',key);await h.flush();replaced();assert.equal(f.visits.length,beforeReplace);
    const old=f.press();const count=f.visits.length;
    await f.review();h.end();h=await f.mount(true);
    f.deliver('waiting',key);await h.flush();assert.equal(f.visits.length,0);assert.equal(f.clears(),3);
    old();assert.equal(f.visits.length,0);
    f.routes(false);h.end();h=await f.mount(false);
    await h.flush();assert.equal(f.clears(),3);f.routes(true);await h.flush();assert.equal(f.clears(),4);
    assert.deepEqual(f.visits,[['ChosenReminders',{entry:'key',openKey:key}]]);
    old();assert.equal(f.visits.length,1);
    f.routes(false); f.deliver('expired',key);await h.flush();now+=300001;
    f.routes(true);await h.flush();assert.deepEqual(f.visits.at(-1),['ChosenReminders',{entry:'invalid'}]);assert.equal(f.clears(),5);
    h.liveClub.me.status='family';h.liveClub.level='family';h.life.publishDirectory([h.liveClub.me],h.member.id);h.render();
    f.deliver('family',key);await h.flush();assert.deepEqual(f.visits.at(-1),['ChosenReminders',{entry:'key',openKey:key}]);
    f.banner('family',key);await h.flush();const closed=f.press();f.routes(false);closed();assert.equal(f.visits.length,3);
    assert.ok(count>=6);
  }finally{h.end();Date.now=original;f.end();}
});
