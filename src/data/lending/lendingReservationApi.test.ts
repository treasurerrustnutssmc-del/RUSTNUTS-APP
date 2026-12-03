import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lendingCommandRpc, lendingItemFromJson, lendingLoanFromJson, lendingResultFromJson } from './lendingApi';
import {
  reservationCardFromJson, reservationDetailFromJson, reservationPageFromJson, reservationPageInput,
  reservationRecordFromJson, reservationResultFromJson,
} from './lendingReservationApi';
import { LendingDateFinalRefusal, LendingRefused, type LendingCommand } from './lendingSession';

const time = '2027-04-02T01:00:00.000Z';
const dates = {pickupOn:'2027-04-03', dueOn:'2027-04-05'};
const card = {id:'item',title:'Wrench',category:'tools',area:'Sunshine',revision:1,createdAt:time};
const terms = {title:'Wrench',description:'One wrench and case.',category:'tools',area:'Sunshine'};
const record = {
  kind:'reservation',id:'loan',itemId:'item',revision:3,state:'date_held', ...dates,
  role:'borrower',visibility:'participant',itemTitle:'Wrench',counterparty:{id:'owner',name:'Owner'},terms,
  acceptedCondition:'Case latch sticks.',acknowledgedAt:null,timing:'pickup_day',pickupBlocked:false,
  actions:['agree_dates','cancel_dates'],createdAt:time,updatedAt:time,endedReason:null,
};
const pointer = {kind:'loan',loanId:'loan',...dates};
const request = {
  operation:'request_dates' as const,requestId:'key',itemId:'item',
  input:{...dates,expectedItemRevision:1,expectedDay:'2027-04-02'},
};
const act = {operation:'accept_dates' as const,requestId:'key',loanId:'loan',expectedRevision:2,input:{expectedDay:'2027-04-02'}};
const receipt = {reservationId:'loan',itemId:'item',revision:3,state:'date_held'};

test('date-search cards expose only the listed item and verify an exact item recheck', () => {
  assert.deepEqual(reservationCardFromJson(card, 'item'),card);
  assert.throws(() => reservationCardFromJson(card, 'other-item'));
  for (const patch of [
    {ownerId:'owner'},{dueOn:dates.dueOn},{conditionNote:'Someone else’s note'},{revision:undefined},
    {category:'unknown'},{title:{counterparty:'Name',...dates}},{area:['Sunshine']},
  ]) assert.throws(() => reservationCardFromJson({...card,...patch}));
});

test('reservation details check the expected loan id and exact fields on records and collected pointers', () => {
  assert.deepEqual(reservationRecordFromJson(record, 'loan'),record);
  assert.deepEqual(reservationDetailFromJson(pointer, 'loan'),pointer);
  assert.deepEqual(reservationDetailFromJson(record, 'loan'),record);
  assert.equal(reservationDetailFromJson(null, 'loan'),null);
  assert.throws(() => reservationDetailFromJson(pointer, 'other-loan'));
  assert.throws(() => reservationDetailFromJson(record, 'other-loan'));
  assert.throws(() => reservationDetailFromJson({...pointer,itemId:'item'}));
  assert.throws(() => reservationDetailFromJson({...pointer,pickupOn:undefined}));
  assert.throws(() => reservationDetailFromJson({...pointer,dueOn:'2027-02-29'}));
  assert.throws(() => reservationRecordFromJson(pointer));
  assert.throws(() => reservationRecordFromJson(null));
  for (const patch of [
    {kind:'loan'}, {pickupOn:undefined}, {pickupOn:'2027-04-06'}, {dueOn:'2027-04-31'}, {revision:undefined},
    {state:'out'}, {actions:['accept']}, {actions:['handover_dates']}, {actions:['agree_dates','agree_dates']}, {timing:'current'},
    {timing:['pickup_day']}, {state:'cancelled'}, {timing:'ended'}, {pickupBlocked:true},
    {dueOn:dates.pickupOn,timing:'after_planned_pickup'}, {role:'owner'}, {role:['borrower']}, {actorId:'borrower'},
    {counterparty:null}, {counterparty:{...record.counterparty,phone:'0400000000'}}, {terms:{...terms,dueOn:dates.dueOn}},
  ]) assert.throws(() => reservationRecordFromJson({...record,...patch}),JSON.stringify(patch));
  assert.throws(() => lendingLoanFromJson(record));
  assert.throws(() => lendingItemFromJson(card));
});

test('settlement keeps only its own accepted condition and closure capability', () => {
  const settlement = {
    ...record, visibility:'settlement', itemTitle:'Item no longer listed',counterparty:null,terms:null,
    acceptedCondition:'',actions:['cancel_dates'],
  };
  assert.deepEqual(reservationRecordFromJson(settlement),settlement);
  assert.equal(reservationRecordFromJson({...settlement,role:'owner',itemTitle:'Wrench',acceptedCondition:'Own note'}).acceptedCondition,'Own note');
  for (const patch of [
    {counterparty:record.counterparty},{terms},{acceptedCondition:record.acceptedCondition},
    {actions:['agree_dates']},{acknowledgedAt:time,pickupBlocked:true},{itemTitle:'Wrench'},
  ]) assert.throws(() => reservationRecordFromJson({...settlement,...patch}));
});

test('date command mapping spells and validates the exact RPCs, target revisions and envelopes', () => {
  assert.deepEqual(lendingCommandRpc(request),{
    name:'request_lending_dates',args:{p_request:'key',p_item:'item',p_input:request.input},
  });
  const inputs = [
    ['accept_dates',{expectedDay:'2027-04-02',conditionNote:'Note'}],
    ['agree_dates',{expectedDay:'2027-04-02'}], ['handover_dates',{expectedDay:'2027-04-03'}],
    ['withdraw_dates',{}],['decline_dates',{}],['cancel_dates',{}],['remove_date_history',{}],
  ] as const;
  for (const [operation,input] of inputs) {
    assert.deepEqual(lendingCommandRpc({...act,operation,input}),{
      name:'act_on_lending_dates',args:{p_request:'key',p_loan:'loan',p_revision:2,p_action:operation,p_input:input},
    });
  }
  assert.deepEqual(lendingCommandRpc(act).args.p_input,act.input);
  for (const changed of [
    {...request,loanId:'guessed-loan'},{...request,expectedRevision:4},{...request,actorId:'pretend'},
    {...request,input:{...request.input,ownerId:'another'}},{...request,input:{...request.input,useDate:'today'}},
    {...request,input:{...request.input,pickupOn:undefined}},{...request,input:{...request.input,dueOn:'2027-04-31'}},
    {...request,input:{...request.input,expectedItemRevision:0}},{...request,input:{...request.input,expectedDay:undefined}},
    {...act,itemId:'guessed-item'},{...act,expectedRevision:undefined},{...act,input:{expectedDay:'tomorrow'}},
    {...act,input:{...act.input,conditionNote:null}},{...act,input:{...act.input,pickupOn:dates.pickupOn}},
    {...act,operation:'agree_dates',input:{...act.input,conditionNote:'Note'}},
    {...act,operation:'handover_dates',input:{}},{...act,operation:'cancel_dates'},
    {...act,operation:'request_date'},{...act,operation:'agree'},
    {...act,input:Object.create({expectedDay:'2027-04-02'})},
    {...request,input:Object.assign(Object.create({expectedDay:'2027-04-02'}),dates,{expectedItemRevision:1})},
  ]) assert.throws(() => lendingCommandRpc(changed as LendingCommand));
});

test('date receipts reject old success, wrong targets, extra values and invalid operation result states', () => {
  assert.deepEqual(reservationResultFromJson(receipt,act),receipt);
  const first = {...receipt,revision:1,state:'date_requested'};
  assert.deepEqual(reservationResultFromJson(first,request),first);
  assert.deepEqual(reservationResultFromJson({removed:true},act),{removed:true});
  assert.deepEqual(reservationResultFromJson({...receipt,state:'out'},{...act,operation:'handover_dates'}),{...receipt,state:'out'});
  for (const raw of [
    {...receipt,loanId:'loan'},{...receipt,reservationId:'elsewhere'},{...receipt,revision:undefined},{...receipt,state:'returned'},
    {...receipt,state:'date_requested'},{...receipt,removed:true},{...receipt,dueOn:dates.dueOn},
    {itemId:'item',loanId:'loan',revision:3,state:'reserved'},{removed:true,revision:3},{removed:false},
  ]) assert.throws(() => reservationResultFromJson(raw,act));
  assert.throws(() => reservationResultFromJson({...first,itemId:'different'},request));
  assert.throws(() => lendingResultFromJson(receipt));
});

test('the exact final refusal tag is only meaningful on dated results', () => {
  const tagged = {refused:'The Melbourne date changed. Refresh and review this action.',final:true};
  assert.throws(() => reservationResultFromJson(tagged,act),LendingDateFinalRefusal);
  assert.throws(() => lendingResultFromJson(tagged), error => error instanceof Error && !(error instanceof LendingRefused));
  assert.throws(() => reservationResultFromJson(tagged,{...act,operation:'accept'}), error => error instanceof Error && !(error instanceof LendingRefused));
  for (const raw of [
    {refused:'Generic failure'},{...tagged,final:false},{...tagged,final:'true'},
    {...tagged,refused:['a reason']},{...tagged,code:'LR001'},{...tagged,reservationId:'loan'},
  ]) assert.throws(() => reservationResultFromJson(raw,act), error => error instanceof Error && !(error instanceof LendingRefused));
});

test('new date pagination defaults and clamps explicit integers and validates supplied cursors', () => {
  for (const [query, limit] of [
    [{},30],[{limit:undefined},30],[{limit:null},30],[{limit:0},1],
    [{limit:-1},1],[{limit:101},100],[{limit:12},12],
  ] as const) assert.deepEqual(reservationPageInput(query, 'demo'),{limit,after:null});
  assert.deepEqual(reservationPageInput({cursor:null}, 'live'),{limit:30,after:null});
  for (const cursor of [
    '', 'invalid','null','[]','{}',JSON.stringify({id:card.id,createdAt:time,actor:'owner'}),
    JSON.stringify({id:card.id,createdAt:'2027-04-31T00:00:00Z'}),JSON.stringify({id:'',createdAt:time}),
    JSON.stringify({id:card.id,createdAt:1}),
  ]) assert.throws(() => reservationPageInput({cursor}, 'demo'),/page is no longer valid/i);
  for (const limit of [NaN,Infinity,1.5]) assert.throws(() => reservationPageInput({limit}, 'demo'));
  const demoCursor = JSON.stringify({id:card.id,createdAt:time});
  const liveCursor = JSON.stringify({id:'00000000-0000-0000-0000-000000000001',createdAt:'2027-04-02T01:00:00.123456+00:00'});
  assert.deepEqual(reservationPageInput({cursor:demoCursor}, 'demo').after,{id:card.id,createdAt:time});
  assert.deepEqual(reservationPageInput({cursor:liveCursor}, 'live').after,JSON.parse(liveCursor));
  assert.throws(() => reservationPageInput({cursor:demoCursor}, 'live'));
});

test('date pages never accept null rows, collected loan pointers or malformed continuation cursors', () => {
  const nextCursor = JSON.stringify({id:record.id,createdAt:time});
  assert.deepEqual(reservationPageFromJson({items:[record],nextCursor},reservationRecordFromJson,'demo'),{items:[record],nextCursor});
  assert.deepEqual(reservationPageFromJson({items:[card],nextCursor:null},r=>reservationCardFromJson(r,card.id),'demo'),{items:[card],nextCursor:null});
  for (const raw of [
    {items:[pointer],nextCursor:null},{items:[null],nextCursor:null},{items:[record],nextCursor:''},
    {items:[record],nextCursor:'not a cursor'}, {items:Array(101).fill(record),nextCursor:null},
    {items:[record],nextCursor:JSON.stringify({id:'another',createdAt:time})},
    {items:[],nextCursor}, {items:[],nextCursor:null,more:true},
  ]) assert.throws(() => reservationPageFromJson(raw,reservationRecordFromJson,'demo'));
});
