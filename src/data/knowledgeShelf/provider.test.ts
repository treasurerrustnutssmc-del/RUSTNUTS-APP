import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const req = createRequire(__filename);
const fixtures = req('../../../supabase/tests/knowledge_shelf_cases.json').document_result_display;
const q = {scope:'shelf', kind:'document', query:'', limit:20, cursor:null} as const;
const ready = (value: unknown) => ({status:'ready',value});
const page = (rows: unknown[]) => ready({scope:q.scope,kind:q.kind,query:'',clubDay:fixtures.clubDay,canReadBoardFiles:true,rows,nextCursor:null});
const id = randomUUID;
const kit = () => req('./provider.testkit.cjs');
test('publisher signoff totals agree with the viewer’s own status',()=>kit().publisherSignoffTotals());

test('actual live decoder accepts all four document kinds and rejects mixed-invalid pages atomically', () => {
  const {decodePage}=req('./api');
  const {knowledgeDocumentStateLabel}=req('../../domain/knowledgeShelfRules');
  const rows=fixtures.rows;
  assert.deepEqual(decodePage(page(rows),q).value.rows.map((r: any)=>req('../../domain/documents').KIND_LABELS[r.documentKind]+' / '+knowledgeDocumentStateLabel(r)),fixtures.labels);
  for (const documentKind of ['registered_rules','constitution','policy','procedure'])
    assert.equal(decodePage(page([{...rows[0],documentKind}]),q).value.rows[0].documentKind,documentKind);
  const without=(obj: any,key: string)=>Object.fromEntries(Object.entries(obj).filter(([k])=>k!==key));
  for (const malformed of [without(rows[1],'documentKind'),{...rows[1],documentKind:'form'},without(rows[1],'stateCommencesOn'),
    {...rows[1],stateCommencesOn:'2026-02-30'},{...rows[1],stateCommencesOn:fixtures.clubDay},{...rows[0],stateCommencesOn:fixtures.clubDay},
    {...rows[1],body:'hidden'}, {...rows[1],kind:'tip'}, {...rows[1],versionId:'another'}, {...rows[1],publishedAt:'2026-02-31T00:00:00Z'}])
    assert.throws(()=>decodePage(page([rows[0],malformed]),q));
  assert.throws(()=>decodePage(null,q));
  assert.throws(()=>decodePage(page([]),{...q,query:'different'}));
  assert.deepEqual(decodePage(page([]),q),page([]));
});

test('strict queue keeps independently decoded ordinary cards and fails a malformed ordinary array',()=>{
  const {decodeQueue}=req('./api');
  const ordinary=[{id:id(),kind:'profile',target_id:id(),author_id:id(),reporter_id:id(),snapshot:'Profile',reason:null,created_at:'2026-12-04T01:00:00+00:00'}];
  const summary={id:id(),kind:'knowledge_entry',concern:'Posting rules concern',reportedRevision:2,createdAt:'2026-12-04T00:00:00.000010Z'};
  const good=decodeQueue({ordinary,knowledge:{status:'ready',rows:[summary]}});
  assert.equal(good.ordinary[0].targetId,ordinary[0].target_id);
  assert.deepEqual(good.knowledge.rows,[summary]);
  for(const knowledge of [undefined,{status:'ready',rows:[{...summary,snapshot:'secret'}]},{status:'unavailable',rows:[summary]}]){
    const result=decodeQueue({ordinary,knowledge});assert.deepEqual(result.ordinary,good.ordinary);
    assert.deepEqual(result.knowledge,{status:'unavailable',rows:[]});
  }
  for(const value of [null,{}, {ordinary:[...ordinary,{kind:'knowledge_entry'}],knowledge:{status:'ready',rows:[]}}])
    assert.throws(()=>decodeQueue(value));
});

test('document, requested identities, report review, file and acknowledgements are exact projections',()=>kit().exactReads());
test('real SDK POST and storage signing bind exact identities, arguments, frozen bearer and source path',()=>kit().sdkCalls());
test('read rollover uses fresh RPC; ambiguous writes never silently replay; stale handlers and sources retire',()=>kit().delays());
test('demo receipt, report closure, rollback, rename, block directions, role and erasure are atomic',()=>kit().demoTransactions());
test('actual demo Club/Chat/Social providers publish the same scoped shelf and erase its contributions',()=>kit().mountedDemo());
test('actual live Club/Social providers read the versioned queue on the frozen SDK',()=>kit().mountedLive());
test('demo displays both shared document rows, delegates sign/review and isolates real source cache',()=>kit().documentsAndCache());
test('native background, pagehide and restored pages retire captured and new inactive calls',()=>kit().lifecycle());
test('source retirement suppresses delayed confirmations and a keyed retry uses the captured input once',()=>kit().lateConfirmation());

test('review 1 rejects an entire demo page when an original document kind is invalid',()=>kit().demoMixedKind());
test('review 2 mounted superseded operation makes zero command fetches',()=>kit().mountedSuperseded());
for (const status of ['applied','club_day_changed']) for (const retire of ['background','discard','source','newer'])
  test('review 3 mounted '+status+' refresh suppresses '+retire+' callback',()=>kit().mountedRefreshLifetime({status},retire));
test('review 4 repeated document preflight rollover returns the read-day message after two reads',()=>kit().preflightDay());
test('review 5 file authority survives caller mutation and refuses an unbound path before signing',()=>kit().privateFile());
test('review 6 incoming cursor advances on final pages, binds actor and rejects duplicate entry identity',()=>kit().pageBoundary());
test('review 7 acknowledgements are applicable to the dispatched operation',()=>kit().commandBinding());
test('review 3 frozen credential retirement during the follow-up suppresses a known acknowledgement',()=>kit().refreshedCredential());

test('round 2 rejects mixed-case live UUID aliases in tip and reference rows',()=>{
  const {actor,first,search,tip,page}=kit().caseSensitivePageFixture();
  const both=page([tip(first),{...tip(first.toUpperCase()),kind:'reference'}]);
  assert.throws(()=>req('./api').decodePage(both,search,actor));
});
test('round 2 rejects a repeated live cursor ID at an equal timestamp and rank across UUID case',()=>{
  const {actor,first,search,cursor,tip,page}=kit().caseSensitivePageFixture();
  const terminal=page([tip(first)]);
  assert.throws(()=>req('./api').decodePage(terminal,{...search,cursor:cursor(first.toUpperCase())},actor));
});
test('round 2 accepts a distinct forward live UUID at the same timestamp and rank',()=>{
  const {actor,first,next,search,cursor,tip,page}=kit().caseSensitivePageFixture();
  const terminal=page([tip(next)]);
  assert.deepEqual(req('./api').decodePage(terminal,{...search,cursor:cursor(first)},actor),terminal);
});
test('round 2 preserves demo case-distinct opaque entries and their byte-ordered continuation',()=>{
  const {actor,first,search,cursor,tip,page}=kit().caseSensitivePageFixture();
  const upper=first.toUpperCase(),lower=first;
  const all=page([tip(upper),tip(lower)]),more=page([tip(lower)]);
  const {decodeDemoPage}=req('./api');
  assert.deepEqual(decodeDemoPage(all,search,actor),all);
  assert.deepEqual(decodeDemoPage(more,{...search,cursor:cursor(upper)},actor),more);
});

test('round 3 confirms the canonical chapter-board refusal after a checked live review dispatch',()=>kit().chapterReviewRefusal());

test('HTTP-only SDK requests preserve lifecycle listener counts across retirement and account changes',()=>{
  // Phoenix captures its host at import time. Give this case its own process before loading the SDK.
  const script = `
    global.window = new EventTarget();
    global.document = Object.assign(new EventTarget(), {visibilityState: 'visible'});
    require(process.argv[1]).httpLifecycle().catch(error => { console.error(error); process.exitCode = 1; });
  `;
  execFileSync(process.execPath, ['-e', script, req.resolve('./provider.testkit.cjs')], {stdio:'inherit'});
});

test('dispatch boundary rejects a retired held session and invalid input without notification',()=>kit().heldCommandDispatch());
for(const outcome of ['applied','unconfirmed','club_day_changed','retired'])
  test('dispatch boundary preserves the live '+outcome+' outcome after receipt',()=>kit().commandDispatchOutcome(outcome));
test('dispatch boundary reports only the sign write between the document preflight and acknowledgement',()=>kit().documentDispatch());
test('dispatch boundary reports the synchronous demo effect and skips rejected or replayed writes',()=>kit().demoDispatch());
test('dispatch boundary keeps a synchronously throwing fetch unconfirmed after one wire attempt',()=>kit().synchronousDispatchFailure());
test('dispatch boundary cannot absorb a source retirement into the canonical demo document acknowledgement',()=>kit().retiredAtDemoDispatch());
