import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerChatMuteFilter,suppressMutedChat,chatMuteSuppresses } from './chatMuteForeground';
import type { Conversation } from '../domain/chat';
const mutes=[{chatId:'parent',mutedUntil:null,forever:true}];
const conversations=[{id:'topic',parentId:'parent'}] as Conversation[];
test('both ordinary messages and tags are silent, including inherited topic mutes; safety alerts remain audible',()=>{
  for(const kind of ['chat','tag'])for(const chatId of ['parent','topic'])assert.equal(chatMuteSuppresses({kind,chatId},mutes,conversations,0),true);
  for(const kind of ['live-alert','ride','vote',undefined])assert.equal(chatMuteSuppresses({kind,chatId:'parent'},mutes,conversations,0),false);
  assert.equal(chatMuteSuppresses({kind:'chat',chatId:'unrelated'},mutes,conversations,0),false);
});
test('stale cleanup cannot remove the replacement account filter',()=>{
  const old=registerChatMuteFilter(()=>true);const next=registerChatMuteFilter(()=>false);old();assert.equal(suppressMutedChat({}),false);
  next();assert.equal(suppressMutedChat({}),false);
});
