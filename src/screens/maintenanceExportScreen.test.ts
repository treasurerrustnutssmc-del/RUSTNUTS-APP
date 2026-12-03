import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import ts from 'typescript';
import {exportFixture,deferred} from '../domain/maintenanceExport.testkit';
const flatten=(tree:any):any[]=>!tree||typeof tree!=='object'?[]:Array.isArray(tree)?tree.flatMap(flatten):[tree,...flatten(tree.props?.children)];
const text=(tree:any):string=>tree==null||typeof tree==='boolean'?'':typeof tree==='string'||typeof tree==='number'?String(tree):Array.isArray(tree)?tree.map(text).join(''):text(tree.props?.children);
const tick=async()=>{for(let i=0;i<3;i++)await new Promise(r=>setImmediate(r));};
function fixture(){
 let index=0;const slots:any[]=[];const effects:(()=>void)[]=[];let focus:()=>any=()=>{};let blur:()=>void=()=>{};let app:(state:string)=>void=()=>{};let pages=0,fail=false,delay=false,active=true;const gate=deferred<void>();const source=exportFixture();source.entries.push({...source.entries[0],id:'unknown'});
 const journal={book:async()=>source.book,entries:async()=>({items:source.entries,nextCursor:null}),tasks:async()=>({items:source.tasks,nextCursor:null})};
 const costs={api:()=>({page:async()=>{pages++;if(delay)await gate.promise;if(fail)throw Error('Costs refused');return{items:source.entries.map((entry,i)=>({entry,amountCents:i===0?0:null})),nextCursor:null,bookRevision:1};}})};
 const maintenance={sessionKey:'a',api:()=>journal,capture:()=>()=>active};const hooks={Fragment:'Fragment',createElement:(type:any,props:any,...children:any[])=>({type,props:{...props,children}}),
  useState(initial:any){const i=index++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],(v:any)=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
  useCallback(fn:any,deps:any[]){const i=index++;if(!slots[i]||deps.some((d,j)=>!Object.is(d,slots[i].deps[j])))slots[i]={deps,value:fn};return slots[i].value;},
  useLayoutEffect(fn:()=>any,deps:any[]){const i=index++;if(!slots[i]||deps.some((d,j)=>!Object.is(d,slots[i].deps[j])))effects.push(()=>{slots[i]?.cleanup?.();slots[i]={deps,cleanup:fn()};});},
  useSyncExternalStore(_sub:any,snapshot:any){return snapshot();},
 };
 const real=createRequire(new URL('./maintenanceExportScreen.tsx',import.meta.url));const exports:any={};const primitives=Object.fromEntries(['Body','Button','Card','H2','Label','Notice','Screen','Small'].map(n=>[n,n]));
 const require=(name:string)=>name==='react'?{...hooks,default:hooks}:name==='react-native'?{Platform:{OS:'web'},Switch:'Switch',View:'View',AppState:{addEventListener:(_event:string,fn:typeof app)=>{app=fn;return{remove(){}};}}}:name==='@react-navigation/native'?{useFocusEffect:(fn:()=>any)=>hooks.useLayoutEffect(()=>{focus=fn;blur=fn();return()=>blur();},[fn])}:name==='../data/ClubStore'?{useClub:()=>({me:{id:'owner-a'},today:'2026-12-03'})}:name==='../data/BikeMaintenanceProvider'?{useBikeMaintenance:()=>maintenance}:name==='../data/maintenanceCostsProvider'?{useMaintenanceCosts:()=>costs}:name==='../data/maintenanceExportTransport'?{maintenanceExportTransport:{assets:async()=>({logoSrc:null,fontSrc:null}),prepare:async()=>({share:async()=>{},dispose(){}})}}:name==='../theme'?{colors:{steelHi:'#353437',redBright:'#B92632',bone:'#F4F1EA'}}:name==='../ui/primitives'?primitives:real(name);
 const compiled=ts.transpileModule(readFileSync(new URL('./maintenanceExportScreen.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;new Function('require','exports',compiled)(require,exports);
 const render=()=>{index=0;const outer=exports.MaintenanceExportScreen({route:{params:{bookId:'book-a'}}});const tree=outer.type(outer.props);effects.splice(0).forEach(f=>f());return tree;};
 const control=()=>{const toggle=flatten(render()).find(e=>e.type==='Switch');assert.ok(toggle,'visible include-costs switch');return toggle;};
 return{render,control,change:(value:boolean)=>control().props.onValueChange(value),pages:()=>pages,delay:()=>{delay=true;},release:()=>gate.resolve(),refuse:()=>{fail=true;},refocus:()=>{blur();blur=focus();},background:()=>{app('background');app('active');},stop:()=>{active=false;},press:(label:string)=>{const button=flatten(render()).find(e=>e.type==='Button'&&e.props.label===label);assert.ok(button);button.props.onPress();},dispose:()=>{gate.resolve();for(const slot of slots)slot?.cleanup?.();}};
}
test('actual screen defaults off, visibly disables during full load, and resets off on each visit',async()=>{
 const h=fixture();try{h.render();await tick();assert.equal(h.control().props.value,false);assert.equal(h.pages(),0);h.delay();h.change(true);assert.equal(h.control().props.disabled,true);assert.doesNotMatch(text(h.render()),/Recorded-cost subtotal/);h.release();await tick();assert.match(text(h.render()),/Recorded-cost subtotal: \$0\.00 AUD/);assert.match(text(h.render()),/1 work record without a recorded cost/);h.refocus();await tick();assert.equal(h.control().props.value,false);assert.doesNotMatch(text(h.render()),/Recorded-cost subtotal/);assert.match(text(h.render()),/Costs and receipts are not included/);}finally{h.dispose();}
});
test('actual screen clears prior cost output on refusal and can recover with costs off',async()=>{
 const h=fixture();try{h.render();await tick();h.change(true);await tick();assert.match(text(h.render()),/Recorded-cost subtotal/);h.refuse();h.press('Refresh preview');await tick();assert.doesNotMatch(text(h.render()),/Recorded-cost subtotal/);assert.match(text(h.render()),/Costs refused/);h.change(false);await tick();assert.match(text(h.render()),/Costs and receipts are not included/);}finally{h.dispose();}
});
test('actual screen resets explicit inclusion after background and suppresses stale pending account output',async()=>{
 const h=fixture();try{h.render();await tick();h.change(true);await tick();h.background();await tick();assert.equal(h.control().props.value,false);h.delay();h.change(true);await tick();h.stop();h.release();await tick();assert.doesNotMatch(text(h.render()),/Recorded-cost subtotal/);}finally{h.dispose();}
});
