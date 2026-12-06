import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';
import { colors } from '../brand';
import { sampleLendingInstant } from '../domain/lendingReservations';
function harness(kind:'edit'|'request'|'condition') {
  let active:any={slots:[],index:0};const host=()=>({slots:[],index:0});const hooks:any={
    createElement:(type:any,props:any,...children:any[])=>({type,key:props?.key,props:{...props,children}}),
    useState(initial:any){const h=active;const i=h.index++;if(!(i in h.slots))h.slots[i]=typeof initial==='function'?initial():initial;return[h.slots[i],(v:any)=>{h.slots[i]=typeof v==='function'?v(h.slots[i]):v;}];},
    useLayoutEffect(fn:any){fn();},useRef(v:any){return hooks.useState(()=>({current:v}))[0];},
  };
  const item={id:'item',ownerId:kind==='request'?'other':'owner',revision:1,title:'Wrench',category:'tools',description:'Original',area:'Town',audienceChapterId:'west',state:'listed',available:true};
  const loan={id:'loan',itemId:'item',revision:1,state:'out',role:'borrower',visibility:'participant',itemTitle:'Wrench',counterparty:{id:'other',name:'Other'},dueOn:'2026-12-10',actions:['claim_return'],acceptedCondition:'',returnCondition:'',receiptCondition:'',timing:'current'};
  let instant='2026-12-03T12:59:59Z';
  const decisionInstant=()=>sampleLendingInstant(()=>instant);
  let state:any={data:kind==='condition'?loan:item,loading:false,error:null,refresh:async()=>{}};let actor='owner';let allowed=true;const actions:any[]=[];
  const hookExports:any={};const hookSource=ts.transpileModule(readFileSync(new URL('./lendingHooks.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const hookRequire=createRequire(new URL('./lendingHooks.ts',import.meta.url));
  new Function('require','exports',hookSource)((name:string)=>name==='react'?hooks:name==='react-native'||name==='@react-navigation/native'||name==='../data/lending/LendingProvider'?{}:hookRequire(name),hookExports);
  const stubHooks={useLendingRead:()=>state,useLendingRetainedSource:hookExports.useLendingRetainedSource};
  const source=readFileSync(new URL(kind==='edit'?'./lendingItemForm.tsx':'./lending.tsx',import.meta.url),'utf8')+'\nexport { '+(kind==='edit'?'Editor,ItemForm':kind==='request'?'Item,ItemContent':'Loan,LoanContent')+' };';
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
  const real=createRequire(new URL('./lending.tsx',import.meta.url));const exports:any={};new Function('require','exports',compiled)((name:string)=>name==='react'?{...hooks,default:hooks}:
    name==='react-native'?{View:'NativeView'}:
    name==='../data/clubContext'?{useClub:()=>{const me={id:actor,fullName:'Fictional member',roadName:null,chapterId:'west',approval:'approved',status:'full',postingRulesAcceptedOn:'2026-12-03'};return{me,data:{members:[me],chapters:[]},today:'2026-12-03',isDemo:true};}}:
    name==='../data/lending/LendingProvider'?{useLending:()=>({actor,allowed,decisionDay:decisionInstant().day,decisionInstant,capture:()=>()=>{}}),useLendingSubmission:()=>({phase:'idle'})}:
    name==='../data/reviewMode'?{demoSession:{now:()=>new Date('2026-12-03T00:00:00Z')}}:name==='./lendingHooks'?stubHooks:name==='./lendingReservations'?{}:
    name==='./lendingBits'?{LendingGate:'Gate',LendingPending:'Pending',LendingReadMessage:'Read',LendingContact:'Contact',useLendingAction:()=>({error:null,run:async(c:any)=>{actions.push(c);}})}:
    name==='../theme'?{colors,space:{xs:4}}:
    name==='../ui/primitives'?new Proxy({},{get:(_t,k)=>String(k)}):name==='../ui/ReportBox'?{ReportBox:'Report'}:real(name),exports);
  let loader=host(),form=host();let priorKey:any;const contentName=kind==='edit'?'ItemForm':kind==='request'?'ItemContent':'LoanContent';
  const invoke=(h:any,fn:any,p:any)=>{active=h;h.index=0;return fn(p);};
  const find=(tree:any,type:any):any=>{if(tree?.type===type)return tree;for(const c of [tree?.props?.children??[]].flat(8)){const found=find(c,type);if(found)return found;}};
  const screen=kind==='edit'?'EditLendingItemScreen':kind==='request'?'LendingItemScreen':'LendingLoanScreen';const props={route:{params:{id:kind==='condition'?'loan':'item'}},navigation:{navigate(){}}};
  return {render:()=>{const outer=exports[screen](props);if(outer.type==='Gate'&&!allowed){loader=host();form=host();return null;}const target=outer.type==='Gate'?outer.props.children[0]:outer;if(target.key!==priorKey){loader=host();form=host();priorKey=target.key;}const loaded=invoke(loader,target.type,target.props);const node=find(loaded,exports[contentName]);if(!node){form=host();return loaded;}return invoke(form,node.type,node.props);},
    setClock:(value:string)=>{instant=value;},
    refresh:(patch:any)=>{state={...state,...patch};},access:(v:boolean)=>{allowed=v;},change:()=>{state={...state,data:{...state.data,revision:2,description:'New server description'}};},source:()=>{props.route.params.id='different';state={...state,data:{...state.data,id:'different'}};},actor:()=>{actor='other';},actions};
}
function field(tree:any,label:string):any {if(tree?.type==='Field'&&tree.props.label===label)return tree;for(const c of [tree?.props?.children??[]].flat(8)){const found=field(c,label);if(found)return found;}}
function button(tree:any,label:string):any {if((tree?.type==='Button'||tree?.type==='ConfirmButton')&&tree.props.label===label)return tree;for(const c of [tree?.props?.children??[]].flat(8)){const found=button(c,label);if(found)return found;}}
function choice(tree:any,label='Keep a private loan record?'):any {if(tree?.type==='Choices'&&tree.props.label===label)return tree;for(const c of [tree?.props?.children??[]].flat(8)){const found=choice(c,label);if(found)return found;}}
test('borrower sees each date correction and a disabled button cannot submit', () => {
  const h = harness('request');
  choice(h.render()).props.onChange('yes');
  for (const [input, correction] of [
    ['', /enter.*return date/i],
    ['31/11/2026', /real date.*DD\/MM\/YYYY/i],
    ['02/12/2026', /today or a later date/i],
  ] as const) {
    field(h.render(), 'Return by').props.onChangeText(input);
    const tree = h.render();
    assert.match(field(tree, 'Return by').props.error ?? '', correction);
    const request = button(tree, 'Request to borrow');
    assert.equal(request.props.disabled, true);
    request.props.onPress();
    assert.equal(h.actions.length, 0);
  }
});

test('consent is explained beside the request button until the borrower agrees', () => {
  const h = harness('request');
  const requestControls = () => {
    const tree = h.render();
    const find = (node:any):any => {
      const children = (node?.props?.children ?? []).flat(8);
      if (children.some((child:any) => child?.props?.label === 'Request to borrow')) return children;
      for (const child of children) { const result = find(child); if (result) return result; }
    };
    return find(tree);
  };
  const before = requestControls();
  const index = before.findIndex((node:any) => node?.props?.label === 'Request to borrow');
  const message = before[index - 1];
  assert.equal(message.type, 'NativeView');
  assert.equal(message.props.accessibilityLiveRegion, 'polite');
  assert.equal(message.props['aria-live'], 'polite');
  assert.match(JSON.stringify(message.props.children), /choose .I understand./i);
  assert.equal(before[index].props.disabled, true);
  before[index].props.onPress();
  assert.equal(h.actions.length, 0);
  choice(h.render()).props.onChange('yes');
  assert.equal(requestControls()[index - 1].type, 'NativeView');
  assert.doesNotMatch(JSON.stringify(requestControls()), /choose .I understand./i);
  assert.equal(button(h.render(), 'Request to borrow').props.disabled, false);
});

test('same-day return is valid until Melbourne midnight, including a press between renders', () => {
  const h = harness('request');
  field(h.render(), 'Return by').props.onChangeText('03/12/2026');
  choice(h.render()).props.onChange('yes');
  const request = button(h.render(), 'Request to borrow');
  assert.equal(request.props.disabled, false);
  h.setClock('2026-12-03T13:00:00Z');
  request.props.onPress();
  assert.equal(h.actions.length, 0);
  assert.equal(button(h.render(), 'Request to borrow').props.disabled, true);
  field(h.render(), 'Return by').props.onChangeText('04/12/2026');
  button(h.render(), 'Request to borrow').props.onPress();
  assert.deepEqual(h.actions.map(action => action.input.dueOn), ['2026-12-04']);
});

test('lending consent, category and audience selectors request the 48px option height',()=>{
  assert.equal(choice(harness('request').render()).props.minChoiceHeight,48);
  const form=harness('edit').render();
  for(const label of ['Category','Who can see the offer?'])assert.equal(choice(form,label).props.minChoiceHeight,48);
});
for(const [kind,label,value] of [['edit','Description (optional)','Unsubmitted description'],['request','Return by','20/12/2026'],['condition','Condition when returned (optional)','Unsubmitted return note']] as const)test(`actual ${kind} draft survives loading/failure and retains its original revision until explicit review`,()=>{
  const h=harness(kind);field(h.render(),label).props.onChangeText(value);assert.equal(field(h.render(),label).props.value,value);
  if(kind==='request')choice(h.render()).props.onChange('yes');
  h.refresh({loading:true});assert.equal(field(h.render(),label),undefined);h.refresh({loading:false});assert.equal(field(h.render(),label)?.props.value,value);
  h.refresh({error:'offline'});assert.equal(field(h.render(),label),undefined);h.refresh({error:null});assert.equal(field(h.render(),label)?.props.value,value);
  h.access(false);assert.equal(field(h.render(),label),undefined);h.access(true);assert.equal(field(h.render(),label)?.props.value,value);
  if(kind==='request')assert.equal(choice(h.render()).props.value,'yes');
  h.change();const changed=h.render();assert.equal(field(changed,label)?.props.value,value);assert.ok(button(changed,'Review current record'));
  const save=button(changed,kind==='edit'?'Save changes':kind==='request'?'Request to borrow':'I’ve returned it');assert.equal(save.props.disabled,true);
  (save.props.onConfirm??save.props.onPress)();assert.equal(h.actions.length,0);
  button(changed,'Review current record').props.onConfirm();const reviewed=h.render();
  if(kind==='request'){assert.equal(choice(reviewed).props.value,'no');choice(reviewed).props.onChange('yes');}
  const reviewedSave=button(h.render(),kind==='edit'?'Save changes':kind==='request'?'Request to borrow':'I’ve returned it');assert.equal(reviewedSave.props.disabled,false);(reviewedSave.props.onConfirm??reviewedSave.props.onPress)();
  assert.equal(kind==='request'?h.actions[0].input.expectedItemRevision:h.actions[0].expectedRevision,2);
  field(h.render(),label).props.onChangeText(value);h.source();assert.notEqual(field(h.render(),label)?.props.value,value);
  field(h.render(),label).props.onChangeText(value);
  h.actor();assert.notEqual(field(h.render(),label)?.props.value,value);
});
