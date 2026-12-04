import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { isRealIsoDate, addDays } from '../../domain/dates';
import { addMonths } from '../../domain/profile';
import { AGREE_FIRST } from '../../domain/postingRules';
import { APPROVING_BODIES, KIND_LABELS, NO_CYCLE, NO_DOCUMENT, NO_VERSION, NO_SIGN_OFF, NOTHING_IN_FORCE, NOT_ASKED, NOT_IN_FORCE } from '../../domain/documents';
import { BOARD_ROLES, ROLE_LABEL } from '../../domain/labels';
import { KNOWLEDGE_CONCERNS, type KnowledgeCommand, type KnowledgeAttributedEntry, type KnowledgeCommandResult,
  type KnowledgeDocumentDetail, type KnowledgeEntryDetail, type KnowledgeEntryRead, type KnowledgeFileDetail,
  type KnowledgePage, type KnowledgeQueue, type KnowledgeRead, type KnowledgeReportReview, type KnowledgeReportSummary,
  type KnowledgeRow, type KnowledgeSearch, type KnowledgeVersion } from '../../domain/knowledgeShelf';
import { normaliseKnowledgeSearch, validateKnowledgeDraft } from '../../domain/knowledgeShelfRules';
import { REPORT_KINDS, type ContentReport } from '../../domain/reports';

type ObjectValue = Record<string, unknown>;
function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('The club returned an incomplete knowledge result. Refresh to check again.');
}
function object(value: unknown): ObjectValue {
  check(value && typeof value === 'object' && !Array.isArray(value));
  return value as ObjectValue;
}
function exact(value: ObjectValue, keys: string) {
  const expected = keys.split(' ');
  check(Object.keys(value).length === expected.length && expected.every(k=>Object.hasOwn(value,k)));
}
const text = (v: unknown): v is string => typeof v === 'string' && !/[\u0000\uD800-\uDFFF]/u.test(v);
const label = (v: unknown): v is string => text(v) && v.trim().length > 0;
const day = (v: unknown): v is string => typeof v === 'string' && v.length === 10 && isRealIsoDate(v) && v >= '0001-01-01';
const optionalDay = (v: unknown) => v === null || day(v);
export const uuid = (v: unknown): v is string => typeof v === 'string' && v.length === 36 && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v);
const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 2147483647;
const revision = (v: unknown): v is number => count(v) && v > 0;
const bool = (v: unknown) => typeof v === 'boolean';
const states = ['awaiting','upcoming','in_force','superseded'] as const;
const oneOf = (v: unknown, values: readonly string[]): v is string => typeof v === 'string' && values.includes(v);

function stamp(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const match=/^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(v);
  if (!match || match[0] !== v || !day(match[1])) return false;
  const year=new Date(v).getUTCFullYear();
  return year >= 1 && year <= 9999;
}
function timeKey(v: string) {
  const micro=/\.(\d+)/.exec(v)?.[1] ?? '';
  return new Date(v).toISOString().slice(0,-1) + micro.padEnd(6,'0').slice(3) + 'Z';
}
function read<T>(raw: unknown, parse: (value: ObjectValue)=>T): KnowledgeRead<T> {
  const obj=object(raw);
  if(obj.status==='ready') { exact(obj,'status value'); return {status:'ready',value:parse(object(obj.value))}; }
  exact(obj,'status');
  check(obj.status==='unavailable' || obj.status==='club_day_changed');
  return {status:obj.status};
}
type SourceId=(value:unknown)=>value is string;
function attribution(row: ObjectValue, isId: SourceId=uuid) {
  check(isId(row.entryId) && revision(row.revision) && label(row.authorLabel) && stamp(row.sharedAt));
  check(row.revision===1 ? row.correctedAt===null : stamp(row.correctedAt) && timeKey(row.correctedAt)>=timeKey(row.sharedAt));
}
function pageRow(raw: unknown, clubDay: string, search: KnowledgeSearch, board: boolean, isId: SourceId): KnowledgeRow {
  const r=object(raw);
  check(label(r.title) && (search.kind==='all' || r.kind===search.kind));
  if (r.kind==='document') {
    exact(r,'kind documentId versionId documentKind title label publishedAt state stateCommencesOn');
    check(search.scope==='shelf' && isId(r.documentId) && isId(r.versionId) && label(r.label) && stamp(r.publishedAt));
    check(oneOf(r.documentKind,Object.keys(KIND_LABELS)) && oneOf(r.state,states));
    check(r.state==='upcoming' ? day(r.stateCommencesOn)&&r.stateCommencesOn>clubDay : r.stateCommencesOn===null);
  } else if (r.kind==='board_file') {
    exact(r,'kind fileId title folder addedAt');
    check(search.scope==='shelf' && board && isId(r.fileId) && label(r.folder) && stamp(r.addedAt));
  } else {
    exact(r,'kind entryId revision title authorLabel sharedAt correctedAt');
    check(r.kind==='tip'||r.kind==='reference');attribution(r,isId);
  }
  return r as unknown as KnowledgeRow;
}
// SQL and the demo sort timestamps descending, then kind rank and UTF-8 identity bytes ascending.
type Order=[at:string,rank:number,idHex:string];
function rowOrder(r: KnowledgeRow): Order {
  const hex=(id:string)=>bytesToHex(utf8ToBytes(id));
  if(r.kind==='document')return [timeKey(r.publishedAt),0,hex(r.versionId)];
  if(r.kind==='board_file')return [timeKey(r.addedAt),1,hex(r.fileId)];
  return [timeKey(r.correctedAt??r.sharedAt),r.kind==='tip'?2:3,hex(r.entryId)];
}
function follows([at,rank,id]:Order,prior:Order):boolean{
  return prior[0]>at || prior[0]===at && (prior[1]<rank || prior[1]===rank && prior[2]<id);
}
function cursorOrder(cursor:unknown,search:KnowledgeSearch,actor:string|undefined,isId:SourceId):Order{
  check(typeof cursor==='string' && typeof actor==='string' && normaliseKnowledgeSearch({...search,cursor}).valid);
  const [,digest,at,rankText,idHex]=cursor.split('|');
  const material=['ks1',actor,search.scope,search.query,search.kind].map(s=>utf8ToBytes(s).length+':'+s).join('');
  check(digest===bytesToHex(sha256(utf8ToBytes(material))));
  const rank=Number(rankText), kind=['document','board_file','tip','reference'][rank];
  check((search.kind==='all'||search.kind===kind) && (search.scope!=='mine'||rank>=2));
  const id=decodeURIComponent(idHex.replace(/../g,'%$&'));
  check(isId(id));
  return [timeKey(at),rank,idHex];
}
function page(raw:unknown,search:KnowledgeSearch,actor:string|undefined,isId:SourceId):KnowledgeRead<KnowledgePage>{
  return read(raw,p=>{
    exact(p,'scope query kind clubDay canReadBoardFiles rows nextCursor');
    check(day(p.clubDay) && bool(p.canReadBoardFiles) && p.scope===search.scope && p.query===search.query && p.kind===search.kind);
    check(Array.isArray(p.rows) && p.rows.length<=search.limit);
    const rows=p.rows.map(r=>pageRow(r,p.clubDay as string,search,p.canReadBoardFiles===true,isId));
    const ids=new Set<string>();
    let prior=search.cursor===null?null:cursorOrder(search.cursor,search,actor,isId);
    for(const row of rows){
      const order=rowOrder(row);
      // Both contribution kinds open the same entry endpoint.
      const identity=(order[1]>=2?'entry':order[1])+'/'+order[2];
      check(!ids.has(identity) && (!prior||follows(order,prior)));ids.add(identity);prior=order;
    }
    if(p.nextCursor!==null){
      check(rows.length===search.limit && prior!==null);
      const next=cursorOrder(p.nextCursor,search,actor,isId);
      check(next.every((part,i)=>part===prior![i]));
    }
    return {scope:search.scope,query:search.query,kind:search.kind,clubDay:p.clubDay,canReadBoardFiles:p.canReadBoardFiles===true,
      rows,nextCursor:p.nextCursor as string|null};
  });
}
export function decodePage(raw:unknown,search:KnowledgeSearch,actor?:string):KnowledgeRead<KnowledgePage>{
  // PostgreSQL renders UUIDs in lowercase, including the ID encoded in a continuation cursor.
  return page(raw,search,actor,(id):id is string=>uuid(id) && id===id.toLowerCase());
}
export function decodeDemoPage(raw:unknown,search:KnowledgeSearch,actor:string|null):KnowledgeRead<KnowledgePage>{
  return page(raw,search,actor??undefined,(id):id is string=>text(id)&&id.length>0);
}

const versionFields='id number label publishedAt approvingBody approvedOn commencesOn';
function version(v: ObjectValue) {
  check(uuid(v.id) && revision(v.number) && label(v.label) && stamp(v.publishedAt));
  check(optionalDay(v.approvedOn) && optionalDay(v.commencesOn));
  check(v.approvingBody===null || APPROVING_BODIES.some(b=>b.value===v.approvingBody));
  check((v.approvingBody===null)===(v.approvedOn===null) && (v.approvedOn===null)===(v.commencesOn===null));
  if(day(v.approvedOn)&&day(v.commencesOn))check(v.commencesOn>=v.approvedOn);
}
export function decodeDocument(raw: unknown, docId: string, versionId: string): KnowledgeRead<KnowledgeDocumentDetail> {
  return read(raw,d=>{
    exact(d,'clubDay documentId documentKind title chapterLabel asksSignOff reviewMonths reviewedOn selected state inForceId versions banner signStatus signedAt canSave canSign publisher');
    check(day(d.clubDay) && uuid(d.documentId) && d.documentId===docId && oneOf(d.documentKind,Object.keys(KIND_LABELS)) && label(d.title));
    check((d.chapterLabel===null||label(d.chapterLabel)) && bool(d.asksSignOff) && (d.reviewMonths===null||revision(d.reviewMonths)&&d.reviewMonths<=60) && optionalDay(d.reviewedOn));
    if(d.documentKind==='registered_rules'||d.documentKind==='constitution')check(d.chapterLabel===null);
    const selected=object(d.selected);
    exact(selected,versionFields+' body whatChanged freshSignOff publisherLabel');version(selected);
    check(selected.id===versionId && text(selected.body) && text(selected.whatChanged) && bool(selected.freshSignOff) && (selected.publisherLabel===null||label(selected.publisherLabel)));
    check(Array.isArray(d.versions) && d.versions.length>0);
    const versions=d.versions.map(v=>{
      const m=object(v);exact(m,versionFields+' state');version(m);check(oneOf(m.state,states));
      return m as unknown as KnowledgeVersion & {state: typeof states[number]};
    });
    const dayRead=d.clubDay;
    check(new Set(versions.map(v=>v.id)).size===versions.length && versions.every((v,i)=>!i||versions[i-1].number>v.number));
    const current=versions.find(v=>v.approvedOn!==null && v.commencesOn!==null && v.commencesOn<=dayRead);
    check(d.inForceId===(current?.id??null));
    for(const v of versions){
      const state=current && v.number<current.number?'superseded':current?.id===v.id?'in_force':v.approvedOn===null?'awaiting':'upcoming';
      check(v.state===state);
      if(state==='upcoming')check(v.commencesOn!==null && v.commencesOn>dayRead);
    }
    const focus=versions.find(v=>v.id===versionId);
    check(focus && d.state===focus.state && versionFields.split(' ').every(k=>selected[k]===object(focus)[k]));
    const target=focus.state==='superseded'?current:versions[0].number>focus.number?versions[0]:undefined;
    if(target){const b=object(d.banner);exact(b,'kind targetId state');
      check(b.kind===(focus.state==='superseded'?'superseded':'newer') && b.targetId===target.id && b.state===target.state);}
    else check(d.banner===null);
    check(d.canSave===true && bool(d.canSign) && oneOf(d.signStatus,['none','unsigned','signed']) && (d.signedAt===null||stamp(d.signedAt)));
    check(d.signStatus!=='signed' || d.signedAt!==null);
    check(d.signStatus!=='unsigned' || d.signedAt===null);
    check((d.asksSignOff && current) || d.signStatus==='none');
    check(d.canSign===(d.asksSignOff && focus.state==='in_force' && d.signStatus!=='none'));
    if(d.publisher!==null){
      const p=object(d.publisher);exact(p,'currentVersionId reviewDueOn reviewStatus asked signed canPublish canRecordApproval canReview canShowSignoffs');
      check(p.currentVersionId===d.inForceId && count(p.asked) && count(p.signed) && p.signed<=p.asked && (d.asksSignOff||p.asked===0));
      check(d.signStatus!=='signed' || p.signed>0);
      check(d.signStatus!=='unsigned' || p.signed<p.asked);
      check(p.canPublish===true && p.canRecordApproval===(selected.approvedOn===null && d.state!=='superseded') &&
        p.canReview===(current!==undefined&&d.reviewMonths!==null) && p.canShowSignoffs===d.asksSignOff);
      check(p.canReview ? day(p.reviewDueOn) : p.reviewDueOn===null);
      const due=p.reviewDueOn;
      if(current?.commencesOn && typeof d.reviewMonths==='number'){
        const start=day(d.reviewedOn)&&d.reviewedOn>current.commencesOn?d.reviewedOn:current.commencesOn;
        // addMonths preserves the source's end-of-month calculation.
        check(due===addMonths(start,d.reviewMonths).padStart(10,'0'));
      }
      check(p.reviewStatus===(typeof due==='string'?(due<dayRead?'overdue':due<=addDays(dayRead,30)?'due_soon':'ok'):null));
    }
    return d as unknown as KnowledgeDocumentDetail;
  });
}
export function validBoardPath(path: unknown, folder: unknown): path is string {
  if(typeof path!=='string' || !label(folder) || /[\\%?#\u0000-\u001f\u007f]/.test(path))return false;
  const parts=path.split('/'),[chapter,role,file]=parts;
  if(parts.length!==3||!file||file==='.'||file==='..')return false;
  if(chapter==='club')return (role==='info' && folder==='Club info') || (role==='nec_chair' && folder==='National Chairman') ||
    (role==='nec_secretary' && folder==='National Secretary');
  return uuid(chapter) && BOARD_ROLES.some(r=>r===role && folder.endsWith(' '+ROLE_LABEL[r]));
}
export function decodeFile(raw: unknown, id: string): KnowledgeRead<KnowledgeFileDetail>{
  return read(raw,f=>{exact(f,'fileId folder name addedAt path');check(uuid(f.fileId)&&f.fileId===id&&label(f.name)&&stamp(f.addedAt)&&validBoardPath(f.path,f.folder));
    return f as unknown as KnowledgeFileDetail;});
}
const entryBase='kind entryId revision title note authorLabel sharedAt correctedAt latestExplanation';
function words(e: ObjectValue, extra=''): KnowledgeAttributedEntry{
  const reference=e.kind==='reference';
  exact(e,entryBase+(reference?' sourceLabel url sourceDate':'')+extra);attribution(e);
  const draft=reference?{kind:e.kind,title:e.title,note:e.note,sourceLabel:e.sourceLabel,url:e.url,sourceDate:e.sourceDate}:{kind:e.kind,title:e.title,note:e.note};
  const normalized=validateKnowledgeDraft(draft);check(normalized.valid && Object.entries(normalized.value).every(([k,v])=>e[k]===v));
  check(e.revision===1?e.latestExplanation===null:label(e.latestExplanation)&&[...e.latestExplanation].length<=240);
  return e as unknown as KnowledgeAttributedEntry;
}
export function decodeEntry(raw: unknown,id: string,expected: number|null): KnowledgeEntryRead{
  const obj=object(raw);if(obj.status==='changed'){exact(obj,'status');check(expected!==null);return {status:'changed'};}
  return read(raw,e=>{
    const w=words(e,' actions');check(w.entryId===id&&(expected===null||w.revision===expected));
    const a=object(e.actions);exact(a,'canCorrect canWithdraw canReport');check(bool(a.canWithdraw) && bool(a.canCorrect) && a.canReport===!a.canWithdraw && (!a.canCorrect||a.canWithdraw));
    return e as unknown as KnowledgeEntryDetail;
  });
}
export function decodeReport(raw: unknown,id: string): KnowledgeRead<KnowledgeReportReview>{
  return read(raw,r=>{
    check(uuid(r.reportId)&&r.reportId===id && Array.isArray(r.actions));
    if(r.state==='entry_unavailable'){exact(r,'state reportId actions');check(r.actions.length===1 && r.actions[0]==='dismiss');}
    else{exact(r,'state reportId reportedRevision currentRevision entry actions');const e=words(object(r.entry));
      check(r.state==='active' && revision(r.reportedRevision) && r.currentRevision===e.revision && e.revision>=r.reportedRevision &&
        r.actions.length===2 && r.actions[0]==='dismiss' && r.actions[1]==='remove');}
    return r as unknown as KnowledgeReportReview;
  });
}
// Only the two document operations can relay an exception from a canonical delegated mutation.
const actorRefusals=['Sign in first.','Only approved members can do that.'];
const refusals:Record<KnowledgeCommand['operation'],readonly string[]>={
  create:[AGREE_FIRST],correct:[AGREE_FIRST],withdraw:[],report:[],dismiss:[],remove:[],
  sign:[...actorRefusals,NO_VERSION,NO_SIGN_OFF,NOT_ASKED,NOT_IN_FORCE],
  review:[...actorRefusals,NO_DOCUMENT,'Only the NEC can do that.','Only that chapter’s board can do that.',NO_CYCLE,NOTHING_IN_FORCE],
};
export function decodeCommand(raw:unknown,operation:KnowledgeCommand['operation']):KnowledgeCommandResult{
  const r=object(raw);
  if(r.status==='refused'){
    exact(r,'status reason');check(oneOf(r.reason,refusals[operation]));
  }else{
    exact(r,'status');
    const canConflict=operation!=='sign' && operation!=='review';
    check(oneOf(r.status,['applied','unavailable','invalid','club_day_changed']) || canConflict && r.status==='conflict');
  }
  return r as unknown as KnowledgeCommandResult;
}
function ordinary(raw: unknown): ContentReport{
  const r=object(raw);exact(r,'id kind target_id author_id reporter_id reason snapshot created_at');
  check(uuid(r.id)&&uuid(r.target_id)&&uuid(r.reporter_id)&&(r.author_id===null||uuid(r.author_id))&&oneOf(r.kind,REPORT_KINDS) &&
    (r.reason===null||text(r.reason))&&text(r.snapshot)&&stamp(r.created_at));
  return {id:r.id,kind:r.kind as ContentReport['kind'],targetId:r.target_id,authorId:r.author_id??'',reporterId:r.reporter_id,
    reason:r.reason,snapshot:r.snapshot,createdAt:r.created_at,resolvedAt:null,resolvedBy:null,outcome:null};
}
export function decodeQueue(raw: unknown): KnowledgeQueue<ContentReport>{
  const root=object(raw);check(Object.keys(root).every(k=>k==='ordinary'||k==='knowledge')&&Array.isArray(root.ordinary));
  const rows=root.ordinary.map(ordinary);check(new Set(rows.map(r=>r.id)).size===rows.length);
  const fallback={ordinary:rows,knowledge:{status:'unavailable' as const,rows:[] as []}};
  try{
    const k=object(root.knowledge);exact(k,'status rows');check(Array.isArray(k.rows));
    if(k.status!=='ready'){check((k.status==='unavailable'||k.status==='club_day_changed') && !k.rows.length);
      return {ordinary:rows,knowledge:{status:k.status,rows:[]}};}
    const summaries=k.rows.map((raw: unknown)=>{
      const r=object(raw);exact(r,'id kind reportedRevision concern createdAt');check(uuid(r.id)&&r.kind==='knowledge_entry'&&revision(r.reportedRevision)&&oneOf(r.concern,KNOWLEDGE_CONCERNS)&&stamp(r.createdAt));
      return r as unknown as KnowledgeReportSummary;
    });
    const ids=[...rows,...summaries].map(r=>r.id);check(ids.length===new Set(ids).size);
    return {ordinary:rows,knowledge:{status:'ready',rows:summaries}};
  }catch{return fallback;}
}
