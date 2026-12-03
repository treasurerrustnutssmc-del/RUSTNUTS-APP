import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChatMuteApi, parseChatMuteSnapshot } from './chatMuteApi';
const raw={memberId:'member',serverNow:'2026-12-03T01:00:00Z',mutes:[{chatId:'chat',mutedUntil:null,forever:true}]};
test('mute responses are private, complete and validated before showing success',()=>{
  assert.deepEqual(parseChatMuteSnapshot(raw,'member'),raw);
  for(const value of [{...raw,memberId:'other'},{...raw,serverNow:'bad'},{...raw,mutes:[raw.mutes[0],raw.mutes[0]]},{...raw,mutes:[{...raw.mutes[0],forever:'yes'}]},{...raw,mutes:[{...raw.mutes[0],mutedUntil:'bad'}]}])assert.throws(()=>parseChatMuteSnapshot(value,'member'));
});
function fixture(){let owner='member',valid=true,fetches=0;let session=async()=>({data:{session:{user:{id:owner},access_token:'original-token'}},error:null});
  const bodies:any[]=[];const api=createChatMuteApi({url:'https://test.invalid',key:'public-key',memberId:'member',auth:{getSession:()=>session()},storage:{capture:()=>()=>{if(!valid)throw Error('changed');},assertBearer:h=>assert.equal(h.get('Authorization'),'Bearer original-token')},fetcher:async(input,init)=>{fetches++;bodies.push([String(input),init]);return new Response(JSON.stringify(raw),{status:200});}});
  return {api,bodies,get fetches(){return fetches;},switch:()=>{owner='other';valid=false;},session:(fn:typeof session)=>{session=fn;}};
}
test('mute requests bind the initiating token and send no caller-supplied member identity',async()=>{
  const f=fixture();await f.api.save('chat','week',()=>true);
  assert.equal(f.fetches,1);assert.match(f.bodies[0][0],/\/rpc\/set_chat_mute$/);
  assert.deepEqual(JSON.parse(f.bodies[0][1].body),{p_chat:'chat',p_duration:'week'});
});
test('an account switch while acquiring credentials sends nothing',async()=>{
  const f=fixture();f.session(async()=>{f.switch();return{data:{session:{user:{id:'other'},access_token:'replacement'}},error:null};});
  await assert.rejects(f.api.save('chat','forever',()=>true),/account|changed/i);assert.equal(f.fetches,0);
});
test('a stale initiating view or unknown duration cannot send a write',async()=>{
  const f=fixture();await assert.rejects(f.api.save('chat','hour',()=>false));
  await assert.rejects(f.api.save('chat','invalid' as any,()=>true));assert.equal(f.fetches,0);
});
