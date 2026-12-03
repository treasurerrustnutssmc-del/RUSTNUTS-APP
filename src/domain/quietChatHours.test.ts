import assert from 'node:assert/strict';
import {test} from 'node:test';
import {isQuietChatTime,quietChatHoursProblem,QUIET_CHAT_HOURS_INVALID,type QuietChatHours} from './quietChatHours';
import {buildDemoData} from '../data/demoData';
const me=buildDemoData(new Date()).members.find(m=>m.id==='m-spanner')!;
const hours:QuietChatHours={enabled:true,start:'22:00',end:'07:00'};
test('quiet hours require explicit valid distinct HH:mm times',()=>{
 assert.equal(quietChatHoursProblem(me,hours),null);
 assert.equal(quietChatHoursProblem(me,{enabled:false,start:'',end:''}),null);
 for(const [start,end] of [['',''],['7:00','09:00'],['24:00','07:00'],['22:60','07:00'],['22:00','22:00'],['22:00','7:00']])assert.equal(quietChatHoursProblem(me,{enabled:true,start,end}),QUIET_CHAT_HOURS_INVALID);
 assert.equal(quietChatHoursProblem(null,hours),'Sign in first.');
 assert.equal(quietChatHoursProblem({...me,approval:'suspended'},hours),'Only approved members can do that.');
 assert.equal(quietChatHoursProblem({...me,status:'family'},hours),null);
});
test('daily Melbourne clock boundaries include start and exclude end across midnight',()=>{
 for(const [at,expected] of [['2026-12-03T10:59:59Z',false],['2026-12-03T11:00:00Z',true],['2026-12-03T19:59:59Z',true],['2026-12-03T20:00:00Z',false]] as const)assert.equal(isQuietChatTime(hours,Date.parse(at)),expected,at);
 const day={...hours,start:'09:00',end:'17:00'};
 assert.equal(isQuietChatTime(day,Date.parse('2026-12-02T22:00:00Z')),true);
 assert.equal(isQuietChatTime(day,Date.parse('2026-12-03T06:00:00Z')),false);
 assert.equal(isQuietChatTime({...hours,enabled:false},Date.parse('2026-12-03T12:00:00Z')),false);
});
test('DST repeated wall minutes are quiet twice; skipped minutes never occur',()=>{
 const repeat={enabled:true,start:'02:15',end:'02:45'};
 for(const at of ['2026-04-04T15:20:00Z','2026-04-04T16:20:00Z'])assert.equal(isQuietChatTime(repeat,Date.parse(at)),true);
 for(const at of ['2026-04-04T15:45:00Z','2026-04-04T16:45:00Z','2026-10-03T15:59:59Z','2026-10-03T16:00:00Z'])assert.equal(isQuietChatTime(repeat,Date.parse(at)),false);
 assert.equal(isQuietChatTime(hours,NaN),false);
});
