import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Member } from './types';
import {
  itemProblem, loanRequestProblem, loanActionProblem, applyLoanAction, catalogueItem, loanView,
  setItemState, eraseLendingAccount, defaultLendingDue, cleanLendingItem, newLoan, legacyVisibleLoan,
  type LendingContext, type LendingItem, type LendingItemInput, type LendingLoan, type LendingStoredLoan, type LoanAction,
} from './lending';

const now = '2026-12-03T01:00:00.000Z';
const member = (id: string, patch: Partial<Member> = {}): Member => ({ id, chapterId: 'west', fullName: id,
  roadName: null, status: 'full', approval: 'approved', joinedOn: null, patchedOn: null, fngStartedOn: null,
  bio: null, sharePhone: false, appliedOn: null, onHiatus: false, ...patch });
const members = [member('owner'), member('borrower'), member('other'), member('board')];
const ctx = (id = 'borrower', patch: Partial<LendingContext> = {}): LendingContext => ({ me: members.find(m => m.id === id) ?? null,
  members, authIds: members.map(m => m.id), blocks: [], reports: [], today: '2026-12-03', ...patch });
const input = (patch: Partial<LendingItemInput> = {}): LendingItemInput => ({ category: 'tools', title: 'Torque wrench',
  description: 'One wrench and its case.', area: 'Sunshine', audienceChapterId: 'west', state: 'listed', ...patch });
const item = (patch: Partial<LendingItem> = {}): LendingItem => ({ ...input(), id: 'item', ownerId: 'owner', revision: 1,
  createdAt: now, updatedAt: now, takenDownAt: null, ...patch });
const loan = (patch: Partial<LendingLoan> = {}): LendingLoan => ({ id: 'loan', itemId: 'item', ownerId: 'owner', borrowerId: 'borrower',
  state: 'requested', dueOn: '2026-12-10', itemRevision: 1, revision: 1, terms: null, acceptedCondition: '', returnCondition: '', receiptCondition: '',
  ownerVisible: true, borrowerVisible: true, acceptedAt: null, acknowledgedAt: null, handedOverAt: null, returnClaimedAt: null,
  returnClaimWithdrawnAt: null, returnedAt: null, endedAt: null, endedReason: null, createdAt: now, updatedAt: now, ...patch });
const problem = (actor: string, state: LendingLoan['state'], action: LoanAction, patch: Partial<LendingLoan> = {}) =>
  loanActionProblem(ctx(actor), item(), loan({ state, ...patch }), action, {}, [loan({ state, ...patch })]);

test('items use current approved non-Family auth and explicit owner consent', () => {
  assert.equal(itemProblem(ctx('owner'), input()), null);
  for (const me of [null, member('owner', { status: 'family' }), member('owner', { approval: 'suspended' })]) assert.ok(itemProblem(ctx('owner', { me }), input()));
  assert.ok(itemProblem(ctx('owner', { authIds: [] }), input()));
  assert.ok(itemProblem(ctx('owner', { me: member('owner', { postingRulesAcceptedOn: null }) }), input()));
  assert.equal(itemProblem(ctx('owner', { me: member('owner', { status: 'legacy' }) }), input()), null);
  assert.ok(itemProblem(ctx(), input(), item()));
  assert.equal(cleanLendingItem(input({ title: '  🔧  ', area: '  ' })).title, '🔧');
  assert.equal(cleanLendingItem(input({ area: '  ' })).area, '');
  assert.equal(itemProblem(ctx('owner'), input({ title: '🔧'.repeat(80) })), null);
  for (const bad of [input({ title: '🔧'.repeat(81) }), input({ title: ' ' }), input({ description: 'a'.repeat(1001) }),
    input({ area: 'a'.repeat(61) }), input({ audienceChapterId: 'north' }), { ...input(), borrowerId: 'other' }, { ...input(), state:['listed'] }]) assert.ok(itemProblem(ctx('owner'), bad));
});

test('a request derives borrower, never reserves, and cannot silently reuse an edited item', () => {
  const request = { dueOn: '2026-12-10', expectedItemRevision: 1 };
  assert.equal(loanRequestProblem(ctx(), item(), request, []), null);
  assert.ok(loanRequestProblem(ctx('owner'), item(), request, []));
  assert.ok(loanRequestProblem(ctx(), item(), { ...request, borrowerId: 'other' }, []));
  assert.ok(loanRequestProblem(ctx(), item({ revision: 2 }), request, []));
  assert.ok(loanRequestProblem(ctx(), item(), request, [loan()]));
  assert.equal(loanRequestProblem(ctx('other'), item(), request, [loan()]), null);
  const created = newLoan(ctx(), item(), request, 'new', now);
  assert.equal(created.borrowerId, 'borrower'); assert.equal(created.state, 'requested');
  assert.equal(catalogueItem(ctx(), item(), [created])?.available, true);
});

test('due dates are real Melbourne dates today or later with a seven day default and no fixed horizon', () => {
  assert.equal(defaultLendingDue('2026-12-03T12:59:59Z'), '2026-12-10');
  assert.equal(defaultLendingDue('2026-12-03T13:00:00Z'), '2026-12-11');
  for (const dueOn of ['2026-12-03', '2028-02-29', '9999-12-31']) assert.equal(loanRequestProblem(ctx(), item(), { dueOn, expectedItemRevision: 1 }, []), null);
  for (const dueOn of ['2026-12-02', '2027-02-29', '2026-02-30', 'infinity', '0000-01-01']) assert.ok(loanRequestProblem(ctx(), item(), { dueOn, expectedItemRevision: 1 }, []));
});

test('all custody transitions require the correct actor and current state', () => {
  const allowed: [string, LendingLoan['state'], LoanAction, Partial<LendingLoan>?][] = [
    ['borrower','requested','withdraw'], ['owner','requested','decline'], ['owner','requested','accept'],
    ['borrower','reserved','acknowledge'], ['owner','reserved','cancel'], ['borrower','reserved','cancel'],
    ['owner','reserved','handover',{acknowledgedAt:now}], ['borrower','out','claim_return'],
    ['borrower','return_claimed','withdraw_return_claim'], ['owner','out','confirm_return'], ['owner','return_claimed','confirm_return'],
    ['owner','returned','remove_my_history'], ['borrower','withdrawn','remove_my_history'],
  ];
  for (const [actor,state,action,patch] of allowed) assert.equal(problem(actor,state,action,patch), null, `${actor} ${state} ${action}`);
  for (const [,state,action,patch] of allowed) assert.ok(problem('other',state,action,patch), `outsider ${action}`);
  for (const [actor,state,action,patch] of allowed.filter(x => !['cancel','remove_my_history'].includes(x[2])))
    assert.ok(problem(actor === 'owner' ? 'borrower' : 'owner',state,action,patch), `wrong participant ${action}`);
  assert.ok(problem('owner','reserved','handover')); assert.ok(problem('owner','out','cancel'));
  assert.ok(problem('borrower','out','remove_my_history')); assert.ok(problem('owner','returned','handover'));
});

test('acceptance freezes terms and condition, acknowledgement precedes physical handover', () => {
  const accepted = applyLoanAction(ctx('owner'), item(), loan(), 'accept', { conditionNote: 'Case latch sticks.' }, [loan()], now);
  assert.equal(accepted.loan.state, 'reserved'); assert.equal(accepted.loan.acknowledgedAt, null);
  assert.equal(accepted.loan.acceptedCondition, 'Case latch sticks.'); assert.equal(accepted.loan.terms?.title, 'Torque wrench');
  assert.equal(catalogueItem(ctx(), accepted.item, [accepted.loan])?.available, false);
  const acknowledged = applyLoanAction(ctx(), accepted.item, accepted.loan, 'acknowledge', {}, [accepted.loan], now);
  assert.equal(acknowledged.loan.acknowledgedAt, now); assert.equal(acknowledged.loan.handedOverAt, null);
  const handed = applyLoanAction(ctx('owner'), acknowledged.item, acknowledged.loan, 'handover', {}, [acknowledged.loan], now);
  assert.equal(handed.loan.state, 'out'); assert.equal(handed.loan.handedOverAt, now);
  assert.ok(loanActionProblem(ctx('owner'), item({ revision:2 }), loan(), 'accept', {}, [loan()]));
  assert.ok(loanActionProblem(ctx('owner'), item(), loan({ dueOn:'2026-12-02' }), 'accept', {}, []));
  assert.ok(loanActionProblem(ctx('owner'), item(), loan(), 'accept', { dueOn:'2026-12-11' }, []));
});

test('one active custody slot prevents another acceptance and item substitution', () => {
  const active = loan({ id:'active', borrowerId:'other', state:'out' });
  assert.ok(loanActionProblem(ctx('owner'), item(), loan(), 'accept', {}, [loan(),active]));
  assert.ok(itemProblem(ctx('owner'), input({title:'Trailer'}), item(), [active]));
  const paused = setItemState(ctx('owner'), item(), [active], 'paused', now);
  assert.equal(paused.item.state, 'paused'); assert.equal(paused.loans[0].state, 'out');
  assert.equal(loanView(ctx('owner'),item(),loan(),[loan(),active])?.actions.includes('accept'),false);
});

test('claimed or overdue returns never free an item; actual receipt pauses it', () => {
  const out = loan({state:'out', dueOn:'2026-12-01'});
  assert.equal(catalogueItem(ctx(), item(), [out])?.available, false);
  assert.equal(loanView(ctx(), item(), out)?.timing, 'overdue');
  const claim = applyLoanAction(ctx(), item(), out, 'claim_return', {conditionNote:'Returned with scratched case.'}, [out], now);
  assert.equal(claim.loan.state,'return_claimed'); assert.equal(catalogueItem(ctx(),item(),[claim.loan])?.available,false);
  const withdrawn = applyLoanAction(ctx(), item(), claim.loan, 'withdraw_return_claim', {}, [claim.loan], now);
  assert.equal(withdrawn.loan.state,'out'); assert.equal(withdrawn.loan.returnCondition,''); assert.equal(withdrawn.loan.returnClaimWithdrawnAt,now);
  const received = applyLoanAction(ctx('owner'),item(),claim.loan,'confirm_return',{conditionNote:'Received; inspect latch.'},[claim.loan],now);
  assert.equal(received.loan.state,'returned'); assert.equal(received.item.state,'paused'); assert.equal(received.loan.receiptCondition,'Received; inspect latch.');
  assert.equal(applyLoanAction(ctx('owner'),item({state:'archived'}),out,'confirm_return',{},[out],now).item.state,'archived');
});

test('archive cancels only uncollected commitments, while pause preserves a permitted handover', () => {
  const rows = [loan(),loan({id:'reserved',state:'reserved'}),loan({id:'out',state:'out'}),loan({id:'claim',state:'return_claimed'})];
  const archived = setItemState(ctx('owner'),item(),rows,'archived',now);
  assert.deepEqual(archived.loans.map(l=>l.state),['cancelled','cancelled','out','return_claimed']);
  assert.throws(()=>setItemState(ctx('owner'),archived.item,archived.loans,'listed',now));
  assert.equal(loanActionProblem(ctx('owner'),item({state:'paused'}),loan({state:'reserved',acknowledgedAt:now}),'handover',{},[]),null);
  assert.ok(loanActionProblem(ctx('owner'),item({state:'paused'}),loan(),'accept',{},[]));
});

test('catalogue projection never exposes borrower, due date, notes or request count', () => {
  const view = catalogueItem(ctx('other'),item(),[loan({state:'out',acceptedCondition:'private'})]);
  assert.ok(view); assert.equal(view.available,false);
  assert.deepEqual(Object.keys(view).sort(), ['area','audienceChapterId','available','category','createdAt','description','id','ownerId','revision','state','takenDownAt','title','updatedAt'].sort());
});

for (const restriction of ['forward block','reverse block','report','chapter','borrower suspended','owner Family','deleted owner','taken down'] as const) {
  test(`${restriction} hides catalogue and counterpart observations but keeps truthful settlement`, () => {
    let c=ctx(); let i=item();
    if(restriction==='forward block') c={...c,blocks:[{blockerId:'borrower',blockedId:'owner'}]};
    if(restriction==='reverse block') c={...c,blocks:[{blockerId:'owner',blockedId:'borrower'}]};
    if(restriction==='report') c={...c,reports:[{targetId:'item',reporterId:'borrower'}]};
    if(restriction==='chapter') c={...c,me:member('borrower',{chapterId:'north'}),members:c.members.map(m=>m.id==='borrower'?member('borrower',{chapterId:'north'}):m)};
    if(restriction==='borrower suspended') c=ctx('owner',{members:members.map(m=>m.id==='borrower'?member('borrower',{approval:'suspended'}):m)});
    if(restriction==='owner Family') c={...c,members:members.map(m=>m.id==='owner'?member('owner',{status:'family'}):m)};
    if(restriction==='deleted owner') {c={...c,authIds:['borrower','other','board']}; i=item({ownerId:null,state:'archived',title:'Item no longer listed',description:'',area:''});}
    if(restriction==='taken down') i=item({takenDownAt:now});
    const l=loan({ownerId:i.ownerId,state:'out',acceptedCondition:'owner note',returnCondition:'borrower note'});
    const v=loanView(c,i,l); assert.ok(v); assert.equal(v.visibility,'settlement'); assert.equal(v.counterparty,null);
    if(c.me?.id==='owner') {assert.equal(v.acceptedCondition,'owner note');assert.equal(v.returnCondition,'');}
    else {assert.equal(v.acceptedCondition,'');assert.equal(v.returnCondition,'borrower note');}
    assert.equal(loanActionProblem(c,i,l,c.me?.id==='owner'?'confirm_return':'claim_return',{},[l]),null);
    assert.ok(loanActionProblem(c,i,{...l,state:'reserved',acknowledgedAt:now},c.me?.id==='owner'?'handover':'acknowledge',{},[l]));
    if(c.me?.id!=='owner') assert.equal(catalogueItem(c,i,[l]),null);
  });
}

test('the actor loses every loan projection on suspension, Family status or account deletion', () => {
  for (const c of [ctx('borrower',{me:member('borrower',{approval:'suspended'})}),ctx('borrower',{me:member('borrower',{status:'family'})}),ctx('borrower',{authIds:['owner']})]) {
    assert.equal(loanView(c,item(),loan({state:'out'})),null);assert.ok(loanActionProblem(c,item(),loan({state:'out'}),'claim_return',{},[]));
  }
  assert.equal(loanView(ctx('board'),item(),loan()),null);
});

test('history removal clears only the actor view and authored observations', () => {
  const finished=loan({state:'returned',acceptedCondition:'owner note',returnCondition:'borrower note',receiptCondition:'owner received'});
  const removed=applyLoanAction(ctx(),item(),finished,'remove_my_history',{},[finished],now);
  assert.equal(removed.loan.borrowerVisible,false);assert.equal(removed.loan.returnCondition,'');
  assert.equal(removed.loan.acceptedCondition,'owner note');assert.equal(loanView(ctx(),item(),removed.loan),null);
  assert.equal(loanView(ctx('owner'),item(),removed.loan)?.acceptedCondition,'owner note');
});

test('account erasure anonymises actual custody without inventing a return', () => {
  const rows=[loan(),loan({id:'reserved',state:'reserved'}),loan({id:'out',state:'out',acceptedCondition:'owner note',returnCondition:'borrower note'})];
  const erased=eraseLendingAccount('borrower',[item()],rows,now);
  assert.deepEqual(erased.loans.map(l=>l.state),['cancelled','cancelled','out']);
  assert.equal(erased.loans[2].borrowerId,null);assert.equal(erased.loans[2].returnCondition,'');assert.equal(erased.loans[2].acceptedCondition,'owner note');
  assert.equal(erased.items[0].title,'Torque wrench');assert.equal(catalogueItem(ctx('owner'),erased.items[0],erased.loans)?.available,false);
  const ownerErased=eraseLendingAccount('owner',[item()],rows,now);
  assert.equal(ownerErased.items[0].ownerId,null);assert.equal(ownerErased.items[0].description,'');assert.equal(ownerErased.items[0].state,'archived');
  const unresolved=ownerErased.loans.find(l=>l.id==='out')!;
  assert.equal(unresolved.state,'out');assert.equal(unresolved.acceptedCondition,'');assert.equal(unresolved.ownerId,null);
  const removed=applyLoanAction(ctx(),ownerErased.items[0],unresolved,'remove_my_history',{},[unresolved],now);
  assert.equal(removed.loan.state,'out');assert.equal(removed.loan.borrowerVisible,false);
});

test('settlement without new text does not require posting consent; new observations do', () => {
  const c=ctx('owner',{me:member('owner',{postingRulesAcceptedOn:null})});const l=loan({state:'out'});
  assert.equal(loanActionProblem(c,item(),l,'confirm_return',{},[l]),null);
  assert.ok(loanActionProblem(c,item(),l,'confirm_return',{conditionNote:'New observation'},[l]));
  assert.ok(loanActionProblem(ctx('owner'),item(),l,'confirm_return',{conditionNote:'x'.repeat(501)},[l]));
  assert.ok(loanActionProblem(ctx('owner'),item(),l,'confirm_return',{ownerId:'other'},[l]));
});

test('legacy projection and actions hide dated rows until physical handover', () => {
  const dated = {...loan(), pickupOn:'2026-12-08'};
  for (const state of ['date_requested', 'date_held', 'withdrawn', 'declined', 'cancelled'] as const) {
    const row = {...dated, state};
    assert.equal(loanView(ctx(),item(),row,[row]), null);
    assert.equal(legacyVisibleLoan(row), false);
    assert.ok(loanActionProblem(ctx(),item(),row,'remove_my_history',{},[row]));
    assert.throws(() => applyLoanAction(ctx(),item(),row,'remove_my_history',{},[row],now));
  }
  assert.equal(legacyVisibleLoan(loan()), true);
  assert.equal(legacyVisibleLoan({...dated,state:'date_held',handedOverAt:now}), false);
  const collected = {...dated,state:'out' as const,acknowledgedAt:now,handedOverAt:now};
  assert.equal(legacyVisibleLoan(collected), true);
  const before = loan({state:'out',acknowledgedAt:now,handedOverAt:now});
  const expected = {
    id:'loan',itemId:'item',revision:1,state:'out',dueOn:'2026-12-10',role:'borrower',visibility:'participant',
    itemTitle:'Torque wrench',counterparty:{id:'owner',name:'owner'},terms:null,acceptedCondition:'',returnCondition:'',
    receiptCondition:'',acknowledgedAt:now,handedOverAt:now,returnClaimedAt:null,returnedAt:null,endedAt:null,endedReason:null,
    createdAt:now,updatedAt:now,timing:'current',actions:['claim_return'],
  };
  assert.equal(JSON.stringify(loanView(ctx(),item(),before)),JSON.stringify(expected));
  assert.equal(JSON.stringify(loanView(ctx(),item(),collected,[collected])),JSON.stringify(expected));
  assert.equal(JSON.stringify(catalogueItem(ctx(),item(),[collected])),JSON.stringify(catalogueItem(ctx(),item(),[before])));
  const claim = applyLoanAction(ctx(),item(),collected,'claim_return',{conditionNote:'Case intact'},[collected],now);
  assert.equal(claim.loan.pickupOn, dated.pickupOn);
  const receipt = applyLoanAction(ctx('owner'),claim.item,claim.loan,'confirm_return',{},[claim.loan],now);
  assert.equal(receipt.loan.pickupOn, dated.pickupOn);
  assert.equal(receipt.loan.state, 'returned');
  assert.equal(receipt.item.state, 'paused');
});

test('immediate availability, request and approval account for held dates and the independent custody slot', () => {
  const future: LendingStoredLoan = {...loan({id:'hold',dueOn:'2026-12-10'}), state:'date_held', pickupOn:'2026-12-08'};
  const request = {dueOn:'2026-12-08',expectedItemRevision:1};
  assert.equal(catalogueItem(ctx(),item(),[future])?.available, true);
  assert.equal(catalogueItem(ctx(),item(),[{...future,pickupOn:'2026-12-03'}])?.available, false);
  assert.equal(JSON.stringify(catalogueItem(ctx(),item(),[future])),
    `{"id":"item","ownerId":"owner","category":"tools","title":"Torque wrench","description":"One wrench and its case.","area":"Sunshine","audienceChapterId":"west","state":"listed","revision":1,"createdAt":"${now}","updatedAt":"${now}","takenDownAt":null,"available":true}`);
  assert.ok(loanRequestProblem(ctx(),item(),request,[future]));
  assert.equal(loanRequestProblem(ctx(),item(),{...request,dueOn:'2026-12-07'},[future]), null);
  assert.equal(loanRequestProblem(ctx(),item(),request,[{...future,state:'date_requested'}]), null);
  assert.ok(loanRequestProblem(ctx(),item(),request,[loan({id:'slot',state:'return_claimed',dueOn:'2026-12-01'}),future]));
  const initial = loan({dueOn:'2026-12-08'});
  assert.ok(loanActionProblem(ctx('owner'),item(),initial,'accept',{},[initial,future]));
  assert.equal(loanActionProblem(ctx('owner'),item(),{...initial,dueOn:'2026-12-07'},'accept',{},[initial,future]), null);
});

test('an overdue immediate reservation still settles but cannot collect ahead of another live hold', () => {
  const prior = loan({state:'reserved',dueOn:'2026-12-02'});
  const future: LendingStoredLoan = {...loan({id:'hold',dueOn:'2026-12-10'}), state:'date_held', pickupOn:'2026-12-08'};
  for (const [actor, action, row] of [
    ['borrower','acknowledge',prior], ['owner','handover',{...prior,acknowledgedAt:now}],
  ] as const) {
    assert.equal(loanActionProblem(ctx(actor),item(),row,action,{},[row]), null);
    assert.ok(loanActionProblem(ctx(actor),item(),row,action,{},[row,future]));
    assert.equal(loanActionProblem(ctx(actor),item(),row,action,{},[row,{...future,pickupOn:'2026-12-01',dueOn:'2026-12-02'}]), null);
    const remaining = {...row,dueOn:'2026-12-08'};
    assert.ok(loanActionProblem(ctx(actor),item(),remaining,action,{},[remaining,future]));
    assert.equal(loanActionProblem(ctx(actor),item(),row,'cancel',{},[row,future]), null);
  }
});

test('archive and erasure cancel uncollected dated rows while retaining their private dates', () => {
  const rows: LendingStoredLoan[] = [
    {...loan({id:'request'}), state:'date_requested', pickupOn:'2026-12-08'},
    {...loan({id:'hold'}), state:'date_held', pickupOn:'2026-12-08', acceptedCondition:'Owner note'},
    {...loan({id:'physical',state:'out',handedOverAt:now}), pickupOn:'2026-12-08'},
  ];
  assert.ok(itemProblem(ctx('owner'),input(),item(),[{...rows[1],pickupOn:'2026-12-01',dueOn:'2026-12-02'}]));
  assert.equal(itemProblem(ctx('owner'),input(),item(),[rows[0]]), null);
  assert.equal(setItemState(ctx('owner'),item(),[rows[1]],'paused',now).loans[0].state, 'date_held');
  const archived = setItemState(ctx('owner'),item(),rows,'archived',now);
  assert.deepEqual(archived.loans.map(row=>row.state), ['cancelled','cancelled','out']);
  assert.equal(archived.loans[1].pickupOn, '2026-12-08');
  assert.equal(archived.loans[1].endedAt, now);
  const erased = eraseLendingAccount('owner',[item()],rows,now);
  assert.deepEqual(erased.loans.map(row=>row.state), ['cancelled','cancelled','out']);
  assert.equal(erased.loans[1].acceptedCondition, '');
  assert.equal(erased.loans[1].pickupOn, '2026-12-08');
  assert.equal(erased.loans[1].endedAt, now);
  assert.equal(erased.loans[2].endedAt, null);
});
