// Execute the actual screen, loader/read hook and editor with a small synchronous hook host.
// Native primitives are leaves; no screenshot or synthetic helper stands in for form state.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import {createMaintenanceRead} from '../data/bikeMaintenanceState';
const tick=()=>new Promise<void>(r=>setImmediate(r));
type Tree={type:unknown;key:unknown;props:Record<string,any>};
type Host={slots:any[];index:number;focus?:()=>void;cleanup?:()=>void};
const host=():Host=>({slots:[],index:0});
function harness(mode:'work'|'task'|'reading'='work',recovery?:'archive'|'deleted-task'|'erased-book'){
 let current=host();const listeners=new Set<(state:string)=>void>();
 const hooks={
  useState(initial:any){const h=current;const index=h.index++;if(!(index in h.slots))h.slots[index]=typeof initial==='function'?initial():initial;return[h.slots[index],(next:any)=>{h.slots[index]=typeof next==='function'?next(h.slots[index]):next;}];},
  useCallback(fn:any,deps:unknown[]){const h=current;const index=h.index++;const prior=h.slots[index];if(!prior||deps.some((v,i)=>!Object.is(v,prior.deps[i])))h.slots[index]={fn,deps};return h.slots[index].fn;},
  useSyncExternalStore(_subscribe:unknown,snapshot:()=>unknown){return snapshot();},
  useRef(initial:unknown){return hooks.useState(()=>({current:initial}))[0];},useEffect(){},
  createElement(type:unknown,props:Record<string,any>|null,...children:unknown[]):Tree{const attributes:Record<string,any>={...props,children};delete attributes.key;return{type,key:props?.key,props:attributes};},
 };
 let book={id:'b',ownerId:'owner',bikeId:'bike',make:'Honda',model:'CB',year:2010,nickname:null,archivedAt:null,odometerKm:1000,odometerOn:'2026-12-03',revision:1,createdAt:'2026-12-03T00:00:00Z',updatedAt:'2026-12-03T00:00:00Z',taskSummary:{open:0,due:0,readingNeeded:0}};
 let entry={id:'e',bookId:'b',performedOn:'2026-12-03',kind:'service',summary:'Oil',odometerKm:1000,parts:'',notes:'Stored notes',revision:1,createdAt:book.createdAt,updatedAt:book.updatedAt};
 let task={id:'t',bookId:'b',title:'Stored task',dueOn:null,dueKm:2000,completedAt:null,revision:1,createdAt:book.createdAt,updatedAt:book.updatedAt};
 let readCalls=0;let readBook:()=>Promise<unknown>=async()=>recovery==='erased-book'?null:recovery==='archive'?{...book,bikeId:null,archivedAt:book.updatedAt}:book;
 const api={book:()=>{readCalls++;return readBook();},entries:async()=>({items:[entry],nextCursor:null}),tasks:async()=>({items:recovery==='deleted-task'?[]:[task],nextCursor:null})};
 const maintenance={api:()=>api,sessionKey:'owner:approved:1',attempts:recovery?[{kind:mode==='task'?'task':'work',bookId:'b',requestId:'original',input:{},complete:mode==='work'?{taskId:'t',revision:1}:undefined}]:[],capture:()=>()=>true,refresh:async()=>{},submitWork:async()=>{}};
 const readSource=readFileSync(new URL('./bikeMaintenance.tsx',import.meta.url),'utf8');
 const helper='function useMaintenanceRead'+readSource.split('export function useMaintenanceRead')[1].split('export function useMaintenanceAction')[0];
 const js=ts.transpileModule(helper,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const useRead=new Function('useBikeMaintenance','useState','createMaintenanceRead','useSyncExternalStore','useCallback','useFocusEffect','AppState',`${js};return useMaintenanceRead;`)(()=>maintenance,hooks.useState,createMaintenanceRead,hooks.useSyncExternalStore,hooks.useCallback,(fn:()=>void)=>{if(current.focus!==fn){current.cleanup?.();current.focus=fn;current.cleanup=fn() as unknown as ()=>void;}},{addEventListener:(_event:string,fn:(s:string)=>void)=>{listeners.add(fn);return{remove:()=>listeners.delete(fn)};}});
 const file=mode==='work'?'bikeMaintenanceEntry':'bikeMaintenanceTask';
 const source=readFileSync(new URL(`./${file}.tsx`,import.meta.url),'utf8')+(mode==='work'?'\nexport {WorkLoader,WorkEditor};':'\nexport {TaskLoader,TaskEditor,ReadingLoader,ReadingEditor};');
 const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
 const exports:Record<string,any>={};const realRequire=createRequire(new URL('./bikeMaintenanceEntry.tsx',import.meta.url));
 const require=(name:string)=>name==='react'?{...hooks,default:hooks}:name==='../data/ClubStore'?{useClub:()=>({me:{id:'owner',approval:'approved',status:'family'},today:'2026-12-03'})}:name==='../data/BikeMaintenanceProvider'?{useBikeMaintenance:()=>maintenance}:name==='./bikeMaintenance'?{useMaintenanceRead:useRead,MaintenanceReadNotice:'ReadNotice',MaintenancePendingRequests:'PendingRequests',useMaintenanceAction:()=>({busy:false,error:null,setError:()=>{},run:async()=>{}})}:name==='../ui/primitives'?new Proxy({},{get:(_t,key)=>String(key)}):realRequire(name);
 new Function('require','exports',compiled)(require,exports);
 let loader=host();let editor=host();let loaderKey:unknown;let editorKey:unknown;
 const props={route:{params:{bookId:'b',...(mode==='work'?recovery?{completeTaskId:'t'}:{entryId:'e'}:mode==='task'&&!recovery?{taskId:'t'}:{})}},navigation:{popTo:()=>{}}};
 const screen=mode==='work'?'BikeMaintenanceEntryScreen':mode==='task'?'BikeMaintenanceTaskScreen':'BikeMaintenanceOdometerScreen';const editorName=mode==='work'?'WorkEditor':mode==='task'?'TaskEditor':'ReadingEditor';
 const invoke=(h:Host,fn:(p:any)=>Tree,p:any)=>{current=h;h.index=0;return fn(p);};
 function render(){const outer=exports[screen](props) as Tree;if(outer.key!==loaderKey){loader.cleanup?.();loader=host();editor=host();loaderKey=outer.key;editorKey=undefined;}const result=invoke(loader,outer.type as (p:any)=>Tree,outer.props);if(result.type!==exports[editorName]){editor=host();editorKey=undefined;return result;}if(result.key!==editorKey){editor=host();editorKey=result.key;}return invoke(editor,result.type as (p:any)=>Tree,result.props);}
 return{render,readCalls:()=>readCalls,active:()=>listeners.forEach(fn=>fn('active')),setRead:(read:()=>Promise<unknown>)=>{readBook=read;},currentBook:()=>book,
  changeServer:()=>{book={...book,revision:2,odometerKm:2000};entry={...entry,revision:2,notes:'Other-device notes'};task={...task,revision:2,title:'Other-device task'};},switchAccount:()=>{maintenance.sessionKey='other:approved:2';},close:()=>loader.cleanup?.()};
}
function node(tree:unknown,type:string,label?:string):Tree|undefined{if(!tree||typeof tree!=='object')return;const item=tree as Tree;if(item.type===type&&(label===undefined||item.props.label===label))return item;for(const child of [item.props?.children??[]].flat(4)){const found=node(child,type,label);if(found)return found;}return undefined;}
const field=(tree:unknown,label:string)=>node(tree,'Field',label);
for(const [mode,label,value,server] of [['work','Notes','Unsaved owner notes','Other-device notes'],['task','Task','Unsaved task','Other-device task'],['reading','Current odometer (km)','1234','2000']] as const)test(`actual ${mode} loader/editor retains draft, detects new revision, and only explicitly discards`,async()=>{
 const h=harness(mode);h.render();await tick();let tree=h.render();field(tree,label)!.props.onChangeText(value);tree=h.render();assert.equal(field(tree,label)?.props.value,value);
 let release!:(v:unknown)=>void;h.setRead(()=>new Promise(r=>{release=r;}));h.active();tree=h.render();assert.equal(field(tree,label)?.props.value,value,'foreground loading must not unmount the editor');
 h.changeServer();release(h.currentBook());await tick();tree=h.render();assert.equal(field(tree,label)?.props.value,value,'new source revision must not silently discard draft');
 const save=node(tree,mode==='reading'?'ConfirmButton':'Button',mode==='work'?'Save changes':mode==='task'?'Save task':'Correct reading');assert.equal(save?.props.disabled,true,'changed revision cannot overwrite newer source');
 h.setRead(async()=>h.currentBook());node(tree,'ConfirmButton','Refresh record')!.props.onConfirm();await tick();tree=h.render();assert.equal(field(tree,label)?.props.value,server,'explicit refresh discards only after confirmation');
 field(tree,label)!.props.onChangeText(value);h.setRead(async()=>{throw new Error('offline');});h.active();await tick();tree=h.render();assert.equal(field(tree,label)?.props.value,value,'transient failure keeps same-owner draft');
 h.setRead(async()=>null);h.active();await tick();tree=h.render();assert.equal(field(tree,label),undefined,'removed source clears draft');h.close();
});
test('actual private form wrapper clears its draft immediately on a new session key',async()=>{
 const h=harness();h.render();await tick();field(h.render(),'Notes')!.props.onChangeText('Owner A draft');h.switchAccount();assert.equal(field(h.render(),'Notes'),undefined);h.close();
});

for(const mode of ['work','task'] as const)for(const source of ['archive','deleted-task','erased-book'] as const)test(`actual ${mode} route resolves its stored attempt without reading the ${source} source`,async()=>{
 const h=harness(mode,source);h.render();await tick();const tree=h.render();
 assert.equal(h.readCalls(),0,'receipt recovery must not depend on a current book or task');
 assert.equal(node(tree,'PendingRequests')?.props.requestId,'original');
 assert.equal(node(tree,'Field'),undefined,'recovery cannot edit or create a fresh request');h.close();
});
