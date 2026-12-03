// Execute the actual TSX screen. Only native primitives, hooks and data ports are replaced.
import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import test from 'node:test';import ts from 'typescript';
type Element={type:any;props:any};
const flatten=(tree:any):Element[]=>!tree||typeof tree!=='object'?[]:Array.isArray(tree)?tree.flatMap(flatten):[tree,...flatten(tree.props?.children)];
const text=(tree:any):string=>tree==null||typeof tree==='boolean'?'':typeof tree==='string'||typeof tree==='number'?String(tree):Array.isArray(tree)?tree.map(text).join(''):text(tree.props?.children);
const tick=async()=>{for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));};
function fixture(){
 let index=0;const slots:any[]=[];const effects:(()=>void)[]=[];let amount:number|null=100,revision=2,pageCalls=0,refreshCalls=0;let pageFailure=false;
 let releasePage!:()=>void;const pageReady=new Promise<void>(r=>{releasePage=r;});let resolveRefresh!:()=>void,rejectRefresh!:(e:Error)=>void;const refreshReady=new Promise<void>((resolve,reject)=>{resolveRefresh=resolve;rejectRefresh=reject;});
 const book:any={id:'book',ownerId:'owner',revision,make:'Honda',model:'CB',year:2000,nickname:null,archivedAt:null};const entry:any={id:'entry',bookId:'book',revision,performedOn:'2026-01-01',summary:'Oil',kind:'service'};
 const journal={book:async()=>({...book,revision})};const maintenance={sessionKey:'owner',api:()=>journal,capture:()=>()=>true,refresh:()=>{refreshCalls++;return refreshReady;}};
 const costs={api:()=>({page:async()=>{pageCalls++;if(pageCalls>1){await pageReady;if(pageFailure)throw new Error('Costs unavailable');}return{items:[{entry:{...entry,revision},amountCents:amount}],nextCursor:null,bookRevision:revision};}}),submissions:{subscribe:()=>()=>{},version:()=>0,pending:()=>null},submit:async(input:any)=>{amount=input.amountCents;revision++;return{requestId:'request',entryId:'entry',revision,outcome:'saved'};}};
 const hooks={Fragment:'Fragment',createElement:(type:any,props:any,...children:any[])=>({type,props:{...props,children}}),
  useState(initial:any){const i=index++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],(v:any)=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
  useRef(initial:any){return hooks.useState(()=>({current:initial}))[0];},
  useCallback(fn:any,deps:any[]){const i=index++;if(!slots[i]||deps.some((d,j)=>!Object.is(d,slots[i].deps[j])))slots[i]={deps,value:fn};return slots[i].value;},
  useSyncExternalStore(_sub:any,snapshot:any){return snapshot();},
 };
 const focus=(fn:()=>any)=>{const i=index++;const old=slots[i];if(!old||old.fn!==fn){effects.push(()=>{old?.cleanup?.();slots[i]={fn,cleanup:fn()};});}};
 const primitives=Object.fromEntries(['Body','Button','Card','ConfirmButton','Field','H2','Label','Notice','Screen','Small'].map(n=>[n,n]));
 const real=createRequire(new URL('./maintenanceCostsScreen.tsx',import.meta.url));const exports:any={};
 const require=(name:string)=>name==='react'?{...hooks,default:hooks}:name==='react-native'?{AppState:{addEventListener:()=>({remove(){}})}}:name==='@react-navigation/native'?{useFocusEffect:focus}:
  name==='../data/ClubStore'?{useClub:()=>({me:{id:'owner',status:'family',approval:'approved'}})}:name==='../data/BikeMaintenanceProvider'?{useBikeMaintenance:()=>maintenance}:name==='../data/maintenanceCostsProvider'?{useMaintenanceCosts:()=>costs}:name==='../ui/primitives'?primitives:real(name);
 const source=readFileSync(new URL('./maintenanceCostsScreen.tsx',import.meta.url),'utf8');const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;new Function('require','exports',compiled)(require,exports);
 const render=()=>{index=0;const outer=exports.MaintenanceCostsScreen({route:{params:{bookId:'book'}}});const tree=outer.type(outer.props);effects.splice(0).forEach(f=>f());return tree;};
 return{render,releasePage,resolveRefresh,rejectRefresh,failPage:()=>{pageFailure=true;},pageCalls:()=>pageCalls,refreshCalls:()=>refreshCalls,
  change(value:number|null){const tree=render();const open=flatten(tree).find(e=>e.type==='Button'&&e.props.label==='View / change cost');assert.ok(open);open.props.onPress();const selected=render();const form=flatten(selected).find(e=>e.type?.name==='CostForm');assert.ok(form);form.props.onSave(value);},
  dispose(){resolveRefresh();releasePage();for(const slot of slots)slot?.cleanup?.();},
 };
}
for(const amount of [250,null])test(`actual screen hides old total immediately after confirmed ${amount===null?'clear':'save'} while book-list refresh waits`,async()=>{
 const h=fixture();try{h.render();await tick();assert.match(text(h.render()),/Recorded total: \$1\.00 AUD/);h.change(amount);await tick();const waiting=text(h.render());assert.match(waiting,amount===null?/Recorded cost cleared\./:/Recorded cost saved\./);assert.doesNotMatch(waiting,/Recorded total:/);assert.equal(h.pageCalls(),2,'cost reload starts before unrelated book-list refresh resolves');
  h.releasePage();await tick();const loaded=text(h.render());assert.match(loaded,amount===null?/Recorded total: No costs recorded/:/Recorded total: \$2\.50 AUD/);assert.equal(h.refreshCalls(),1);
 }finally{h.dispose();}
});
test('actual screen keeps confirmed fresh costs when unrelated book-list refresh fails',async()=>{
 const h=fixture();try{h.render();await tick();h.change(250);await tick();h.rejectRefresh(new Error('Book list unavailable'));h.releasePage();await tick();const result=text(h.render());assert.match(result,/Recorded cost saved\./);assert.match(result,/Recorded total: \$2\.50 AUD/);assert.doesNotMatch(result,/Book list unavailable/);}finally{h.dispose();}
});
test('actual screen shows confirmed result but no total when the complete cost reload fails',async()=>{
 const h=fixture();try{h.render();await tick();h.failPage();h.change(null);await tick();h.releasePage();await tick();const result=text(h.render());assert.match(result,/Recorded cost cleared\./);assert.match(result,/Costs unavailable/);assert.doesNotMatch(result,/Recorded total:/);}finally{h.dispose();}
});
