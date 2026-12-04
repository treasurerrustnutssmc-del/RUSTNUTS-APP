import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
const host: typeof import('./chosenRemindersProvider.testkit.cjs') = createRequire(import.meta.url)('./chosenRemindersProvider.testkit.cjs');
for (const transition of ['unchanged','in-flight','epoch','revision','relogin','account','entry'] as const) {
  test('same live settings entry reconciles a lost borrowing choice after '+transition, async () => {
    const original = globalThis.fetch;
    const owner = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const snapshot = {memberId:owner,consentEpoch:owner,revision:3,service:false,borrowed:false,delivery:'held',tap:'direct'};
    const calls: {name:string;body:Record<string,unknown>}[] = [];
    const gate = Promise.withResolvers<void>(), lateSave = Promise.withResolvers<void>();
    let waiting = false, entered = false;
    globalThis.fetch = async(url,init) => {
      const name = String(url).split('/').at(-1)!;
      calls.push({name,body:JSON.parse(String(init?.body))});
      if (name === 'set_chosen_reminder') {
        if (transition === 'in-flight' && calls.length === 2) {
          await lateSave.promise;
          return Response.json({outcome:'saved',snapshot:{...snapshot,borrowed:true,revision:snapshot.revision+1}});
        }
        throw Error('Reply lost');
      }
      return Response.json(snapshot);
    };
    const h = await host.mount({loadGate:async()=>{if(waiting){entered=true;await gate.promise;}}});
    const control = (label:string) => [...host.controls.values()].find(p=>p.label===label);
    const category = (label:string) => [...host.controls.values()].find(p=>p.accessibilityLabel?.startsWith(label));
    const text = (words:string) => [...host.controls.values()].some(p=>p.children===words);
    try {
      for(let i=0;i<40&&!category('Borrowed gear');i++) await h.flush();
      const oldPress=category('Borrowed gear').onPress;oldPress();await h.flush();
      const staleCheck = transition==='in-flight' ? oldPress : control('Check again').onPress;
      waiting=true;const refreshing=h.club().refresh();
      for(let i=0;i<40&&!entered;i++) await h.flush(); await h.flush();
      staleCheck(); assert.equal(calls.length,2); assert.equal(category('Borrowed gear'),undefined);
      if(transition==='epoch')snapshot.consentEpoch='bbbbbbbb-1111-1111-1111-111111111111';
      if(transition==='revision'){snapshot.revision++;snapshot.borrowed=true;}
      if(transition==='entry'){h.route({entry:'invalid'});h.route({entry:'direct'});}
      if(transition==='relogin')h.authEvent(owner);
      if(transition==='account'){snapshot.memberId='bbbbbbbb-1111-1111-1111-111111111111';h.authEvent(snapshot.memberId);}
      gate.resolve();await refreshing;
      for(let i=0;i<40&&!category('Borrowed gear');i++)await h.flush();
      assert.deepEqual(calls.map(c=>c.name),['my_chosen_reminders','set_chosen_reminder','my_chosen_reminders']);
      lateSave.resolve();staleCheck();await h.flush();assert.equal(calls.length,3);
      assert.equal(text('Choice saved.'),false);
      if(transition==='unchanged'||transition==='in-flight'){
        assert.ok(category('Borrowed gear').disabled);assert.ok(category('Service tasks').disabled);
        control('Retry the same choice').onPress();await h.flush();assert.deepEqual(calls[3],calls[1]);
      }else{
        assert.equal(control('Retry the same choice'),undefined);assert.equal(category('Borrowed gear').disabled,false);
        assert.equal(text('Your choices changed. Check them before making another change.'),transition==='epoch'||transition==='revision');
      }
    } finally {gate.resolve();lateSave.resolve();h.end();globalThis.fetch=original;}
  });
}

type MountedClub = Awaited<ReturnType<typeof host.mount>>;
async function until(h: MountedClub, condition: () => boolean, expected: string) {
  for (let i=0;i<100 && !condition();i++) await h.flush();
  assert.ok(condition(),expected);
}
const reminderActions = () => [...host.controls.values()].filter(p=>p.accessibilityLabel?.includes('. Turn'));

for (const status of [undefined,'future-status']) {
  test('a fresh live directory with status '+String(status)+' exposes no reminder read or control',async()=>{
    const original=globalThis.fetch;
    const directory=Promise.withResolvers<void>();
    let reads=0;
    const owner=randomUUID();
    globalThis.fetch=async()=>{
      reads++;
      return Response.json({memberId:owner,consentEpoch:owner,revision:0,service:false,borrowed:false,tap:'direct',delivery:'held'});
    };
    const h=await host.mount({memberId:owner,loadGate:()=>directory.promise});
    try {
      if(status===undefined)Reflect.deleteProperty(h.member,'status');
      else Reflect.set(h.member,'status',status);
      directory.resolve();
      await until(h,()=>h.club().savedAt===null && h.club().me?.id===owner && h.club().me?.status===status &&
        !h.club().loading,'fresh malformed roster accepted');
      await h.flush();
      assert.equal(h.feature().current(),false);
      assert.equal(reads,0);
      assert.equal(reminderActions().length,0);
      assert.ok([...host.controls.values()].some(p=>p.children==='Personal reminders are unavailable for this account.'));
    } finally {directory.resolve();h.end();globalThis.fetch=original;}
  });
}

for (const [transition,response] of [
  ['accepted peer','confirmed'],['pending peer','confirmed'],['same session','confirmed'],['new actor session','confirmed'],
  ['accepted peer','refused'],['same session','refused'],['same session','uncertain'],
] as const) {
  test('a delayed '+response+' account deletion while viewing '+transition+' respects current authority',async()=>{
    // Confirmed erasure tombstones the actor's cache for this app lifetime.
    const actor=randomUUID(),peer=randomUUID();
    const original=globalThis.fetch;
    const deletion=Promise.withResolvers<void>(), directory=Promise.withResolvers<void>();
    let sent=false,holdDirectory=false,directoryStarted=false;
    const reads:string[]=[];
    globalThis.fetch=async(input,init)=>{
      const url=new URL(input instanceof Request ? input.url : input);
      assert.equal(url.origin,'https://fixture.invalid');
      const bearer=new Headers(init?.headers).get('Authorization')!;
      const owner=JSON.parse(Buffer.from(bearer.split('.')[1],'base64url').toString()).sub;
      if (url.pathname==='/rest/v1/rpc/delete_my_account') {
        assert.equal(owner,actor);sent=true;await deletion.promise;
        if(response==='uncertain')throw Error('Connection lost');
        return response==='confirmed' ? Response.json(null) : Response.json({code:'P0001',message:'Refused'},{status:400});
      }
      assert.equal(url.pathname,'/rest/v1/rpc/my_chosen_reminders');
      reads.push(owner);
      return Response.json({memberId:owner,consentEpoch:actor,revision:0,service:false,borrowed:false,tap:'direct',delivery:'held'});
    };
    const h=await host.mount({memberId:actor,loadGate:async()=>{
      if(holdDirectory){directoryStarted=true;await directory.promise;}
    }});
    try {
      await until(h,()=>reminderActions().length===2,'initial actor controls');
      const initial=h.feature(), oldBinding=initial.bind(()=>true);
      const completion=h.club().deleteMyAccount();
      const expected=response==='confirmed' ? completion : assert.rejects(completion,response==='refused'?/Refused/:/Connection lost/);
      await until(h,()=>sent,'original actor deletion in flight');
      const currentOwner=transition.includes('peer') ? peer : actor;
      if(transition!=='same session'){
        holdDirectory=transition==='pending peer';
        h.authEvent(currentOwner);
        assert.equal(initial.current(),false);
        await assert.rejects(oldBinding.read(null));
        if(holdDirectory){
          await until(h,()=>directoryStarted,'replacement directory request in flight');
          assert.deepEqual(reads,[actor]);
        }else{
          await until(h,()=>h.feature()!==initial && h.feature().current() && h.club().me?.id===currentOwner &&
            reads.length===2 && reminderActions().length===2,'replacement settings displayed');
        }
      }
      const currentSession=h.storage.sessionIdentity.capture(currentOwner);
      const accepted=h.feature();
      deletion.resolve();await expected;await h.flush();
      const erasedCurrent=response==='confirmed' && currentOwner===actor;
      assert.equal(currentSession(),!erasedCurrent);
      if(holdDirectory)directory.resolve();
      await h.flush();
      if(erasedCurrent){
        assert.equal(accepted.current(),false);
        assert.equal(h.feature().current(),false);
        assert.equal(reminderActions().length,0);
      }else{
        if(!holdDirectory)assert.equal(accepted.current(),true,'accepted directory stays current');
        await until(h,()=>h.feature().current() && reminderActions().length===2,'current owner controls without another refresh');
        assert.equal(h.club().me?.id,currentOwner);
        assert.equal((await h.feature().bind(()=>true).read(null)).memberId,currentOwner);
      }
      const initialReads=transition==='same session' ? [actor] : [actor,currentOwner];
      assert.deepEqual(reads,erasedCurrent ? initialReads : [...initialReads,currentOwner]);
    } finally {deletion.resolve();directory.resolve();h.end();globalThis.fetch=original;}
  });
}

test('the mounted live source withholds settings while a signed-in saved startup directory is visible',async()=>{
  const original=globalThis.fetch;let reads=0,started=false;
  const request=Promise.withResolvers<void>(); const owner='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  globalThis.fetch=async()=>{reads++;return Response.json({memberId:owner,consentEpoch:owner,revision:0,service:false,borrowed:false,tap:'direct',delivery:'held'});};
  const h=await host.mount({memberId:owner,loadGate:async()=>{started=true;await request.promise;}});
  try{
    for(let i=0;i<15&&!started;i++)await h.flush();await h.flush();
    assert.ok(started); assert.equal(h.club().me?.id,owner);assert.equal(h.club().loading,false);
    assert.equal(h.feature().current(),false);assert.equal(reads,0);
    request.resolve();for(let i=0;i<15&&!reads;i++)await h.flush();
    assert.equal(h.feature().current(),true);assert.equal(reads,1);
  }finally{request.resolve();h.end();globalThis.fetch=original;}
});
test('live refresh failure and relogin retire authority immediately, including old directory and settings replies',async()=>{
  const owner='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',peer='bbbbbbbb-1111-1111-1111-111111111111';
  const pending:PromiseWithResolvers<void>[]=[];let holdLoads=false,holdSettings=false;
  const reply=Promise.withResolvers<void>();const original=globalThis.fetch;let sent=0;
  globalThis.fetch=async()=>{sent++;if(holdSettings)await reply.promise;return Response.json({memberId:owner,consentEpoch:owner,revision:0,service:false,borrowed:false,delivery:'held',tap:'direct'});};
  const h=await host.mount({memberId:owner,screen:false,loadGate:async()=>{if(holdLoads){const gate=Promise.withResolvers<void>();pending.push(gate);await gate.promise;}}});
  const until=async(condition:()=>boolean)=>{for(let i=0;i<40&&!condition();i++)await h.flush();assert.ok(condition());};
  try{
    await until(()=>h.feature().current());const first=h.feature().bind(()=>true);
    holdSettings=true;const retired=first.read(null);const check=assert.rejects(retired);
    await until(()=>sent===1);holdLoads=true;const refresh=h.club().refresh();
    assert.equal(h.feature().current(),false);await until(()=>pending.length===1);
    pending.shift()!.reject(Error('Failed to fetch'));await refresh;await h.flush();
    assert.ok(h.club().refreshError);assert.equal(h.feature().current(),false);
    h.authEvent(peer);await until(()=>pending.length===1);const oldDirectory=pending.shift()!;
    h.authEvent(owner);await until(()=>pending.length===1);pending.shift()!.resolve();
    await until(()=>h.feature().current());assert.equal(h.club().me?.id,owner);
    reply.resolve();await check;oldDirectory.resolve();await h.flush();
    assert.equal(h.club().me?.id,owner);await assert.rejects(first.read(null));assert.equal(sent,1);
    assert.equal((await h.feature().bind(()=>true).read(null)).memberId,owner);
  }finally{for(const gate of pending)gate.resolve();reply.resolve();h.end();globalThis.fetch=original;}
});
test('the mounted Android demo saves both fictional choices and retires window-blur callbacks without any HTTP',async()=>{
  const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw Error('Unexpected live request');};
  host.native.Platform.OS='android';const h=await host.mount({demo:true});
  const actions=()=>[...host.controls.values()].filter(x=>x.accessibilityLabel?.includes('. Turn'));
  try{
    h.select('m-torque');await h.flush();assert.equal(actions().length,2);
    for(let i=0;i<2;i++){assert.equal(actions()[i].label,'Turn on');assert.ok(actions()[i].style.minHeight>=48);actions()[i].onPress();await h.flush();assert.equal(actions()[i].label,'Turn off');}
    const stale=actions()[0].onPress;host.os.emit('blur');h.render();assert.equal(actions().length,0);
    stale();host.os.emit('focus');h.render();await h.flush();assert.equal(actions()[0].label,'Turn off');assert.equal(calls,0);
  }finally{h.end();globalThis.fetch=original;host.native.Platform.OS='web';}
});
test('offscreen demo choices reconcile a revoke and restore committed by a different selected persona',async()=>{
  const h=await host.mount({demo:true,screen:false});
  const fetchBefore=globalThis.fetch; let external=0;
  globalThis.fetch=async()=>{external++;throw Error('Unexpected external request');};
  try{
    h.select('m-torque');
    const target=h.club().data.members.find((m:{id:string})=>m.id==='m-spanner');
    assert.ok(target); h.select(target.id); await h.club().acceptPostingRules(); await h.flush();
    const binding=h.feature().bind(()=>true); const base=await binding.read(null);
    await binding.set({category:'service',enabled:true,expectedEpoch:base.consentEpoch,expectedRevision:base.revision});
    h.select('m-torque');
    await h.club().suspendAccess(target.id); await h.club().restoreAccess(target.id);
    h.select(target.id);
    await assert.rejects(binding.read(null));
    const next=await h.feature().bind(()=>true).read(null);
    assert.notEqual(next.consentEpoch,base.consentEpoch); assert.equal(next.service,false);
    const current=h.feature().bind(()=>true);
    await h.club().deleteMyAccount(); await assert.rejects(current.read(null));
    const store=h.store();
    await assert.rejects(store.bind({memberId:target.id,guard:()=>{},readActor:()=>({member:target,hasAuth:true})}).read(null));
    assert.equal(external,0);
  }finally{h.end();globalThis.fetch=fetchBefore;}
});
