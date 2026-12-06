import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import {createMaintenanceRead} from '../data/bikeMaintenanceState';
import type {MaintenanceBook, MaintenanceReadingInput, MaintenanceTask} from '../domain/bikeMaintenance';

type Element = {type: any; props: Record<string, any>};
function nodes(tree: any): Element[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return tree && typeof tree === 'object' ? [tree, ...nodes(tree.props.children)] : [];
}
function text(tree: any): string {
  if (Array.isArray(tree)) return tree.map(text).join('');
  return tree && typeof tree === 'object' ? text(tree.props.children) : String(tree ?? '');
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

async function fixture(ownerId = 'owner', archivedAt: string | null = null) {
  const book = {id:'book', ownerId, archivedAt, revision:1, odometerKm:null, odometerOn:null} as MaintenanceBook;
  const task = {id:'later', bookId:book.id, title:'Chain adjustment', dueKm:1000, dueOn:null, completedAt:null} as MaintenanceTask;
  const dateOnly = {...task, id:'first', title:'Inspection', dueKm:null, dueOn:'2026-12-08'};
  const earlier={...task,id:'early',title:'Check brakes'};
  const data = {book, tasks:{items:[dateOnly,earlier], nextCursor:'page-two' as string|null}, entries:{items:[], nextCursor:null}};
  const read = createMaintenanceRead(data);
  const writes: MaintenanceReadingInput[] = [];
  const api = {book:async()=>book,tasks:async()=>({items:[task],nextCursor:'next'}),setReading:async (id:string, revision:number, input:MaintenanceReadingInput) => {
    assert.equal(id, book.id); assert.equal(revision, book.revision); writes.push(input);
    return {...book, odometerKm:input.odometerKm, odometerOn:input.observedOn, revision:revision+1};
  }};
  const realRequire = createRequire(new URL('./bikeMaintenance.tsx',import.meta.url));
  const slots = new Map<unknown,any[]>(); let state:any[] = []; let index=0;
  const hooks = {
    useState(initial:any) { const current=state, i=index++; if (!(i in current)) current[i]=typeof initial==='function'?initial():initial;
      return [current[i],(next:any)=>{current[i]=typeof next==='function'?next(current[i]):next;}]; },
    useRef(value:any){return hooks.useState(()=>({current:value}))[0];}, useEffect(){}, useCallback:(f:any)=>f,
    useSyncExternalStore:(_subscribe:any,snapshot:any)=>snapshot(),
    createElement:(type:any,props:any,...children:any[])=>({type,props:{...props,children}}),
  };
  const maintenance={api:()=>api, capture:()=>()=>true, refresh:async()=>{}, attempts:[]};
  const deps:Record<string,any>={
    react:{...hooks,default:hooks},'react-native':{View:'View'},'@react-navigation/native':{useFocusEffect(){}},
    '../data/ClubStore':{useClub:()=>({me:{id:'owner',approval:'approved'},today:'2026-12-07'})},
    '../data/BikeMaintenanceProvider':{useBikeMaintenance:()=>maintenance},'../data/bikeMaintenanceState':{createMaintenanceRead:()=>read},
    '../data/maintenanceAttachmentsProvider':{useMaintenanceAttachments:()=>({})},
    '../ui/primitives':new Proxy({},{get:(_target,key)=>String(key)}),
  };
  const source=readFileSync(new URL('./bikeMaintenance.tsx',import.meta.url),'utf8');
  const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
  const screens:Record<string,any>={}; new Function('require','exports',js)((id:string)=>deps[id]??realRequire(id),screens);
  const props={route:{params:{bookId:book.id}},navigation:{}};
  function renderElement(element:Element):Element {
    if (!slots.has(element.type)) slots.set(element.type,[]);
    state=slots.get(element.type)!; index=0; return element.type(element.props);
  }
  function render() {return renderElement(renderElement({type:screens.BikeMaintenanceBookScreen,props}));}
  return {render,renderElement,writes,read};
}
const button=(tree:Element,label:string)=>nodes(tree).find(n=>n.type==='Button'&&n.props.label===label);
test('an owner can fill a missing reading at the selected task and see its recalculated distance in place',async()=>{
  const f=await fixture(); let screen=f.render();
  button(screen,'Load more tasks')!.props.onPress();await tick();screen=f.render();
  const card=()=>nodes(screen).find(n=>n.type==='Card'&&text(n).includes('Chain adjustment'))!;
  const update=button(card(),'Update reading'); assert.ok(update,'distance task offers Update reading');
  assert.equal(button(nodes(screen).find(n=>n.type==='Card'&&text(n).includes('Inspection'))!,'Update reading'),undefined);
  update.props.onPress(); screen=f.render();
  const panel=()=>f.renderElement(nodes(card()).find(n=>typeof n.type==='function')!);
  let form=panel();
  nodes(form).find(n=>n.type==='Field'&&n.props.label==='Current odometer (km)')!.props.onChangeText('1050');
  form=panel();button(form,'Save reading')!.props.onPress();await tick();screen=f.render();
  assert.deepEqual(f.writes,[{odometerKm:1050,observedOn:'2026-12-07',correction:false}]);
  assert.match(text(card()),/50 km overdue/);assert.equal(button(card(),'Update reading'),undefined);
  assert.deepEqual(f.read.snapshot().data.tasks.items.map(t=>t.id),['first','early','later']);
  const jumps:{y:number;animated:boolean}[]=[];
  screen.props.scroller?.({scrollTo:(position:{y:number;animated:boolean})=>jumps.push(position)});
  const anchor=nodes(screen).find(n=>n.type==='View'&&n.props.onLayout&&text(n).includes('Chain adjustment'));
  assert.ok(anchor,'the selected card anchors itself after earlier task cards shrink');
  anchor.props.onLayout({nativeEvent:{layout:{y:3400}}});
  assert.equal(jumps.length,1);
  assert.ok(jumps[0].y<=3400&&jumps[0].y>=3352);
  assert.equal(jumps[0].animated,false);
  anchor.props.onLayout({nativeEvent:{layout:{y:3420}}});
  assert.equal(jumps.length,1,'later layout changes must not steal scroll');
  assert.equal(f.read.snapshot().data.tasks.nextCursor,'next');
});
test('other owners and archived bikes never offer a contextual reading edit',async()=>{
  for(const f of [await fixture('another owner'),await fixture('owner','2026-12-01')]){
    assert.equal(button(f.render(),'Update reading'),undefined);
  }
});
