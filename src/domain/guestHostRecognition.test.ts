import assert from 'node:assert/strict';
import test from 'node:test';
import { recognitionInputProblem, recognitionVisible } from './guestHostRecognition';
import { recognitionFields } from '../../supabase/functions/_shared/guestRecognition';
test('recognition requires a distinct photo pair, chosen description and explicit consent',()=>{
 assert.ok(recognitionInputProblem('p','b','Blue bike',false));
 assert.ok(recognitionInputProblem('p','p','Blue bike',true));
 assert.ok(recognitionInputProblem('p','b',' ',true));
 assert.ok(recognitionInputProblem('p','b','x'.repeat(121),true));
 assert.equal(recognitionInputProblem('p','b',' Blue bike ',true),null);
});
test('recognition never outlives parent authority or its own consent and approval',()=>{
 for(const flags of [[false,true,true,false],[true,false,true,false],[true,true,false,false],[true,true,true,true]])
  assert.equal(recognitionVisible(...flags as [boolean,boolean,boolean,boolean]),false);
 assert.equal(recognitionVisible(true,true,true,false),true);
});
test('guest recognition projection omits upload paths and member information',()=>{
 const value={id:'r',description:'Blue bike',portrait:{id:'p',width:80,height:60,path:'private',owner:'private'},bike:{id:'b',width:80,height:60},hostId:'private',consentAt:'private'};
 assert.deepEqual(recognitionFields(value),{id:'r',description:'Blue bike',portrait:{id:'p',width:80,height:60},bike:{id:'b',width:80,height:60}});
});
