import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createQuietChatHoursApi,parseQuietChatHoursSnapshot} from './quietChatHoursApi';
const settings={enabled:true,start:'22:00',end:'07:00'};
const raw={memberId:'me',serverNow:'2026-12-03T01:00:00Z',settings};
test('quiet-hours snapshots validate account, clock and complete settings',()=>{
 assert.deepEqual(parseQuietChatHoursSnapshot(raw,'me'),raw);
 for(const bad of [{...raw,memberId:'other'},{...raw,serverNow:'invalid'},{...raw,settings:{...settings,end:'22:00'}},{...raw,settings:{...settings,enabled:'yes'}}])assert.throws(()=>parseQuietChatHoursSnapshot(bad,'me'));
});
function setup(){let valid=true,fetches=0;let read=async()=>({data:{session:{user:{id:'me'},access_token:'original'}},error:null});let response=async()=>raw;
 const calls:{url:string;body:unknown}[]=[];
 const api=createQuietChatHoursApi({url:'https://test.invalid',key:'key',memberId:'me',auth:{getSession:()=>read()},storage:{capture:()=>()=>{if(!valid)throw Error('changed');},assertBearer:h=>assert.equal(h.get('Authorization'),'Bearer original')},fetcher:async(url,init)=>{fetches++;calls.push({url:String(url),body:JSON.parse(String(init?.body))});return {ok:true,json:response} as Response;}});
 return {api,calls,get fetches(){return fetches;},switch:()=>{valid=false;},session:(fn:typeof read)=>{read=fn;},response:(fn:typeof response)=>{response=fn;}};
}
test('quiet-hours writes send the initiating bearer and no supplied owner',async()=>{
 const f=setup();await f.api.save(settings,()=>true);assert.equal(f.fetches,1);
 assert.match(f.calls[0].url,/set_quiet_chat_hours$/);assert.deepEqual(f.calls[0].body,{p_enabled:true,p_start:'22:00',p_end:'07:00'});
});
test('credential and response awaits cannot cross an account boundary',async()=>{
 const f=setup();f.session(async()=>{f.switch();return {data:{session:{user:{id:'me'},access_token:'original'}},error:null};});
 await assert.rejects(f.api.save(settings,()=>true),/account changed/);assert.equal(f.fetches,0);
 const g=setup();g.response(async()=>{g.switch();return raw;});await assert.rejects(g.api.load(()=>true),/account changed/);
});
test('invalid or stale requests and mismatched confirmations never claim a save',async()=>{
 const f=setup();await assert.rejects(f.api.save({...settings,end:'bad'},()=>true));await assert.rejects(f.api.save(settings,()=>false));assert.equal(f.fetches,0);
 f.response(async()=>({...raw,settings:{...settings,enabled:false}}));await assert.rejects(f.api.save(settings,()=>true),/confirm/);
});
