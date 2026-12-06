import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';
import type { LendingLoanView } from '../domain/lending';
import { createLendingAuthority, createLendingSessions } from '../data/lending/lendingSession';
import { buildDemoData } from '../data/demoData';
import { createLendingHubState } from '../data/lending/lendingHubState';
import type { LendingDraftCommand } from '../data/lending/lendingSession';
import type { Block } from '../domain/chat';
import { colors } from '../brand';
type Tree={type:any;props:any};
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function host(){let index=0;const slots:any[]=[];const hooks={
  createElement:(type:any,props:any,...children:any[]):Tree=>({type,props:{...props,children}}),
  useState(initial:any){const i=index++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],(value:any)=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},
};return {hooks,render:(fn:()=>Tree)=>{index=0;return fn();}};}
function load(file:string,hooks:any,stubs:Record<string,unknown>,extra=''){
  const url=new URL(`./${file}.tsx`,import.meta.url);const source=readFileSync(url,'utf8')+extra;
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
  const real=createRequire(url);const exports:any={};new Function('require','exports',compiled)((name:string)=>name==='react'?{...hooks,default:hooks}:name==='../ui/primitives'?new Proxy({},{get:(_t,key)=>String(key)}):stubs[name]??real(name),exports);return exports;
}
function find(tree:any,type:string,label?:string):Tree|undefined{if(!tree||typeof tree!=='object')return;if(tree.type===type&&(!label||tree.props.label===label))return tree;
  for(const child of [tree.props?.children??[]].flat(8)){const found=find(child,type,label);if(found)return found;}return undefined;}
function loan(patch:Partial<LendingLoanView>):LendingLoanView{return {id:'loan',itemId:'item',revision:4,state:'reserved',dueOn:'2026-12-10',role:'borrower',visibility:'participant',itemTitle:'Torque kit',counterparty:{id:'owner',name:'Owner'},terms:null,acceptedCondition:'Existing marks',returnCondition:'',receiptCondition:'',acknowledgedAt:null,handedOverAt:null,returnClaimedAt:null,returnedAt:null,endedAt:null,endedReason:null,createdAt:'2026-12-03T00:00:00Z',updatedAt:'2026-12-03T00:00:00Z',timing:'current',actions:['acknowledge','cancel'],...patch};}
function loanHarness(){const h=host();const writes:any[]=[];const opens:any[]=[];let list:LendingLoanView[]=[];const module=load('lending',h.hooks,{
  'react-native':{View:'View'},
  '../data/clubContext':{useClub:()=>({me:{id:'borrower',approval:'approved',status:'full'},today:'2026-12-03'})},
  '../theme':{colors,space:{xs:4}},
  '../data/lending/LendingProvider':{useLendingSubmission:()=>({phase:'idle'})},'../data/reviewMode':{},
  './lendingHooks':{useLendingRead:()=>({data:{items:list,nextCursor:null}})},'./lendingReservations':{},'../ui/ReportBox':{ReportBox:'ReportBox'},
  './lendingBits':{LendingContact:'Contact',useLendingAction:()=>({error:null,run:async(c:any)=>{writes.push(c);}})},
},'\nexport { LoanContent,MyLoans };');return {writes,opens,render:(l:LendingLoanView)=>h.render(()=>module.LoanContent({loan:l})),
  list:(l:LendingLoanView)=>{list=[l];return h.render(()=>module.MyLoans({navigation:{navigate:(...args:any[])=>opens.push(args)}}));}};}

test('return reminder row keeps the agreed date and only opens the existing private loan',()=>{
  const h=loanHarness();const row=find(h.list(loan({state:'out',dueOn:'2026-12-04',actions:['claim_return']})),'ListRow')!;
  const copy=JSON.stringify(row.props.subtitle);
  assert.match(copy,/Return due tomorrow/);assert.match(copy,/04\/12\/2026/);
  assert.equal(row.props.lines,'all');row.props.onPress();
  assert.deepEqual(h.opens,[['LendingLoan',{id:'loan'}]]);assert.deepEqual(h.writes,[]);
});

test('claimed-return row shows waiting or receipt-check wording without changing the loan',()=>{
  for(const role of ['owner','borrower'] as const){
    const h=loanHarness();const row=find(h.list(loan({state:'return_claimed',role,actions:role==='owner'?['confirm_return']:['withdraw_return_claim']})),'ListRow')!;
    assert.match(JSON.stringify(row.props.subtitle),role==='owner'?/confirm only when received/:/waiting for receipt/);
    assert.deepEqual(h.writes,[]);
  }
});

function requestedGear(){
  const now='2026-12-03T00:00:00Z';let n=0;
  const members=buildDemoData(new Date(now)).members.map(m=>({...m,postingRulesAcceptedOn:'2026-12-03'}));
  const hub=createLendingHubState({now:()=>now,newId:()=>`id-${++n}`,sha256:async s=>s});
  const owner='m-torque',borrower='m-spanner',itemId='lending-demo-camping';
  const as=(id:string,blocks:Block[]=[])=>hub.setContext({me:members.find(m=>m.id===id)!,members,
    authIds:members.map(m=>m.id),blocks,reports:[],today:'2026-12-03'});
  const write=(actor:string,cmd:LendingDraftCommand)=>{as(actor);return hub.store.execute({...cmd,requestId:`key-${++n}`},()=>{});};
  const request=(actor:string)=>write(actor,{operation:'request_loan',itemId,input:{dueOn:'2026-12-12',expectedItemRevision:1}});
  const rename=(title:string)=>{
    as(owner);
    const item=hub.store.getItem(itemId)!;
    return write(owner,{operation:'update_item',itemId,expectedRevision:item.revision,
      input:{title,description:item.description,area:item.area,category:item.category,state:item.state,audienceChapterId:item.audienceChapterId}});
  };
  return {hub,as,write,request,rename,owner,borrower,itemId};
}
for(const role of ['owner','borrower'] as const)test(`edited offer gives the ${role} a close, review and request-again path`,async()=>{
  const f=requestedGear();const id=(await f.request(f.borrower)).loanId!;
  await f.rename('Updated tent and groundsheet');
  f.as(f[role]);const view=f.hub.store.getLoan(id)!;
  assert.deepEqual(view.actions,[role==='owner'?'decline':'withdraw']);
  const tree=loanHarness().render(view);
  const copy=find(tree,'Card')!.props.children.filter((child:Tree|null)=>child?.type==='Body').map((body:Tree)=>body.props.children.join(' ')).join(' ');
  assert.match(copy,role==='owner'?/decline.{0,80}borrower/i:/withdraw.{0,80}review/i);
  assert.match(copy,/review.{0,80}new request/i);
  assert.doesNotMatch(copy,/owner needs to accept|record the condition before accepting/i);
});
for(const cause of ['paused','reserved'] as const)test(`a ${cause} offer does not assert that its details changed`,async()=>{
  const f=requestedGear();const id=(await f.request(f.borrower)).loanId!;
  if(cause==='paused')await f.write(f.owner,{operation:'set_item_state',itemId:f.itemId,expectedRevision:1,input:{state:'paused'}});
  else {
    const other=(await f.request('m-chook')).loanId!;
    await f.write(f.owner,{operation:'accept',loanId:other,expectedRevision:1,input:{}});
  }
  f.as(f.owner);const view=f.hub.store.getLoan(id)!;
  assert.deepEqual(view.actions,['decline']);
  const copy=JSON.stringify(loanHarness().render(view));
  assert.match(copy,/cannot accept|can’t accept|unavailable/i);
  assert.doesNotMatch(copy,/item details (have )?changed|item was edited|permanently/i);
  f.as(f.borrower);
  const borrower=JSON.stringify(loanHarness().render(f.hub.store.getLoan(id)!));
  assert.doesNotMatch(borrower,/nothing is reserved|nothing has been reserved|item was edited/i);
});
test('history row and loan heading retain the accepted title after rename and redact it after a block',async()=>{
  const f=requestedGear();const id=(await f.request(f.borrower)).loanId!;
  for(const [actor,operation,expectedRevision] of [
    [f.owner,'accept',1],[f.borrower,'acknowledge',2],[f.owner,'handover',3],[f.owner,'confirm_return',4],
  ] as const)await f.write(actor,{operation,loanId:id,expectedRevision,input:{}});
  const accepted=f.hub.store.getLoan(id)!.terms!.title;
  await f.rename('Renamed catalogue kit');
  for(const blocked of [false,true]){
    f.as(f.borrower,blocked?[{blockerId:f.owner,blockedId:f.borrower}]:[]);
    const history=f.hub.store.listMyLoans({scope:'history'}).items[0];
    const detail=f.hub.store.getLoan(id)!;
    const label=blocked?'Item no longer listed':accepted;
    const row=find(loanHarness().list(history),'ListRow')!;
    assert.equal(row.props.title,label);
    const tree=loanHarness().render(detail);
    assert.deepEqual(find(tree,'H2')!.props.children,[label]);
    if(blocked){
      assert.equal(detail.terms,null);
      assert.equal(JSON.stringify(tree).includes(accepted),false);
      assert.equal(JSON.stringify(tree).includes('Renamed catalogue kit'),false);
    }
  }
  f.as('m-chook');assert.equal(f.hub.store.getLoan(id),null);
});
test('real loan screen asks borrower agreement and sends its exact revision without implying handover',async()=>{
  const h=loanHarness();const tree=h.render(loan({}));assert.equal(find(tree,'ConfirmButton','Handed over'),undefined);
  find(tree,'ConfirmButton','Agree to collect')!.props.onConfirm();await tick();assert.deepEqual(h.writes,[{operation:'acknowledge',loanId:'loan',expectedRevision:4,input:{}}]);
});
test('real return screen separates borrower claim from owner receipt with attributed condition input',async()=>{
  const h=loanHarness();const l=loan({state:'out',actions:['claim_return'],role:'borrower'});let tree=h.render(l);
  find(tree,'Field','Condition when returned (optional)')!.props.onChangeText('Case has a new scratch');tree=h.render(l);
  assert.equal(find(tree,'ConfirmButton','Confirm received back'),undefined);find(tree,'ConfirmButton','I’ve returned it')!.props.onConfirm();await tick();
  assert.equal(h.writes[0].operation,'claim_return');assert.equal(h.writes[0].input.conditionNote,'Case has a new scratch');
  const owner=loanHarness().render(loan({state:'return_claimed',role:'owner',actions:['confirm_return']}));assert.ok(find(owner,'ConfirmButton','Confirm received back'));
});
test('real settlement screen shows only supplied own note and no contact or collection control',()=>{
  const h=loanHarness();const tree=h.render(loan({visibility:'settlement',counterparty:null,terms:null,acceptedCondition:'',returnCondition:'My return note',state:'out',actions:['claim_return','remove_my_history']}));
  assert.equal(find(tree,'Contact'),undefined);assert.equal(find(tree,'ConfirmButton','Agree to collect'),undefined);assert.ok(find(tree,'ConfirmButton','Remove my unresolved record'));
  const copy=JSON.stringify(tree);assert.match(copy,/My return note/);assert.doesNotMatch(copy,/Existing marks/);
});
test('real pending UI reconciles the retained key without loading a removed source, and stale completion cannot navigate',async()=>{
  const h=host();const sessions=createLendingSessions();const session=sessions.get('owner','demo');const authority=createLendingAuthority();authority.update('owner',true,'demo');
  const receipts=new Map();let calls=0;const write=async(c:any)=>{calls++;if(!receipts.has(c.requestId)){receipts.set(c.requestId,{removed:true});throw new Error('reply lost');}return receipts.get(c.requestId);};
  await session.submit({operation:'accept',loanId:'gone',expectedRevision:2,input:{conditionNote:'Private'}},()=> 'original',authority.capture('owner','demo'),write);
  let value:any;const opens:any[]=[];const renderValue=()=>{const guard=authority.capture('owner','demo');return{session,capture:()=>{guard();return guard;},submit:()=>session.submit(undefined,()=> 'wrong',guard,write)};};value=renderValue();
  const module=load('lendingBits',h.hooks,{'@react-navigation/native':{useNavigation:()=>({popTo:(...args:any[])=>opens.push(args)})},
    '../data/clubContext':{useClub:()=>({})},'../data/chat/ChatProvider':{useChat:()=>({})},
    '../data/lending/LendingProvider':{useLending:()=>value,useLendingSubmission:()=>session.snapshot()},'./lendingHooks':{useLendingPresent:()=>()=>true}});
  find(h.render(()=>module.LendingPending()),'Button','Check this action')!.props.onPress();await tick();assert.equal(calls,2);assert.equal(session.snapshot().phase,'complete');
  const done=h.render(()=>module.LendingPending());authority.update('owner',false,'demo');authority.update('owner',true,'demo');find(done,'Button','Back to my borrowing')!.props.onPress();assert.equal(opens.length,0);assert.equal(session.snapshot().phase,'complete');
  value=renderValue();find(h.render(()=>module.LendingPending()),'Button','Back to my borrowing')!.props.onPress();assert.deepEqual(opens,[['MyLoans']]);assert.equal(session.snapshot().phase,'idle');
});
