import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import {createMaintenanceAuthority} from './bikeMaintenanceLive';
const source=()=>readFileSync(new URL('./DemoClubProvider.tsx',import.meta.url),'utf8');
test('actual provider keeps same-owner SIGNED_IN refresh but invalidates sign-out and return',()=>{
 const text=readFileSync(new URL('./BikeMaintenanceProvider.tsx',import.meta.url),'utf8');
 const body=text.match(/onAuthStateChange\(\(event,session\)=>\{([\s\S]*?)\n  \}\);/)?.[1];assert.ok(body);
 const authority=createMaintenanceAuthority();authority.update('owner',true,'live');authority.session('owner');const before=authority.capture();let clears=0;
 const callback=new Function('authority','read','submissions','setAuthEpoch','latest','refresh','queueMicrotask',`return (event,session)=>{${body}};`)(authority,{reset:()=>{clears++;}},{clear:()=>{}},()=>{},{current:{me:{id:'owner'}}},()=>{},()=>{});
 callback('SIGNED_IN',{user:{id:'owner'}});assert.equal(clears,0,'refocus SIGNED_IN is not an account switch');assert.equal(before(),true);
 callback('SIGNED_OUT',null);callback('SIGNED_IN',{user:{id:'owner'}});assert.equal(clears,2);assert.equal(before(),false);assert.equal(authority.capture()(),true);
});
test('actual demo account-deletion hook purges private data only after validation and before sign-out',async()=>{
 const text=source();assert.ok(text.includes('maintenance.eraseOwner'),'account deletion has a private-store erase hook');
 const body=text.match(/deleteMyAccount: async \(\) => \{([\s\S]*?)\n    \},/)?.[1];assert.ok(body);
 const js=ts.transpileModule(`async function run(){${body}}`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const execute=new Function('act','fresh','maintenance','lending','lostProperty','keep','value',`${js};return run();`);const calls:string[]=[];
 await execute({deleteMyAccount:()=>{calls.push('validated');return{};}},()=>({me:{id:'owner'}}),{eraseOwner:(id:string)=>calls.push(`erased:${id}`)},{eraseAccount:(id:string)=>calls.push(`lending:${id}`)},{eraseAccount:(id:string)=>calls.push(`lost:${id}`)},()=>calls.push('published'),{signOut:async()=>calls.push('signed-out')});
 assert.deepEqual(calls,['validated','erased:owner','lending:owner','lost:owner','published','signed-out']);calls.length=0;
 await assert.rejects(execute({deleteMyAccount:()=>{throw new Error('Step down first');}},()=>({me:{id:'owner'}}),{eraseOwner:()=>calls.push('erased')},{eraseAccount:()=>calls.push('lending')},{eraseAccount:()=>calls.push('lost')},()=>calls.push('published'),{signOut:async()=>calls.push('signed-out')}),/Step down/);assert.deepEqual(calls,[]);
});
test('actual demo bike removal captures the last current bike only after validation',async()=>{
 const text=source();assert.ok(text.includes('maintenance.archiveBike'),'bike removal has a private archive hook');const body=text.match(/removeBike: async \(bikeId\) => \{([\s\S]*?)\n    \},/)?.[1];assert.ok(body);
 const js=ts.transpileModule(`async function run(bikeId:string){${body}}`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const execute=new Function('act','fresh','maintenance','keep',`${js};return run('bike');`);const calls:unknown[]=[];const bike={id:'bike',nickname:'Final label'};
 await execute({removeBike:()=>{calls.push('validated');return{};}},()=>({data:{bikes:[bike]}}),{archiveBike:(b:unknown)=>calls.push(b)},()=>calls.push('published'));assert.deepEqual(calls,['validated',bike,'published']);
 calls.length=0;await assert.rejects(execute({removeBike:()=>{throw new Error('Not your bike');}},()=>({data:{bikes:[bike]}}),{archiveBike:()=>calls.push('archived')},()=>calls.push('published')),/Not your bike/);assert.deepEqual(calls,[]);
});
