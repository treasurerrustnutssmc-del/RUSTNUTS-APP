const assert = require('node:assert/strict');
const {Buffer}=require('node:buffer');
const {randomUUID}=require('node:crypto');
const host=require('../data/chosenRemindersProvider.testkit.cjs');
const {createChosenRemindersApi}=require('../data/chosenRemindersApi');
const {createGuardedAuthStorage}=require('../data/guardedAuthStorage');
/** @param {{url:string,memberId:string}} first @param {{url:string,memberId:string}} second */
async function settingsConflict(first,second) {
  assert.equal(first.memberId,second.memberId);
  const original=globalThis.fetch;
  /** @type {(() => void) | undefined} */ let release;
  const paused=new Promise(resolve=>{release=()=>resolve(undefined);});
  /** @type {{name:string,body:any,status:number,json:any}[]} */ const seen=[];
  /** @type {Set<string|null>} */ const bearers=new Set();
  let held=false;
  globalThis.fetch=async(url,init)=>{
    assert.ok(String(url).startsWith(first.url+'/rest/') || String(url).startsWith(second.url+'/rest/'));
    const name=String(url).split('/').at(-1)??'';
    const body=JSON.parse(String(init?.body));
    bearers.add(new Headers(init?.headers).get('Authorization'));
    if(!held && String(url).startsWith(first.url+'/') && name==='set_chosen_reminder'){held=true;await paused;}
    const reply=await original(url,init);
    const raw=await reply.clone().json();
    seen.push({name,body,status:reply.status,json:raw});
    return reply;
  };
  const h=await host.mount({url:first.url,memberId:first.memberId});
  /** @param {() => boolean} check */
  async function until(check){const end=Date.now()+10000;while(!check()&&Date.now()<end)await h.flush();assert.ok(check());}
  const button=()=>[...host.controls.values()].find(p=>String(p.accessibilityLabel).startsWith('Service tasks due today'));
  try{
    await until(()=>!!button());
    assert.equal(button().label,'Turn on');
    const storage=createGuardedAuthStorage({getItem:()=>null,setItem:()=>{},removeItem:()=>{}},'auth');
    const token='eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({sub:first.memberId,session_id:randomUUID()})).toString('base64url')+'.eA';
    const session={user:{id:first.memberId},access_token:token};
    storage.observeAuthSession(session);
    const active=storage.sessionIdentity.capture(first.memberId);
    const api=createChosenRemindersApi({url:second.url,memberId:second.memberId,key:'synthetic',auth:{getSession:async()=>({data:{session},error:null})},
      storage,guard:()=>assert.ok(active())});
    const peer=await api.read(null);
    assert.deepEqual(peer,seen[0].json);
    const press=button().onPress;
    press();press();
    await until(()=>held);
    const winner=await api.set({category:'service',enabled:true,expectedEpoch:peer.consentEpoch,expectedRevision:peer.revision});
    assert.equal(winner.outcome,'saved');
    release?.();
    await until(()=>[...host.controls.values()].some(p=>p.children==='Your choices changed. Check them before making another change.'));
    assert.equal(button().label,'Turn off');
    assert.ok(![...host.controls.values()].some(p=>p.children==='Choice saved.'));
    await h.flush();
    assert.deepEqual(seen.map(c=>c.name),['my_chosen_reminders','my_chosen_reminders','set_chosen_reminder','set_chosen_reminder']);
    assert.deepEqual(seen.map(c=>c.status),[200,200,200,200]);
    assert.deepEqual(seen[3].body,seen[2].body);
    assert.deepEqual(seen[3].json,{outcome:'conflict',snapshot:winner.snapshot});
    assert.equal(bearers.size,2);assert.ok(!bearers.has(null));
    button().onPress();
    await until(()=>[...host.controls.values()].some(p=>p.children==='Choice saved.'));
    assert.equal(seen.length,5);assert.equal(seen[4].body.p_expected_revision,winner.snapshot.revision);
    assert.equal(seen[4].json.outcome,'saved');assert.equal(seen[4].json.snapshot.service,false);
    assert.equal(button().label,'Turn on');
  }finally{release?.();h.end();globalThis.fetch=original;}
}
module.exports={settingsConflict};
