import test from 'node:test';
import assert from 'node:assert/strict';
import {clubYearReportSessionReader} from './clubYearReportSession';
import {createPlanAuthority} from './social/informalPlansLive';
test('reader pins the initiating session token and checks identity after the session await',async()=>{
 let token='';const reader=await clubYearReportSessionReader({memberId:'a',guard:()=>{},session:async()=>({data:{session:{user:{id:'a'},access_token:'captured-a'}},error:null}),reader:captured=>{token=captured;return async()=>({rows:[],count:0});}});
 await reader({table:'members',columns:'id',offset:0,limit:1});assert.equal(token,'captured-a');
 let opened=false;
 await assert.rejects(()=>clubYearReportSessionReader({memberId:'a',guard:()=>{},session:async()=>({data:{session:{user:{id:'b'},access_token:'b-token'}},error:null}),reader:()=>{opened=true;return async()=>({rows:[],count:0});}}),/account/);
 assert.equal(opened,false);
});
test('A to B to A during session resolution cannot revive the initiating report',async()=>{
 const authority=createPlanAuthority('a');const current=authority.capture(()=>true);let opened=false;
 await assert.rejects(()=>clubYearReportSessionReader({memberId:'a',guard:()=>{if(!current())throw new Error('account changed');},session:async()=>{authority.session('b');authority.session('a');return {data:{session:{user:{id:'a'},access_token:'a-token'}},error:null};},reader:()=>{opened=true;return async()=>({rows:[],count:0});}}),/account/);
 assert.equal(opened,false);
});
