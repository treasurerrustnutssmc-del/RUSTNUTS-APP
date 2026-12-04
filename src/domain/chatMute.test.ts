import assert from 'node:assert/strict';
import { test } from 'node:test';
import { effectiveChatMute, mutePreference, chatMuteProblem, CHAT_MUTE_DURATION_ERROR, type ChatMute } from './chatMute';
import { buildDemoData } from '../data/demoData';
import type { Conversation } from './chat';

const now=Date.parse('2026-12-03T01:00:00Z');
const parent={id:'parent',kind:'club',memberIds:[]} as unknown as Conversation;
const topic={id:'topic',kind:'topic',parentId:'parent',parent,memberIds:[]} as unknown as Conversation;
test('mute durations use elapsed time, expire exactly on the boundary, and support forever and off',()=>{
  for(const [duration,hours] of [['hour',1],['eight_hours',8],['week',168]] as const){
    const mute=mutePreference('parent',duration,now);
    assert.equal(Date.parse(mute.mutedUntil!),now+hours*3600000);
    assert.equal(effectiveChatMute([mute],parent,now)?.chatId,'parent');
    assert.equal(effectiveChatMute([mute],parent,now+hours*3600000),null);
  }
  assert.equal(effectiveChatMute([mutePreference('parent','forever',now)],parent,now+1e12)?.forever,true);
  assert.equal(effectiveChatMute([mutePreference('parent','off',now)],parent,now),null);
});
test('parent mute covers topics while topic mute never silences siblings or the parent',()=>{
  const own=mutePreference('topic','hour',now), inherited=mutePreference('parent','week',now);
  assert.equal(effectiveChatMute([own,inherited],topic,now)?.chatId,'parent');
  assert.equal(effectiveChatMute([own],parent,now),null);
  assert.equal(effectiveChatMute([own],{...topic,id:'sibling'},now),null);
  assert.equal(effectiveChatMute([own],topic,now)?.chatId,'topic');
  assert.equal(effectiveChatMute([own,{...inherited,forever:true,mutedUntil:null}],topic,now)?.forever,true);
});
test('bad timestamps never appear as confirmed muted',()=>{
  const malformed={chatId:'parent',forever:false,mutedUntil:'bad'} as ChatMute;
  assert.equal(effectiveChatMute([malformed],parent,now),null);
});
test('mute access follows chat reading, including Family, and rejects unknown durations',()=>{
  const data=buildDemoData(new Date(now));const me=data.members.find(m=>m.status==='full')!;
  assert.equal(chatMuteProblem(me,parent,data,'hour'),null);
  assert.equal(chatMuteProblem(me,parent,data,'bogus'),CHAT_MUTE_DURATION_ERROR);
  assert.ok(chatMuteProblem(null,parent,data,'hour'));
  assert.ok(chatMuteProblem({...me,approval:'suspended'},parent,data,'hour'));
  const family={...me,status:'family' as const};
  assert.ok(chatMuteProblem(family,parent,data,'hour'));
  assert.equal(chatMuteProblem(family,{...parent,kind:'family'},data,'forever'),null);
});
