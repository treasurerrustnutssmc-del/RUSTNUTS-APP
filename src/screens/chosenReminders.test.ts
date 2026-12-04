import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
const host: typeof import('../data/chosenRemindersProvider.testkit.cjs') = createRequire(import.meta.url)('../data/chosenRemindersProvider.testkit.cjs');
const {entryScreens,nativeLayout}: typeof import('./chosenReminders.testkit.cjs')=createRequire(import.meta.url)('./chosenReminders.testkit.cjs');
const key='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
test('synthetic narrow demo and live trees retain scrolling, wrapping labels and 48-point native category actions',async()=>{
  const original=globalThis.fetch;
  globalThis.fetch=async()=>Response.json({memberId:key,consentEpoch:key,revision:0,service:false,borrowed:false,delivery:'held',tap:'direct'});
  try {
    for(const width of [320,390])for(const demo of [false,true]){
      const restore=nativeLayout(width,1.6);
      const h=await host.mount({demo});
      try{
        if(demo)h.select('m-torque');await h.flush();
        assert.ok(values().some(x=>x.kind==='ScrollView'));
        const controls=values().filter(x=>x.kind==='Pressable'&&x.accessibilityLabel?.includes('. Turn'));
        assert.equal(controls.length,2);
        for(const control of controls){
          const style=Object.assign({},...control.style({pressed:false,focused:false,hovered:false}).flat().filter(Boolean));
          assert.ok(style.minHeight>=48);assert.equal(style.height,undefined);assert.equal(control.accessibilityRole,'button');
        }
        const texts=values().filter(x=>x.kind==='Text'&&x.children==='Turn on');assert.equal(texts.length,2);
        for(const t of texts){assert.notEqual(t.allowFontScaling,false);assert.equal(t.numberOfLines,undefined);}
      }finally{h.end();restore();}
    }
  }finally{globalThis.fetch=original;}
});
for (const [category,direction,width] of [
  ['service','on',320],['borrowed','off',390],['service','off',390],['borrowed','on',320],
] as const) {
  test('the mounted retry names '+category+' and '+direction+' after a read and club refresh at width '+width,async()=>{
    const original=globalThis.fetch,restore=nativeLayout(width,1.6);
    const snapshot={memberId:key,consentEpoch:key,revision:5,service:false,borrowed:true,delivery:'held',tap:'direct'};
    snapshot[category]=direction==='off';
    const calls:{name:string;body:Record<string,unknown>}[]=[];
    globalThis.fetch=async(url,init)=>{
      const name=String(url).split('/').at(-1)!;
      calls.push({name,body:JSON.parse(String(init?.body))});
      if(name==='my_chosen_reminders')return Response.json(snapshot);
      assert.equal(name,'set_chosen_reminder');throw Error('Reply lost');
    };
    const h=await host.mount({loadGate:async()=>{}});
    const pressable=(label:string)=>values().find(p=>p.kind==='Pressable' && Array.isArray(p.children) &&
      p.children.some((child:{props?:{children?:unknown}}|null)=>child?.props?.children===label));
    const service='Service tasks due today',borrowed='Borrowed gear due back today';
    const label=category==='service' ? service : borrowed;
    const copy='Your change is still unconfirmed. Retry turning '+direction+' reminders for '+label.toLowerCase()+'.';
    const checkRecovery=()=>{
      const notice=values().find(p=>p.kind==='Text' && p.children===copy);
      assert.ok(notice,copy);
      assert.notEqual(notice.allowFontScaling,false);assert.equal(notice.numberOfLines,undefined);
      assert.ok(values().some(p=>p.kind==='View' && p.accessibilityLiveRegion==='polite'));
      assert.ok(values().some(p=>p.kind==='ScrollView'));
      assert.equal(action(service).accessibilityLabel,service+(snapshot.service?', on. Turn off':', off. Turn on'));
      assert.equal(action(borrowed).accessibilityLabel,borrowed+(snapshot.borrowed?', on. Turn off':', off. Turn on'));
      assert.ok(action(service).disabled && action(borrowed).disabled);
      assert.ok(pressable('Retry the same choice')?.onPress);
    };
    try {
      for(let i=0;i<100&&!action(label);i++)await h.flush();
      action(label).onPress();await h.flush();pressable('Check again').onPress();await h.flush();
      checkRecovery();
      await h.club().refresh();await h.flush();checkRecovery();
      assert.deepEqual(calls.map(c=>c.name),['my_chosen_reminders','set_chosen_reminder','my_chosen_reminders','my_chosen_reminders']);
      pressable('Retry the same choice').onPress();await h.flush();
      assert.deepEqual(calls[4],calls[1]);
      assert.equal(calls[4].body.p_category,category);
      assert.equal(calls[4].body.p_enabled,direction==='on');
      snapshot.revision++;snapshot[category]=direction==='on';
      pressable('Check again').onPress();await h.flush();
      assert.equal(calls[5].name,'my_chosen_reminders');assert.equal(calls.length,6);
      assert.ok(message('Your choices changed. Check them before making another change.'));
      assert.equal(pressable('Retry the same choice'),undefined);
      assert.equal(action(label).disabled,false);
    } finally {h.end();restore();globalThis.fetch=original;}
  });
}

test('each actual Me, borrowing and service entry opens only deliberate direct settings',async()=>{
  for(const extra of entryScreens()){
    const h=await host.mount({screen:false,extra});
    try{
      await h.flush();
      const press=button('Personal reminders').onPress;press();
      assert.deepEqual(host.visits,[['ChosenReminders',{entry:'direct'}]]);
      h.liveClub.savedAt='2026-12-01';h.render();assert.equal(button('Personal reminders'),undefined);press();
      assert.equal(host.visits.length,1);
    }finally{h.end();}
  }
});
test('Family uses only service, accepted keys open current source lists, withheld settings and unavailable keys stay private',async()=>{
  const original=globalThis.fetch;let tap='accepted',reads=0;
  globalThis.fetch=async(_url,init)=>{reads++;return Response.json({memberId:key,consentEpoch:key,revision:0,service:false,borrowed:false,delivery:'held',
    tap:JSON.parse(String(init?.body)).p_open_key?tap:'direct'});};
  const h=await host.mount({screen:false,entry:{entry:'key',openKey:key}});
  try{
    h.liveClub.me.status='family';h.liveClub.me.postingRulesAcceptedOn=null;h.liveClub.level='family';
    h.life.publishDirectory([h.liveClub.me],key);h.show(true);await h.flush();
    assert.ok(button('Open service reminders'));button('Open service reminders').onPress();assert.deepEqual(host.visits.at(-1),['ServiceReminders']);
    assert.equal(button('Open my borrowing & lending'),undefined);
    tap='unavailable';h.route({entry:'key',openKey:'bbbbbbbb-1111-1111-1111-111111111111'});await h.flush();
    assert.ok(message('This reminder is no longer available.'));assert.equal(button('Open service reminders'),undefined);
    h.route({entry:'direct'});await h.flush();assert.ok(action('Service tasks'));assert.equal(action('Borrowed gear'),undefined);
    assert.ok(message('Choices can be saved. Phone delivery hasn’t started.'));
    h.liveClub.me.status='full';h.life.publishDirectory([h.liveClub.me],key);h.render();await h.flush();
    assert.equal(action('Service tasks'),undefined);assert.equal(reads,3);
    h.liveClub.me.approval='pending';h.life.publishDirectory([h.liveClub.me],key);h.render();await h.flush();assert.equal(reads,3);
  }finally{h.end();globalThis.fetch=original;}
});
const values=()=>[...host.controls.values()];
const action=(category:string)=>values().find(v=>v.accessibilityLabel?.startsWith(category));
const button=(label:string)=>values().find(v=>v.label===label);
const message=(value:string)=>values().some(v=>v.children===value);
test('retired route, account, focus and background closures cannot reopen private lists or save',async()=>{
  const original=globalThis.fetch;const calls:string[]=[];
  globalThis.fetch=async(u)=>{calls.push(String(u));return Response.json({memberId:key,consentEpoch:key,revision:0,service:false,borrowed:false,delivery:'available',tap:'direct'});};
  const h=await host.mount();
  try{
    await h.flush();const old=action('Service tasks').onPress,link=button('Open service reminders').onPress;
    h.route({entry:'invalid'});old();link();await h.flush();assert.equal(calls.length,1);assert.equal(host.visits.length,0);
    h.route({entry:'direct'});await h.flush();
    const second=action('Service tasks').onPress;h.storage.observeAuthSession(null);h.storage.observeAuthSession(h.session);second();
    await h.flush();assert.equal(calls.filter(u=>u.endsWith('/set_chosen_reminder')).length,0);
    assert.equal(button('Open service reminders'),undefined);h.accept();await h.flush();
    const third=button('Open service reminders').onPress;
    host.navigation.focused=false;host.navEvents.emit('blur');h.render();host.navigation.focused=true;h.render();await h.flush();third();
    assert.equal(host.visits.length,0);
    const fourth=action('Service tasks').onPress;
    host.native.AppState.currentState='background';host.os.emit('change','background');h.render();
    assert.equal(action('Service tasks'),undefined);
    host.native.AppState.currentState='active';host.os.emit('change','active');h.render();await h.flush();fourth();await h.flush();
    assert.equal(calls.filter(u=>u.endsWith('/set_chosen_reminder')).length,0);
    h.liveClub.refreshError='offline';h.render();assert.equal(action('Service tasks'),undefined);assert.equal(button('Open service reminders'),undefined);
  }finally{h.end();globalThis.fetch=original;}
});
test('loading, absent RPC and offline reads conceal source links until a fresh read succeeds',async()=>{
  const original=globalThis.fetch;const first=Promise.withResolvers<Response>();let calls=0;
  globalThis.fetch=async()=>{calls++;if(calls===1)return first.promise;if(calls===2)throw Error('offline');
    return Response.json({memberId:key,consentEpoch:key,revision:0,service:false,borrowed:false,delivery:'available',tap:'direct'});};
  const h=await host.mount();
  try{
    await h.flush();assert.ok(message('Checking your reminder choices…'));assert.equal(action('Service tasks'),undefined);
    first.resolve(Response.json({code:'PGRST202'},{status:404}));await h.flush();
    assert.ok(message('Personal reminders are unavailable until the next update.'));assert.equal(button('Open service reminders'),undefined);
    button('Check again').onPress();await h.flush();assert.ok(message('Couldn’t check your reminders. Check your connection and try again.'));
    assert.equal(button('Open service reminders'),undefined);button('Check again').onPress();await h.flush();assert.ok(action('Service tasks'));assert.equal(calls,3);
  }finally{h.end();globalThis.fetch=original;}
});
test('lost replies require read-only Check and an exact retry while the same version is current',async()=>{
  const old=globalThis.fetch;
  const snapshot={memberId:key,consentEpoch:key,revision:5,service:false,borrowed:false,delivery:'held',tap:'direct'};
  const calls:{name:string;body:Record<string,unknown>}[]=[];let lose=true;
  globalThis.fetch=async(url,init)=>{
    const name=String(url).split('/').at(-1)!;const body=JSON.parse(String(init?.body));calls.push({name,body});
    if(name==='my_chosen_reminders')return Response.json(snapshot);
    if(lose){lose=false;throw Error('reply lost');}
    snapshot.revision++;snapshot.borrowed=true;return Response.json({outcome:'saved',snapshot});
  };
  const h=await host.mount();
  try{
    await h.flush();const save=action('Borrowed gear').onPress;save();save();await h.flush();
    assert.ok(message('Couldn’t confirm the change.'));assert.equal(calls.length,2);
    button('Check again').onPress();await h.flush();assert.equal(calls[2].name,'my_chosen_reminders');
    assert.ok(action('Borrowed gear').disabled);assert.ok(action('Service tasks').disabled);
    button('Retry the same choice').onPress();await h.flush();assert.deepEqual(calls[1],calls[3]);assert.equal(action('Borrowed gear').label,'Turn off');
    assert.ok(message('Choice saved.'));
    lose=true;action('Service tasks').onPress();await h.flush();snapshot.revision++;snapshot.service=true;
    button('Check again').onPress();await h.flush();assert.ok(message('Your choices changed. Check them before making another change.'));
    assert.equal(button('Retry the same choice'),undefined);assert.equal(action('Service tasks').label,'Turn off');
    assert.equal(calls.length,6);
  }finally{h.end();globalThis.fetch=old;}
});
test('malformed entry never reads or reveals source links until explicit direct settings',async()=>{
  const original=globalThis.fetch; const calls:unknown[]=[];
  globalThis.fetch=async(_url,opt)=>{calls.push(JSON.parse(String(opt?.body)));return Response.json({memberId:key,consentEpoch:key,revision:0,service:false,borrowed:false,delivery:'held',tap:'direct'});};
  const h=await host.mount({entry:undefined});
  try{
    await h.flush();
    assert.equal(calls.length,0);
    const buttons=()=>[...host.controls.values()].filter(x=>x.kind==='Button');
    assert.deepEqual(buttons().map(x=>x.label),['Open my reminder settings']);
    buttons()[0].onPress(); assert.deepEqual(host.visits,[['ChosenReminders',{entry:'direct'}]]);
    h.route(host.visits[0][1]); await h.flush();
    assert.deepEqual(calls,[{p_open_key:null}]); assert.ok(buttons().some(x=>x.label==='Open service reminders'));
    h.route({entry:'key',openKey:key});await h.flush();
    assert.equal(buttons().some(x=>x.label==='Open service reminders'),false);
  }finally{h.end();globalThis.fetch=original;}
});
