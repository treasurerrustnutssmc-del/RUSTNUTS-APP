import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
test('device cleanup notice distinguishes confirmed deletion and retries only the retained device job',async()=>{
  let pending=true;let busy=false;let retries=0;let finish!:()=>void;
  const source=readFileSync(new URL('./DeviceCleanupNotice.tsx',import.meta.url),'utf8');const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
  const hooks={createElement:(type:any,props:any,...children:any[])=>({type,props:{...props,children}}),useState:()=>[busy,(v:boolean)=>{busy=v;}],useSyncExternalStore:(_subscribe:any,snapshot:()=>boolean)=>snapshot()};const exports:any={};
  new Function('require','exports',compiled)((name:string)=>name==='react'?{...hooks,default:hooks}:name==='react-native'?{View:'View'}:name==='react-native-safe-area-context'?{useSafeAreaInsets:()=>({top:28})}:
    name==='../data/supabase'?{deviceCleanup:{subscribe:()=>()=>{},snapshot:()=>pending,retry:()=>{retries++;return new Promise<void>(r=>{finish=r;});}}}:name==='../theme'?{colors:{ink:'#111'},space:{md:16}}:
    name==='./primitives'?{Body:'Body',Button:'Button',H2:'H2',Stack:'Stack'}:(()=>{throw new Error(name);})(),exports);
  const collect=(tree:any,kind:string):any[]=>[...(tree?.type===kind?[tree]:[]),...[tree?.props?.children??[]].flat(8).flatMap(c=>c&&typeof c==='object'?collect(c,kind):[])];
  const rendered=exports.DeviceCleanupNotice({padTop:true});const words=JSON.stringify(rendered);assert.match(words,/Account deleted/);assert.match(words,/Device cleanup is incomplete/);assert.match(words,/sign-in or club data/);assert.doesNotMatch(words,/delete_my_account|actor|token/);
  assert.equal(rendered.props.style.paddingTop,44);const retry=collect(rendered,'Button')[0];assert.equal(retry.props.label,'Retry device cleanup');const running=retry.props.onPress();assert.equal(retries,1);assert.equal(collect(exports.DeviceCleanupNotice({}), 'Button')[0].props.busy,true);
  finish();await running;assert.equal(busy,false);assert.ok(exports.DeviceCleanupNotice({})); // persistent I/O failure stays visible
  pending=false;assert.equal(exports.DeviceCleanupNotice({}),null);
});
