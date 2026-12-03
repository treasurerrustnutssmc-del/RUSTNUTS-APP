import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import {planningClub} from '../domain/planning.testkit';
import {createMaintenanceDemoStore} from '../data/bikeMaintenanceDemo';
import {createMaintenanceSubmissions} from '../data/bikeMaintenanceState';

type Tree={type:unknown;props:Record<string,any>};
const tick=()=>new Promise<void>(r=>setImmediate(r));
const children=(tree:Tree)=>[tree.props?.children??[]].flat(5);
function find(tree:any,type:unknown):Tree|undefined{if(!tree||typeof tree!=='object')return;if(tree.type===type)return tree;for(const child of children(tree)){const match=find(child,type);if(match)return match;}}
function words(tree:any):string{if(typeof tree==='string')return tree;if(!tree||typeof tree!=='object')return '';return children(tree).map(words).join(' ');}

async function fixture(outcome:'archive'|'deleted-task'|'erased-book'|'never-saved',kind:'work'|'task'){
 const owner={...planningClub().members[0],id:'owner',approval:'approved' as const,status:'family' as const};
 const bike={id:'bike',memberId:owner.id,make:'Honda',model:'CB',year:2010,nickname:null,isProject:false};
 const store=createMaintenanceDemoStore({sha256:async s=>createHash('sha256').update(s).digest('hex'),newId:randomUUID,now:()=> '2026-12-03T00:00:00Z',today:()=> '2026-12-03'});
 const api=store.api(()=>({me:owner,bikes:[bike]}));const book=await api.openBike(bike.id);
 const task=await api.createTask(book.id,randomUUID(),{title:'Oil',dueOn:null,dueKm:1000});
 const submissions=createMaintenanceSubmissions();const input={performedOn:'2026-12-03',kind:'service' as const,summary:'Oil',odometerKm:null,parts:'',notes:''};
 const complete={taskId:task.taskId!,revision:1};const requestId=randomUUID();const taskInput={title:'Next service',dueOn:null,dueKm:2000};let createdTask:string|null=null;
 await assert.rejects(submissions.submit(kind==='work'?{kind,bookId:book.id,input,complete}:{kind,bookId:book.id,input:taskInput},()=>requestId,()=>true,async key=>{if(outcome!=='never-saved'){if(kind==='work')await api.recordWork(book.id,key,input,complete);else createdTask=(await api.createTask(book.id,key,taskInput)).taskId;}throw new Error('Lost response');}));
 if(outcome==='archive')store.archiveBike(bike);
 if(outcome==='deleted-task')await api.removeTask(kind==='work'?task.taskId!:createdTask!,kind==='work'?2:1);
 if(outcome==='erased-book'||outcome==='never-saved')await api.eraseBook(book.id,(await api.book(book.id))!.revision);
 // Execute the real provider retry callback, not an alternative retry implementation.
 const provider=readFileSync(new URL('../data/BikeMaintenanceProvider.tsx',import.meta.url),'utf8');
 const body=provider.match(/const retryAttempt=useCallback\(\(requestId:string\)=>\{([\s\S]*?)\n \},\[authority,api,submissions\]\);/)?.[1];assert.ok(body,'provider exposes existing-attempt recovery');
 const js=ts.transpileModule(`function retry(requestId:string){${body}}`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const retryAttempt=new Function('authority','api','submissions',`${js};return retry;`)({capture:()=>()=>true},()=>api,submissions);
 const maintenance={sessionKey:'owner',data:await api.listBooks(),error:null,loading:false,get attempts(){return submissions.all();},capture:()=>()=>true,api:()=>api,refresh:async()=>{},retryAttempt};
 let slots:any[]=[];let index=0;
 const hooks={useState(initial:any){const at=index++;if(!(at in slots))slots[at]=typeof initial==='function'?initial():initial;return[slots[at],(v:any)=>{slots[at]=typeof v==='function'?v(slots[at]):v;}];},useRef(value:any){return hooks.useState(()=>({current:value}))[0];},useEffect(){},useCallback:(fn:any)=>fn,useSyncExternalStore:(_s:any,get:any)=>get(),createElement:(type:unknown,props:any,...nested:unknown[]):Tree=>({type,props:{...props,children:nested}})};
 const source=readFileSync(new URL('./bikeMaintenance.tsx',import.meta.url),'utf8')+'\nexport {MaintenanceList,MaintenanceBookView};';
 const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
 const requireReal=createRequire(new URL('./bikeMaintenance.tsx',import.meta.url));const exports:Record<string,any>={};
 const currentBook=await api.book(book.id);
 const require=(name:string)=>name==='../data/maintenanceAttachmentsProvider'?{useMaintenanceAttachments:()=>({invalidateParent(){}})}:name==='react'?{...hooks,default:hooks}:name==='react-native'?{AppState:{}}:name==='@react-navigation/native'?{useFocusEffect:()=>{}}:name==='../data/ClubStore'?{useClub:()=>({me:owner,data:{bikes:[bike]},today:'2026-12-03'})}:name==='../data/BikeMaintenanceProvider'?{useBikeMaintenance:()=>maintenance}:name==='../data/bikeMaintenanceState'?{createMaintenanceRead:()=>({subscribe:()=>()=>{},snapshot:()=>({data:{book:currentBook,entries:{items:[],nextCursor:null},tasks:{items:[],nextCursor:null}},loading:false,error:null})})}:name==='../ui/primitives'?new Proxy({},{get:(_target,key)=>String(key)}):requireReal(name);
 new Function('require','exports',compiled)(require,exports);
 const nav={navigate:()=>{throw new Error('Receipt recovery must not navigate to a fresh form.');}};
 const list=exports.MaintenanceList({navigation:nav});slots=[];index=0;
 const detail=exports.MaintenanceBookView({route:{params:{bookId:book.id}},navigation:nav});slots=[];index=0;
 const render=(props:Record<string,unknown>={})=>{index=0;return exports.MaintenancePendingRequests(props) as Tree;};
 return{exports,list,detail,render,submissions,requestId,store};
}

for(const kind of ['work','task'] as const)for(const outcome of ['archive','deleted-task','erased-book','never-saved'] as const)test(`actual global/detail ${kind} receipt controls resolve ${outcome} with visible outcome and no new write`,async()=>{
 const f=await fixture(outcome,kind);assert.equal(typeof f.exports.MaintenancePendingRequests,'function');assert.ok(find(f.list,f.exports.MaintenancePendingRequests),'global recovery exists even with no book');assert.ok(find(f.detail,f.exports.MaintenancePendingRequests),'detail recovery is independent of new-write access and source');
 const before={entries:f.store.inspect().entries.length,tasks:f.store.inspect().tasks.length};const tree=f.render({requestId:f.requestId});const button=find(tree,'Button');assert.ok(button);button.props.onPress();await tick();await tick();
 assert.equal(f.submissions.all().length,0);assert.deepEqual({entries:f.store.inspect().entries.length,tasks:f.store.inspect().tasks.length},before);
 const result=f.render({requestId:f.requestId});assert.match(words(result),outcome==='archive'?/Saved request confirmed/:outcome==='never-saved'?/unavailable/:/removed/);assert.equal(find(result,'Button'),undefined,'resolved attempts cannot create another operation');
});
