import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';
import { createLendingLifecycle } from '../data/lending/lendingLifecycle';
const tick=()=>new Promise<void>(r=>setImmediate(r));
test('actual focused read hook clears on background and only a fresh current read can reveal private data again',async()=>{
  let index=0;const slots:any[]=[];let focus:any;let cleanup:(()=>void)|undefined;let appState:((s:string)=>void)|undefined;
  const hooks={useState(initial:any){const i=index++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],()=>{}];},
    useRef(v:any){return hooks.useState(()=>({current:v}))[0];},useLayoutEffect(fn:any){fn();},
    useCallback(fn:any,deps:any[]){const i=index++;if(!slots[i]||deps.some((d,j)=>!Object.is(d,slots[i].deps[j])))slots[i]={fn,deps};return slots[i].fn;},
    useSyncExternalStore(_s:any,s:any){return s();}};
  const life=createLendingLifecycle();const access={actor:'a',allowed:true,mode:'demo',source:'current'};life.update(access);
  let read:()=>Promise<string>=async()=> 'private';let value:any={scope:'a',allowed:true,capture:life.capture,api:{}};
  const source=readFileSync(new URL('./lendingHooks.ts',import.meta.url),'utf8');const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports:any={};const real=createRequire(new URL('./lendingHooks.ts',import.meta.url));new Function('require','exports',compiled)((name:string)=>name==='react'?hooks:
    name==='@react-navigation/native'?{useFocusEffect:(fn:any)=>{if(focus!==fn){cleanup?.();focus=fn;cleanup=fn();}},useIsFocused:()=>true}:
    name==='react-native'?{AppState:{addEventListener:(_name:string,fn:any)=>{appState=fn;return{remove(){appState=undefined;}};}}}:
    name==='../data/lending/LendingProvider'?{useLending:()=>value}:real(name),exports);
  const render=()=>{index=0;return exports.useLendingRead('loan',()=>read());};
  render();await tick();const original=render();assert.equal(original.data,'private');assert.equal(original.isCurrent(),true);
  appState!('background');assert.equal(render().data,null);assert.equal(original.isCurrent(),false);
  const waiting:((s:string)=>void)[]=[];read=()=>new Promise(r=>{waiting.push(r);});appState!('active');assert.equal(render().data,null);
  life.update({...access,source:'blocked'});value={...value,scope:'blocked'};assert.equal(render().data,null);waiting[0]('old secret');await tick();assert.equal(render().data,null);
  read=async()=> 'own note only';await render().refresh();const fresh=render();assert.equal(fresh.data,'own note only');
  assert.equal(fresh.isCurrent(),true);assert.notEqual(fresh.generation,original.generation);assert.equal(original.isCurrent(),false);
  cleanup?.();assert.equal(fresh.isCurrent(),false);
});
