import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLendingAuthority, createLendingSessions, LendingDateFinalRefusal, LendingRefused, type LendingCommand, type LendingResult } from './lendingSession';

const command = { operation:'accept' as const, loanId:'loan', expectedRevision:2, input:{conditionNote:'Case latch sticks.'} };
const result: LendingResult = { itemId:'item',loanId:'loan',revision:3,state:'reserved' };
function fixture() {
  const authority=createLendingAuthority(); authority.update('owner',true,'demo');
  const sessions=createLendingSessions(); const session=sessions.get('owner','demo');
  return {authority,sessions,session,guard:()=>authority.capture('owner','demo')};
}
const deferred = <T,>() => { let resolve!:(value:T)=>void;let reject!:(error:Error)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject}; };

test('same owner and access replacement preserves guards, while loss and restoration invalidates them',()=>{
  const {authority,guard}=fixture();const before=guard();authority.update('owner',true,'demo');assert.doesNotThrow(before);
  authority.update('owner',false,'demo');authority.update('owner',true,'demo');assert.throws(before);assert.doesNotThrow(guard());
  authority.update(null,false,'demo');assert.throws(()=>guard());authority.update('owner',true,'demo');assert.doesNotThrow(guard());
});
test('synchronous double tap dispatches once and keeps one immutable command',async()=>{
  const {session,guard}=fixture();const reply=deferred<LendingResult>();const sent:LendingCommand[]=[];
  const draft=structuredClone(command);const write=async(c:LendingCommand)=>{sent.push(c);return reply.promise;};
  const a=session.submit(draft,()=> 'same-key',guard(),write);const b=session.submit(draft,()=> 'other-key',guard(),write);
  draft.input.conditionNote='Changed locally';assert.equal(sent.length,1);assert.equal(sent[0].input.conditionNote,'Case latch sticks.');
  reply.resolve(result);assert.deepEqual(await a,result);assert.deepEqual(await b,result);
  assert.equal(session.snapshot().command,null);assert.deepEqual(session.snapshot().result,result);
});
test('uncertain attempts survive navigation and later refusal without adopting a fresh payload',async()=>{
  const {sessions,session,guard}=fixture();const sent:LendingCommand[]=[];
  const write=async(c:LendingCommand)=>{sent.push(c);throw new Error('Connection lost after commit');};
  assert.equal(await session.submit(command,()=> 'original',guard(),write),null);
  assert.equal(session.snapshot().phase,'uncertain');const reopened=sessions.get('owner','demo');assert.equal(reopened,session);
  await assert.rejects(()=>reopened.submit({...command,input:{conditionNote:'Different'}},()=> 'new',guard(),write),/pending|same/i);
  assert.equal(await reopened.submit(undefined,()=> 'unused',guard(),async()=>{throw new LendingRefused('Source unavailable');}),null);
  assert.equal(session.snapshot().phase,'uncertain');assert.equal(session.snapshot().command?.requestId,'original');
  assert.deepEqual(await reopened.submit(undefined,()=> 'unused',guard(),async(c)=>{sent.push(c);return result;}),result);
  assert.equal(sent[1].requestId,'original');assert.equal(sent[1].input.conditionNote,'Case latch sticks.');
});
test('in-flight account loss keeps a known receipt but prevents its old continuation',async()=>{
  const {authority,session,guard}=fixture();const reply=deferred<LendingResult>();
  const sending=session.submit(command,()=> 'original',guard(),async()=>reply.promise);
  authority.update('owner',false,'demo');authority.update('owner',true,'demo');reply.resolve(result);
  assert.equal(await sending,null);assert.equal(session.snapshot().phase,'complete');assert.deepEqual(session.snapshot().result,result);
  assert.equal(session.snapshot().command,null);assert.equal(JSON.stringify(session.snapshot()).includes('Case latch sticks'),false);
});
test('lost response during loss and restoration retries original receipt exactly once',async()=>{
  const {authority,session,guard}=fixture();const reply=deferred<LendingResult>();let commits=0;const receipts=new Map<string,LendingResult>();
  const first=session.submit(command,()=> 'original',guard(),async(c)=>{commits++;receipts.set(c.requestId,result);return reply.promise;});
  authority.update('owner',false,'demo');authority.update('owner',true,'demo');reply.reject(new Error('Lost response'));await first;
  const retried=await session.submit(undefined,()=> 'different',guard(),async(c)=>receipts.get(c.requestId)!);
  assert.deepEqual(retried,result);assert.equal(commits,1);
});
test('a proven initial refusal unlocks the form, while uncertain outcomes cannot be abandoned',async()=>{
  const {session,guard}=fixture();await session.submit(command,()=> 'first',guard(),async()=>{throw new LendingRefused('Stale revision');});
  assert.equal(session.snapshot().phase,'refused');assert.equal(session.snapshot().command,null);
  await session.submit(command,()=> 'second',guard(),async()=>{throw new Error('Unknown response');});
  assert.equal(session.clearCompleted(),false);assert.equal(session.snapshot().command?.requestId,'second');
});
test('finished sessions strip authored text and can clear the minimal confirmation deliberately',async()=>{
  const {session,guard}=fixture();await session.submit(command,()=> 'key',guard(),async()=>result);
  assert.equal(session.snapshot().command,null);assert.equal(session.clearCompleted(),true);assert.equal(session.snapshot().phase,'idle');
});
test('sessions and captures isolate accounts and demo/live modes',async()=>{
  const {sessions,session,authority,guard}=fixture();await session.submit(command,()=> 'key',guard(),async()=>{throw new Error('Lost response');});
  assert.equal(sessions.get('other','demo').snapshot().command,null);assert.equal(sessions.get('owner','live').snapshot().command,null);
  const prior=guard();authority.update('owner',true,'live');assert.throws(prior);assert.throws(()=>authority.capture('owner','demo'));
});

const dated = {operation:'handover_dates' as const,loanId:'loan',expectedRevision:2,input:{expectedDay:'2027-04-05'}};
test('only a definitive dated response unlocks the dated action, even on first contact',async()=>{
  const {session,guard} = fixture();
  await session.submit(dated,()=> 'frozen',guard(),async()=>{throw new LendingRefused('Generic reply');});
  assert.equal(session.snapshot().phase,'uncertain');
  assert.equal(session.snapshot().command?.requestId,'frozen');
  await session.submit(undefined,()=> 'new-key',guard(),async c=>{
    assert.equal(c.requestId,'frozen');
    assert.equal(c.input.expectedDay,'2027-04-05');
    throw new LendingDateFinalRefusal('The Melbourne date changed. Refresh and review this action.');
  });
  assert.equal(session.snapshot().phase,'refused');
  assert.equal(session.snapshot().command,null);
  await session.submit({...dated,input:{expectedDay:'2027-04-06'}},()=> 'deliberate',guard(),async c=>{
    assert.equal(c.requestId,'deliberate');
    return {reservationId:'loan',itemId:'item',revision:3,state:'out'};
  });
  assert.equal(session.snapshot().phase,'complete');
});

test('a consumed dated key clears uncertainty without a target or an inference about its outcome',async()=>{
  const {session,guard} = fixture();
  await session.submit(dated,()=> 'frozen',guard(),async()=>{throw new Error('Reply lost');});
  await session.submit(undefined,()=> 'new-key',guard(),async c=>{
    assert.equal(c.requestId,'frozen');
    return {removed:true};
  });
  assert.equal(session.snapshot().phase,'complete');
  assert.equal(session.snapshot().command,null);
  assert.deepEqual(session.snapshot().result,{removed:true});
});

test('dated final proof cannot release an ordinary command or cross an access-generation change',async()=>{
  const ordinary = fixture();
  await ordinary.session.submit(command,()=> 'legacy',ordinary.guard(),async()=>{throw new LendingDateFinalRefusal('Wrong operation proof');});
  assert.equal(ordinary.session.snapshot().phase,'uncertain');
  assert.equal(ordinary.session.snapshot().command?.requestId,'legacy');
  const {authority,session,guard} = fixture();
  const reply = deferred<LendingResult>();
  const pending = session.submit(dated,()=> 'frozen',guard(),()=>reply.promise);
  authority.invalidate();
  reply.reject(new LendingDateFinalRefusal('Stale access response'));
  await pending;
  assert.equal(session.snapshot().phase,'uncertain');
  assert.equal(session.snapshot().command?.requestId,'frozen');
});
