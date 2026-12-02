import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lendingItemFromJson, lendingLoanFromJson, lendingPageFromJson, lendingResultFromJson, lendingCommandRpc } from './lendingApi';
import { LendingRefused } from './lendingSession';
const time='2026-12-03T01:00:00Z';
const item={id:'item',ownerId:'owner',category:'tools',title:'Wrench',description:'One kit',area:'Sunshine',audienceChapterId:'west',state:'listed',revision:1,createdAt:time,updatedAt:time,takenDownAt:null,available:true};
const loan={id:'loan',itemId:'item',revision:2,state:'out',dueOn:'2026-12-10',role:'borrower',visibility:'settlement',itemTitle:'Item no longer listed',counterparty:null,terms:null,
  acceptedCondition:'',returnCondition:'Case returned',receiptCondition:'',acknowledgedAt:time,handedOverAt:time,returnClaimedAt:null,returnedAt:null,endedAt:null,endedReason:null,createdAt:time,updatedAt:time,timing:'current',actions:['claim_return']};
test('catalogue parser refuses private fields, absent values and invalid state/revision',()=>{
  assert.equal(lendingItemFromJson(item)?.title,'Wrench');assert.equal(lendingItemFromJson(null),null);
  for(const patch of [{borrowerId:'secret'},{dueOn:'2026-12-10'},{condition:'private'},{revision:0},{revision:1.1},{state:'returned'},{available:'yes'},{title:undefined}])
    assert.throws(()=>lendingItemFromJson({...item,...patch}));
});
test('settlement parser enforces counterpart redaction instead of accepting a full loan row',()=>{
  assert.equal(lendingLoanFromJson(loan)?.returnCondition,'Case returned');
  for(const patch of [{ownerId:'secret'},{counterparty:{id:'owner',name:'Hidden'}},{acceptedCondition:'Hidden owner note'},{receiptCondition:'Hidden owner receipt'},
    {terms:{title:'Hidden title',description:'private',area:'private',category:'tools'}},{dueOn:'2026-02-30'},{actions:['invented']},{state:'available'}])
    assert.throws(()=>lendingLoanFromJson({...loan,...patch}));
  assert.throws(()=>lendingLoanFromJson({...loan,role:'owner',returnCondition:'hidden borrower note'}));
});
test('participant parser allows only bounded named parties and terms',()=>{
  const full={...loan,visibility:'participant',counterparty:{id:'owner',name:'Owner'},acceptedCondition:'Latch sticks',terms:{title:'Wrench',description:'One kit',area:'Sunshine',category:'tools'}};
  assert.equal(lendingLoanFromJson(full)?.counterparty?.id,'owner');
  assert.throws(()=>lendingLoanFromJson({...full,counterparty:{...full.counterparty,email:'private@example.invalid'}}));
  assert.throws(()=>lendingLoanFromJson({...full,terms:{...full.terms,phone:'0400000000'}}));
});
test('pages are bounded and never silently discard malformed records',()=>{
  assert.equal(lendingPageFromJson({items:[item],nextCursor:null},lendingItemFromJson).items.length,1);
  for(const raw of [{items:[null],nextCursor:null},{items:Array(101).fill(item),nextCursor:null},{items:[item],nextCursor:42}])assert.throws(()=>lendingPageFromJson(raw,lendingItemFromJson));
});
test('minimal outcomes cannot return raw input or resurrect a removed result',()=>{
  assert.deepEqual(lendingResultFromJson({removed:true}),{removed:true});
  assert.deepEqual(lendingResultFromJson({itemId:'item',revision:2,state:'paused'}),{itemId:'item',revision:2,state:'paused'});
  assert.throws(()=>lendingResultFromJson({removed:true,itemId:'private'}));
  assert.throws(()=>lendingResultFromJson({itemId:'item',input:{conditionNote:'private'}}));
  assert.throws(()=>lendingResultFromJson({refused:'Source changed'}),LendingRefused);
});
test('command mapping preserves exact immutable receipt key, source revision and body',()=>{
  assert.deepEqual(lendingCommandRpc({requestId:'key',operation:'accept',loanId:'loan',expectedRevision:2,input:{conditionNote:'Latch sticks'}}),
    {name:'act_on_lending_loan',args:{p_request:'key',p_loan:'loan',p_revision:2,p_action:'accept',p_input:{conditionNote:'Latch sticks'}}});
  assert.deepEqual(lendingCommandRpc({requestId:'key',operation:'request_loan',itemId:'item',input:{dueOn:'2026-12-10',expectedItemRevision:1}}),
    {name:'request_lending_loan',args:{p_request:'key',p_item:'item',p_input:{dueOn:'2026-12-10',expectedItemRevision:1}}});
  assert.throws(()=>lendingCommandRpc({requestId:'key',operation:'handover',input:{}}));
});

test('enum-shaped arrays cannot bypass settlement redaction or enter item/result state',()=>{
  assert.throws(()=>lendingLoanFromJson({...loan,role:['borrower'],acceptedCondition:'Hidden owner note',receiptCondition:'Hidden receipt'}));
  assert.throws(()=>lendingLoanFromJson({...loan,visibility:['settlement'],counterparty:{id:'owner',name:'Hidden owner'},acceptedCondition:'Hidden owner note',terms:{title:'Hidden',description:'Secret',area:'',category:'tools'}}));
  for(const key of ['role','visibility','state','timing'] as const)assert.throws(()=>lendingLoanFromJson({...loan,[key]:[loan[key]]}));
  assert.throws(()=>lendingItemFromJson({...item,state:['listed']}));
  assert.throws(()=>lendingResultFromJson({itemId:'item',revision:1,state:['listed']}));
});

test('commands reject unrelated source fields and operation-specific input before dispatch',()=>{
  const create={requestId:'key',operation:'create_item' as const,input:{category:'tools',title:'Wrench',description:'',area:'',audienceChapterId:null,state:'paused'}};
  for(const extra of [{loanId:'private-loan'},{itemId:'unrelated-item'},{expectedRevision:42}])assert.throws(()=>lendingCommandRpc({...create,...extra}));
  assert.throws(()=>lendingCommandRpc({...create,input:{...create.input,conditionNote:'Unexpected'}}));
  assert.throws(()=>lendingCommandRpc({requestId:'key',operation:'update_item',itemId:'item',loanId:'private-loan',expectedRevision:1,input:create.input}));
  assert.throws(()=>lendingCommandRpc({requestId:'key',operation:'request_loan',itemId:'item',expectedRevision:1,input:{dueOn:'2026-12-10',expectedItemRevision:1}}));
  assert.throws(()=>lendingCommandRpc({requestId:'key',operation:'accept',itemId:'item',loanId:'loan',expectedRevision:1,input:{}}));
  assert.throws(()=>lendingCommandRpc({requestId:'key',operation:'handover',loanId:'loan',expectedRevision:1,input:{conditionNote:'Unexpected'}}));
  assert.throws(()=>lendingCommandRpc({requestId:'key',operation:'set_item_state',itemId:'item',expectedRevision:1,input:{state:'paused',title:'Replacement'}}));
  assert.equal(lendingCommandRpc(create).name,'create_lending_item');
});
