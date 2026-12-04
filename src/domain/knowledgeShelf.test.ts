import assert from 'node:assert/strict';
import { test } from 'node:test';
import cases from '../../supabase/tests/knowledge_shelf_cases.json';
import { KIND_LABELS, stateLabel } from './documents';
import { writesBoardFolder } from './boardFiles';
import { settleActing } from './acting';
import { KNOWLEDGE_KIND_LABELS, KNOWLEDGE_RPC } from './knowledgeShelf';
import {
  knowledgePage, knowledgeDocumentStateLabel, knowledgeDocument, knowledgeEntry, knowledgeFile, knowledgeReportReview, knowledgeQueue,
  normaliseKnowledgeSearch, validateKnowledgeDraft, validateKnowledgeCommand, knowledgeDestination,
  transitionKnowledge, type KnowledgeSources,
} from './knowledgeShelfRules';
import type { KnowledgeCommand, KnowledgeDraft, KnowledgeRow } from './knowledgeShelf';
import type { ClubData, ClubDocument, DocumentVersion, Member } from './types';

const id = cases.ids;
const docs = cases.document_result_display;
const revision = cases.current_revision_only;
const rawSearch = { scope: 'shelf', kind: 'all', query: '' };
const tip = { kind: 'tip', title: 'Same title', note: 'Check tyre pressure.' } as const;
const reference = revision.original as KnowledgeDraft;
const stamp = revision.sharedAt;
const valid = <T>(r: { valid: true; value: T } | { valid: false }): T => {
  assert.equal(r.valid, true);
  return r.value;
};
const ready = <T>(r: { status: string; value?: T }): T => {
  assert.equal(r.status, 'ready');
  return r.value!;
};
const member = (memberId: string, overrides: Partial<Member> = {}): Member => ({
  id: memberId, chapterId: id.chapter, fullName: 'Synthetic Member', roadName: null, status: 'full', approval: 'approved',
  postingRulesAcceptedOn: '2026-01-01', joinedOn: null, patchedOn: null, fngStartedOn: null, bio: null, sharePhone: false,
  appliedOn: null, onHiatus: false, ...overrides,
});
const members = [member(id.reader), member(id.owner, { roadName: 'Spoke' }), member(id.officer), member(id.cover),
  member(id.legacy, { status: 'legacy' })];
const doc = (key: string, kind: ClubDocument['kind'], title: string): ClubDocument => ({
  id: key, chapterId: id.chapter, kind, title, asksSignOff: true, reviewMonths: 12, reviewedOn: null, createdBy: null, createdAt: stamp,
});
const version = (key: string, parent: string, number: number, label: string, commencesOn: string | null): DocumentVersion => ({
  id: key, documentId: parent, number, label, commencesOn, approvedOn: commencesOn ? '2026-11-01' : null,
  approvingBody: commencesOn ? 'chapter_board' : null, whatChanged: docs.changeWord, body: docs.bodyWord,
  freshSignOff: false, publishedAt: stamp, publishedBy: 'missing-publisher',
});
type Scenario = KnowledgeSources & { startedRequestIds: Set<string> };

function sources(): Scenario {
  const data = { members, chapters: [{ id: id.chapter, name: 'Sample' }, { id: id.otherChapter, name: 'Other' }], positions: [
    { id: 'seat', role: 'treasurer', memberId: id.officer, chapterId: id.chapter, startedOn: '2026-01-01', endedOn: null },
    { id: 'cover', role: 'treasurer', memberId: id.cover, chapterId: id.chapter, startedOn: '2026-11-01', endedOn: null, covers: 'seat', actingUntil: '2026-12-04' },
  ], documents: [doc(id.policy, 'policy', 'The policy'), doc(id.procedure, 'procedure', 'The procedure')],
  documentVersions: [version(id.inForce, id.policy, 2, 'P2', '2026-11-30'),
    version(id.upcoming, id.procedure, 1, 'R1', '2026-12-15')],
  boardFiles: [{ id: id.file, chapterId: id.chapter, role: 'treasurer', name: 'Sample.pdf', path: 'board/path', addedAt: stamp }],
  } as ClubData;
  return { startedRequestIds: new Set(), actorId: id.owner, extantAccountIds: members.map(m => m.id), data, clubDay: docs.clubDay,
    entries: [], reports: [], blocks: [] };
}
function act(s: Scenario, c: KnowledgeCommand, allocatedId = id.tip, now = stamp) {
  // Each call starts a new fixture attempt, even when its words match an earlier create.
  if ('requestId' in c) {
    assert.match(c.requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.ok(!s.startedRequestIds.has(c.requestId), 'Distinct ' + c.operation + ' attempt reuses request ID ' + c.requestId);
    s.startedRequestIds.add(c.requestId);
  }
  const change = transitionKnowledge(s, c, { allocatedId, now });
  return { result: change.result, next: { ...s, entries: change.entries, reports: change.reports } };
}
function create(s: Scenario, requestId: string, draft: KnowledgeDraft = tip, entryId = id.tip, at = stamp) {
  const r = act(s, { operation: 'create', requestId, draft }, entryId, at);
  assert.deepEqual(r.result, { status: 'applied' });
  return r.next;
}
const correct = (requestId: string, draft: KnowledgeDraft, expectedRevision = 1): KnowledgeCommand =>
  ({ operation: 'correct', entryId: id.reference, expectedRevision, requestId, draft, explanation: revision.explanation });
const rowId = (r: KnowledgeRow) => r.kind === 'document' ? r.versionId : r.kind === 'board_file' ? r.fileId : r.entryId;
const page = (s: Scenario, over = {}) => ready(knowledgePage(s, { ...rawSearch, ...over }));
const as = (s: Scenario, actorId: string | null) => ({ ...s, actorId });
function editMember(s: Scenario, key: string, change: Partial<Member>) {
  return { ...s, data: { ...s.data, members: s.data.members.map(m => m.id === key ? { ...m, ...change } : m) } };
}
const report = (s: Scenario, reporter: string, entryId = id.tip) => {
  const r = act(as(s, reporter), { operation: 'report', entryId, expectedRevision: 1, concern: 'Incorrect or out of date' }, id.report);
  assert.deepEqual(r.result, { status: 'applied' });
  return r.next;
};

for (const c of cases.search) test(c.name, () => {
  const r = normaliseKnowledgeSearch(c.input);
  assert.deepEqual(r.valid ? r.value : null, c.expected);
});
for (const c of cases.drafts) test(c.name, () => {
  const r = validateKnowledgeDraft(c.input);
  assert.deepEqual(r.valid ? r.value : null, c.expected);
});

test('required fields, unknown authority inputs and bounded integers fail closed', () => {
  for (const input of [{}, null, [], { ...rawSearch, kind: 'all_files' }, { ...rawSearch, actorId: id.owner },
    { ...rawSearch, scope: null }, { ...rawSearch, query: null }, { ...rawSearch, scope: 'public' },
    ...[0, -1, 1.5, 41, '20', null].map(limit => ({ ...rawSearch, limit }))]) assert.equal(normaliseKnowledgeSearch(input).valid, false);
  for (const kind of ['all', 'document', 'board_file', 'tip', 'reference']) assert.equal(normaliseKnowledgeSearch({ ...rawSearch, kind }).valid, true);
  for (const kind of ['all', 'tip', 'reference']) assert.equal(normaliseKnowledgeSearch({ ...rawSearch, scope: 'mine', kind }).valid, true);
  for (const draft of [{ ...tip, title: '' }, { ...tip, note: '  ' }, { ...tip, note: '🛞'.repeat(1001) },
    { ...tip, title: '🛞'.repeat(101) }, { ...tip, url: null }, { ...tip, sourceLabel: '' }, { ...tip, status: 'active' },
    { ...tip, sharedAt: stamp }, { ...tip, authorId: id.owner }, { ...reference, sourceLabel: ' \n' }, { ...reference, note: null },
    { kind: 'tip', title: 'Title' }]) assert.equal(validateKnowledgeDraft(draft).valid, false);
  assert.equal(validateKnowledgeDraft({ ...tip, title: '🛞'.repeat(100), note: '🛞'.repeat(1000) }).valid, true);
  const fixed = correct(cases.validation.requestIds.correct, reference);
  for (const invalid of [{ ...fixed, expectedRevision: 0 }, { ...fixed, expectedRevision: 1.5 }, { ...fixed, explanation: '  ' },
    { ...fixed, explanation: '🛞'.repeat(241) }, { ...fixed, targetId: id.owner }, { ...fixed, entryId: null },
    { operation: 'report', entryId: id.tip, expectedRevision: 1, concern: 'free text' }]) assert.equal(validateKnowledgeCommand(invalid).valid, false);
  assert.equal(valid(validateKnowledgeCommand({ ...fixed, explanation: ' ' + '🛞'.repeat(240) + ' ' })).operation, 'correct');
  assert.deepEqual(KNOWLEDGE_RPC, { page:'knowledge_shelf_page', document:'knowledge_shelf_document', file:'knowledge_shelf_file',
    entry:'knowledge_shelf_entry', reviewReport:'knowledge_shelf_review_report', command:'knowledge_shelf_command', queue:'content_reports_v2' });
});

test('a reference preserves its exact destination and displays its parsed DNS hostname', () => {
  assert.deepEqual(knowledgeDestination(revision.original.url), { url: revision.original.url, domain: 'manual.example.org' });
  const prefix = 'https://a.example/';
  assert.ok(knowledgeDestination(prefix + 'a'.repeat(2048 - prefix.length)));
  for (const url of [prefix + 'a'.repeat(2049 - prefix.length), ...cases.reference_destinations.invalid]) {
    assert.equal(knowledgeDestination(url), null, JSON.stringify(url));
    assert.equal(validateKnowledgeDraft({ ...reference, url }).valid, false);
  }
  for (const url of cases.reference_destinations.valid) assert.equal(knowledgeDestination(url)?.url, url);
});

test('document_result_display uses parent kind and selected commencement and projects only row fields', () => {
  const s = sources();
  const p = page(s, { query: docs.changeWord });
  assert.deepEqual(p, { ...rawSearch, query: docs.changeWord, clubDay: docs.clubDay, canReadBoardFiles: false,
    rows: docs.rows, nextCursor: null });
  assert.deepEqual(p.rows.map(r => {
    assert.equal(r.kind, 'document');
    return KIND_LABELS[r.documentKind] + ' / ' + knowledgeDocumentStateLabel(r);
  }), docs.labels);
  assert.deepEqual(KIND_LABELS, docs.documentKindLabels);
  assert.deepEqual(page(s, { query: docs.bodyWord }).rows, []);
  s.data.documentVersions!.push(version(id.superseded, id.policy, 1, 'P1', '2026-11-01'), version(id.awaiting, id.policy, 3, 'P3', null));
  for (const [key, value] of Object.entries(docs.otherStates)) {
    const [row] = page(s, { query: key === 'awaiting' ? 'P3' : 'P1' }).rows;
    assert.equal(row.kind, 'document');
    assert.equal(row.state, key); assert.equal(row.stateCommencesOn, null);
    assert.equal(stateLabel(row.state, s.data.documentVersions!.find(v => v.id === row.versionId)!), value);
  }
});

test('source readers respect the exact parent, chapter, server day, sign audience, held seat and duty', () => {
  const s = sources();
  const rights = cases.source_permissions;
  const owner = ready(knowledgeDocument(s, id.policy, id.inForce));
  assert.equal(owner.selected.body, docs.bodyWord); assert.equal(owner.selected.publisherLabel, 'A former member');
  assert.equal(owner.canSign, true); assert.equal(owner.publisher, null);
  assert.equal(ready(knowledgeDocument(as(s, id.legacy), id.policy, id.inForce)).canSign, rights.legacySigns);
  assert.equal(ready(knowledgeDocument(editMember(s,id.owner,{chapterId:id.otherChapter}), id.policy, id.inForce)).canSign, rights.otherChapterSigns);
  assert.deepEqual(knowledgeDocument(s, id.procedure, id.inForce), { status: 'unavailable' });
  assert.deepEqual(knowledgeDocument({ ...s, data: { ...s.data, documentVersions: [{ ...s.data.documentVersions![0], body:null }] } }, id.policy,id.inForce), {status:'unavailable'});
  assert.equal(owner.versions.some(v => 'body' in v || 'publishedBy' in v), false);
  assert.deepEqual(Object.keys(owner.selected).sort(), ['id','number','label','publishedAt','approvedOn','approvingBody','commencesOn','body','whatChanged','freshSignOff','publisherLabel'].sort());
  assert.equal(ready(knowledgeDocument(as(s,id.officer),id.policy,id.inForce)).publisher?.canReview, true);
  const other = { ...s, data: { ...s.data, documents: [{ ...s.data.documents![0], chapterId: id.otherChapter }] } };
  assert.equal(ready(knowledgeDocument(as(other,id.officer),id.policy,id.inForce)).publisher, null);
  assert.deepEqual(knowledgeFile(s,id.file), {status:'unavailable'});
  for (const actor of [id.officer,id.cover]) {
    assert.equal(page(as(s,actor)).canReadBoardFiles, true);
    const detail = ready(knowledgeFile(as(s,actor),id.file));
    assert.equal(detail.path, 'board/path'); assert.equal(detail.folder,'Sample Treasurer');
    assert.deepEqual(page(as(s,actor),{kind:'board_file'}).rows, [{kind:'board_file',fileId:id.file,folder:detail.folder,title:detail.name,addedAt:stamp}]);
  }
  assert.equal(writesBoardFolder(members[2],s.data.boardFiles![0],s.data),rights.onLastDay.holderWritesSeat);
  assert.equal(writesBoardFolder(members[3],s.data.boardFiles![0],s.data),rights.onLastDay.coverWritesSeat);
  assert.equal(page({ ...as(s,id.cover),clubDay:'2026-12-05' }).canReadBoardFiles,rights.nextDay.coverReads);
  const tomorrow = settleActing(s.data, '2026-12-05');
  assert.equal(page({ ...as(s,id.officer),clubDay:'2026-12-05' }).canReadBoardFiles,rights.nextDay.holderReads);
  assert.equal(writesBoardFolder(members[2],tomorrow.boardFiles![0],tomorrow),rights.nextDay.holderWritesSeat);
  assert.equal(writesBoardFolder(members[3],tomorrow.boardFiles![0],tomorrow),rights.nextDay.coverWritesSeat);
  assert.deepEqual(knowledgeFile({ ...as(s,id.officer),data:{...s.data,boardFiles:[{...s.data.boardFiles![0],chapterId:'absent'}]} },id.file), {status:'unavailable'});
});

test('ties_and_literal_wildcards preserve database precision, source rank and distinct version IDs', () => {
  const c = cases.ties_and_literal_wildcards;
  let s = create(sources(), c.requestIds.createTip, { ...tip, note: c.text });
  s = create(s, c.requestIds.createReference, reference, id.reference, c.timestamps[0]);
  s.data.documentVersions!.push({ ...version(id.awaiting,id.policy,3,'P3',null), publishedAt:c.timestamps[3] });
  s.data.boardFiles![0].addedAt=c.timestamps[2];
  for (const [query, matches] of c.queries) assert.deepEqual(page(s,{query}).rows.map(rowId), matches ? [id.tip] : []);
  s = as(s,id.officer);
  assert.deepEqual(page(s).rows.map(rowId),c.ordered);
  const first=page(s,{limit:2}), second=page(s,{cursor:first.nextCursor,limit:2}), third=page(s,{cursor:second.nextCursor,limit:2});
  assert.equal(first.nextCursor, cases.cursor.expected);
  assert.deepEqual([...first.rows,...second.rows,...third.rows].map(rowId),c.ordered);
  assert.equal(third.nextCursor,null);
  const mine=page(as(s,id.owner),{scope:'mine'});
  assert.deepEqual(mine.rows.map(rowId),[id.reference,id.tip]);
  assert.deepEqual(page(s,{scope:'mine'}).rows,[]);
});

test('only visible rows contribute to continuation, and every continuation checks context and current access', () => {
  for (const c of cases.paging) {
    let s=sources();
    assert.equal(c.createRequestIds.length, c.count);
    for(let i=0;i<c.count;i++) s=create(s, c.createRequestIds[i], tip, 'entry-'+String(i).padStart(2,'0'));
    let cursor: string|null=null;
    const seen: string[]=[];
    for(const size of c.sizes) {
      const p=page(s,{kind:'tip',limit:c.limit,cursor});
      assert.equal(p.rows.length,size); seen.push(...p.rows.map(rowId)); cursor=p.nextCursor;
    }
    assert.equal(cursor,null);assert.equal(new Set(seen).size,c.count);
  }
  const cursorRequests = cases.cursor.requestIds;
  let s=create(sources(), cursorRequests.createFirstTip);
  s=create(s, cursorRequests.createSecondTip, tip, 'second');
  const first=page(s,{kind:'tip',query:'Same',limit:1});
  const cursor=first.nextCursor!;
  assert.ok(cursor);assert.equal(cursor.includes('Same'), false);
  const continuation={...rawSearch,kind:'tip',query:'Same',cursor,limit:1};
  for(const [src,q] of [[as(s,id.officer),continuation],[s,{...continuation,query:'other'}],[s,{...continuation,scope:'mine'}],
    [s,{...continuation,kind:'all'}],[s,{...continuation,cursor:'other'+cursor}],[s,{...continuation,cursor:cursor+' '}],
    [s,{...continuation,cursor:'{}'}]] as const) assert.deepEqual(knowledgePage(src,q),{status:'unavailable'});
  const pieces = cursor.split('|');
  for (const [i, v] of [[0, 'ks2'], [1, '0'.repeat(63)], [2, '2027-02-29T10:00:00Z'], [2, '2026-12-01T10:00:00'], [2, '2026-12-01T10:00:00.0001234Z'], [3, '4'], [4, 'ff'], [4, '00'], [4, '616Z']] as const) {
    const parts = [...pieces]; parts[i] = v;
    assert.equal(normaliseKnowledgeSearch({ ...continuation, cursor: parts.join('|') }).valid, false);
  }
  s=report(s,id.reader,'second');
  assert.equal(page(s,{kind:'tip',limit:1}).nextCursor,null);
  assert.deepEqual(knowledgePage({ ...as(s,id.reader),blocks:[{blockerId:id.owner,blockedId:id.reader}] },{...rawSearch,kind:'tip'}),{
    status:'ready',value:{scope:'shelf',query:'',kind:'tip',clubDay:docs.clubDay,canReadBoardFiles:false,rows:[],nextCursor:null}
  });
  const before=page(as(s,id.officer),{kind:'tip',limit:1});
  assert.deepEqual(page({ ...as(s,id.officer), blocks:[{blockerId:id.officer,blockedId:id.owner}] },{kind:'tip',limit:1,cursor:before.nextCursor}).rows,[]);
});

test('current_revision_only replaces all previous words, dates the correction and requires an exact reference recheck', () => {
  const requests = revision.requestIds;
  const original=create(sources(), requests.createReference, reference, id.reference);
  const updated=act(original,correct(requests.correctReference, revision.replacement as KnowledgeDraft),id.reference,revision.correctedAt);
  assert.deepEqual(updated.result,{status:'applied'});
  const s=updated.next;
  const current=ready(knowledgeEntry(s,id.reference,null));
  assert.equal(current.kind,'reference');assert.equal(current.url,revision.replacement.url);
  assert.equal(current.sharedAt,revision.sharedAt);assert.equal(current.correctedAt,revision.correctedAt);
  assert.equal(current.latestExplanation,revision.explanation);assert.equal(current.revision,revision.expectedRevision);
  assert.deepEqual(knowledgeEntry(s,id.reference,1),{status:'changed'});
  assert.deepEqual(ready(knowledgeEntry(s,id.reference,2)),current);
  assert.equal(JSON.stringify(s.entries).includes(revision.original.url),false);
  assert.deepEqual(act(s,correct(requests.staleCorrection, reference)).result,{status:'conflict'});
  assert.deepEqual(act(s,correct(requests.changeKind, tip, 2)).result,{status:'invalid'});
  assert.equal(page(s,{query:'current words'}).rows[0].kind,'reference');
  assert.deepEqual(page(s,{query:'new.example.org'}).rows,[]);
  assert.equal(page(s,{query:'example manual'}).rows[0].kind,'reference');
  assert.deepEqual(act(as(s,id.officer),correct(requests.officerCorrection, reference, 2)).result,{status:'unavailable'});
});

test('reading, posting consent, attribution and gates apply equally to member and officer authors', () => {
  const requests = cases.eligibility.requestIds;
  for(const [actor, key] of [[id.owner, requests.createByMember], [id.officer, requests.createByOfficer]]) {
    const s=create(as(sources(),actor), key);
    const row=page(as(s,id.reader),{kind:'tip'}).rows[0];
    assert.equal(row.kind,'tip'); assert.equal(KNOWLEDGE_KIND_LABELS[row.kind],'Member tip'); assert.equal(KNOWLEDGE_KIND_LABELS.reference,'Member reference');
    const changed=editMember(s,actor,{roadName:'New name',postingRulesAcceptedOn:null});
    assert.equal(ready(knowledgeEntry(as(changed,id.reader),id.tip,1)).authorLabel,'New name');
    assert.deepEqual(page(changed,{kind:'tip'}).rows,[{kind:'tip',title:tip.title,entryId:id.tip,revision:1,authorLabel:'New name',sharedAt:stamp,correctedAt:null}]);
  }
  const s=create(sources(), requests.createTip);
  for(const rank of cases.eligibility.approved) assert.equal(knowledgeEntry(editMember(s,id.owner,{status:rank as Member['status']}),id.tip,1).status,'ready',rank);
  for(const reason of cases.eligibility.ineligible) {
    const unavailable=reason==='signedOut' ? as(s,null) : reason==='erased' ? {...s,extantAccountIds:[]} :
      editMember(s,id.owner,reason==='family'?{status:'family'}:{approval:reason as Member['approval']});
    assert.deepEqual(knowledgePage(unavailable,rawSearch),{status:'unavailable'},reason);
    assert.deepEqual(knowledgeEntry(unavailable,id.tip,1),{status:'unavailable'},reason);
    const requestId = requests.unavailableCreates[reason as keyof typeof requests.unavailableCreates];
    assert.deepEqual(act(unavailable,{operation:'create',requestId,draft:tip}).result,{status:'unavailable'});
  }
});

test('withdraw_without_renewed_consent clears content, closes reports and cannot restore the entry', () => {
  const requests = cases.withdraw_without_renewed_consent.requestIds;
  let s=create(sources(), requests.createReference, reference, id.reference);
  s=as(report(s,id.reader,id.reference),id.owner);
  s=editMember(s,id.owner,{postingRulesAcceptedOn:cases.withdraw_without_renewed_consent.postingRulesAcceptedOn});
  assert.equal(act(s,correct(requests.refusedCorrection, reference)).result.status,cases.withdraw_without_renewed_consent.correct);
  assert.equal(act(s,{operation:'create',requestId:requests.refusedCreate,draft:tip}).result.status,'refused');
  assert.equal(ready(knowledgeEntry(s,id.reference,1)).actions.canWithdraw,true);
  const gone=act(s,{operation:'withdraw',entryId:id.reference,expectedRevision:1,requestId:requests.withdraw});
  assert.equal(gone.result.status,cases.withdraw_without_renewed_consent.withdraw);
  assert.deepEqual(knowledgeEntry(gone.next,id.reference,null),{status:'unavailable'});
  assert.equal(JSON.stringify(gone.next.entries).includes(revision.original.url),false);
  assert.equal(JSON.stringify(gone.next.entries).includes(revision.original.title),false);
  assert.deepEqual(act(gone.next,correct(requests.correctAfterWithdrawal, reference)).result,{status:'unavailable'});
  assert.deepEqual(knowledgeReportReview(as(gone.next,id.officer),id.report),{status:'unavailable'});
});

test('hidden_cannot_be_changed conceals a revision conflict until ordinary access returns', () => {
  const requests = cases.hidden_cannot_be_changed.requestIds;
  const s=create(sources(), requests.createTip);
  for(const cause of cases.hidden_cannot_be_changed.causes) {
    let hidden=as(s,id.reader);
    if(cause==='blockedByReader') hidden={...hidden,blocks:[{blockerId:id.reader,blockedId:id.owner}]};
    if(cause==='blockedByAuthor') hidden={...hidden,blocks:[{blockerId:id.owner,blockedId:id.reader}]};
    if(cause==='openReport') hidden=report(s,id.reader);
    if(cause==='authorSuspended') hidden=editMember(hidden,id.owner,{approval:'suspended'});
    if(cause==='authorErased') hidden={...hidden,extantAccountIds:[id.reader]};
    if(cause==='withdrawn') hidden=as(act(s,{operation:'withdraw',requestId:requests.withdrawTip,entryId:id.tip,expectedRevision:1}).next,id.reader);
    if(cause==='removed') hidden=as(act(as(report(s,id.reader),id.officer),{operation:'remove',reportId:id.report,expectedRevision:1}).next,id.reader);
    assert.deepEqual(knowledgeEntry(hidden,id.tip,999),cases.hidden_cannot_be_changed.read,cause);
    assert.deepEqual(page(hidden,{kind:'tip'}).rows,[],cause);
  }
});

test('an officer can inspect only a named open report, dismiss an unavailable target and remove the inspected revision', () => {
  const requests = cases.moderation.requestIds;
  let s=create(sources(), requests.createTip);
  assert.deepEqual(act(s,{operation:'report',entryId:id.tip,expectedRevision:1,concern:'Posting rules concern'}).result,{status:'unavailable'});
  s=report(s,id.officer);
  s={...s,blocks:[{blockerId:id.owner,blockedId:id.officer}]};
  const ordinary=[{id:'ordinary',kind:'listing',target_id:'item'}];
  const summary={id:id.report,kind:'knowledge_entry',reportedRevision:1,concern:cases.moderation.concerns[0],createdAt:stamp};
  assert.deepEqual(knowledgeQueue(s,ordinary),{ordinary,knowledge:{status:'ready',rows:[summary]}});
  assert.deepEqual(knowledgeQueue(as(s,id.reader),ordinary),{ordinary,knowledge:{status:'unavailable',rows:[]}});
  assert.deepEqual(knowledgeEntry(s,id.tip,1),{status:'unavailable'});
  const corrected=act(as(s,id.owner),{...correct(requests.correctTip, tip),entryId:id.tip} as KnowledgeCommand).next;
  const review=ready(knowledgeReportReview(as(corrected,id.officer),id.report));
  assert.equal(review.state,'active');assert.deepEqual(review.actions,cases.moderation.active);
  assert.equal(review.reportedRevision,1);assert.equal(review.currentRevision,2);
  assert.equal('actions' in review.entry,false);
  assert.deepEqual(act(as(corrected,id.officer),{operation:'remove',reportId:id.report,expectedRevision:1}).result,{status:'conflict'});
  assert.deepEqual(knowledgeReportReview(as(s,id.reader),id.report),{status:'unavailable'});
  assert.deepEqual(act(as(s,id.reader),{operation:'dismiss',reportId:id.report}).result,{status:'unavailable'});
  const inactive=editMember(s,id.owner,{status:'family'});
  assert.deepEqual(ready(knowledgeReportReview(inactive,id.report)), {state:'entry_unavailable',reportId:id.report,actions:cases.moderation.ineligible});
  assert.deepEqual(act(inactive,{operation:'remove',reportId:id.report,expectedRevision:1}).result,{status:'unavailable'});
  const dismissed=act(inactive,{operation:'dismiss',reportId:id.report});
  assert.equal(dismissed.result.status,'applied');assert.deepEqual(knowledgeReportReview(dismissed.next,id.report),{status:'unavailable'});
  const removed=act(as(corrected,id.officer),{operation:'remove',reportId:id.report,expectedRevision:2});
  assert.deepEqual(removed.result,{status:'applied'});assert.deepEqual(knowledgeEntry(as(removed.next,id.owner),id.tip,2),{status:'unavailable'});
});

test('revision exhaustion leaves corrections unchanged while allowing terminal disposal', () => {
  const seed = create(sources(), cases.moderation.requestIds.createTip);
  const maximum = cases.boundary_parity.maxRevision;
  const s = { ...seed, entries: seed.entries.map(e => ({ ...e, revision: maximum })) };
  const correct = { operation: 'correct', requestId: '20000000-0000-4000-8000-000000000001',
    entryId: id.tip, expectedRevision: maximum, draft: tip, explanation: 'Update' } as const;
  const edit = act(s, correct);
  assert.deepEqual(edit.result, { status: cases.boundary_parity.correctionAtMax });
  assert.deepEqual(edit.next.entries, s.entries);
  const withdraw = act(s, { operation: 'withdraw', requestId: '20000000-0000-4000-8000-000000000002',
    entryId: id.tip, expectedRevision: maximum });
  assert.deepEqual(withdraw.result, { status: 'applied' });
  assert.deepEqual(withdraw.next.entries, [{ id: id.tip, authorId: id.owner, revision: cases.boundary_parity.terminalAtMax, state: 'withdrawn' }]);
});

test('normalised UTC instants remain within calendar years 1 to 9999', () => {
  for (const at of cases.boundary_parity.outsideUtc) {
    const s = sources();
    const changed = act(s, { operation: 'create', requestId: '20000000-0000-4000-8000-000000000003', draft: tip }, id.tip, at);
    assert.deepEqual(changed.result, { status: 'invalid' });
    assert.deepEqual(changed.next.entries, []);
  }
});

test('dismissal through one open report closes only the open reports on its target', () => {
  let s = create(sources(), cases.moderation.requestIds.createTip);
  s = report(s, id.reader);
  const first = s.reports[0];
  const second = { ...first, id: 'second-report', reporterId: id.cover };
  const prior = { ...first, id: 'prior', outcome: 'removed' as const };
  const other = { ...first, id: 'other', entryId: id.reference };
  const initial = { ...as(s,id.officer), reports: [first, second, prior, other] };
  const d = act(initial, { operation: 'dismiss', reportId: first.id });
  assert.deepEqual(d.result, { status: 'applied' });
  assert.deepEqual(d.next.entries, s.entries);
  assert.deepEqual(d.next.reports, [{...first,outcome:'dismissed'}, {...second,outcome:'dismissed'}, prior, other]);
  assert.deepEqual(d.next.reports.map(r => r.outcome),cases.boundary_parity.dismissOutcomes);
  assert.deepEqual(act(d.next, { operation: 'dismiss', reportId: second.id }).result, { status: 'unavailable' });
});
