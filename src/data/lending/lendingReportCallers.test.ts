import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
const tick=()=>new Promise<void>(r=>setImmediate(r));
test('actual live report caller hides confirmed target before a delayed or failed report-list refresh',async()=>{
  const source=readFileSync(new URL('../social/LiveSocialProvider.tsx',import.meta.url),'utf8');
  const body=source.split("if(kind==='lending_item') {")[1].split("if(kind==='informal_plan')")[0];assert.ok(body);
  const compiled=ts.transpileModule(`async function run(targetId:string,reason:string){${body.slice(0,body.lastIndexOf('}'))}}`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  let reports:any[]=[];let revision=0;let fail!:(e:Error)=>void;const refresh=new Promise((_,reject)=>{fail=reject;});
  const run=new Function('refuse','memberProblem','me','planOwner','reportLendingLive','db','lendingTransport','SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','planCall','setMyOpenReports','lending',`${compiled};return run;`)(
    ()=>{},()=>null,{id:'a'},()=>()=>true,async()=>{},()=>({auth:{}}),()=>{},'url','key',()=>refresh,(value:any)=>{reports=typeof value==='function'?value(reports):value;},{changed:()=>{revision++;}});
  const pending=run('item','reason');await tick();assert.deepEqual(reports,[{kind:'lending_item',targetId:'item'}]);assert.equal(revision,1);
  fail(new Error('Report queue unavailable'));await pending;assert.deepEqual(reports,[{kind:'lending_item',targetId:'item'}]);
});
