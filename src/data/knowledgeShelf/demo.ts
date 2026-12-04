import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { isApprovedMember } from '../../domain/access';
import { settleActing } from '../../domain/acting';
import type { KnowledgeCommand, KnowledgeCommandResult } from '../../domain/knowledgeShelf';
import { knowledgeDocument, knowledgeEntry, knowledgeFile, knowledgePage, knowledgeQueue, knowledgeReportReview, transitionKnowledge,
  normaliseKnowledgeSearch, validateKnowledgeCommand, type KnowledgeSources, type KnowledgeStoredEntry, type KnowledgeStoredReport } from '../../domain/knowledgeShelfRules';
import { melbourneDate } from '../../domain/rides';
import type { ClubData } from '../../domain/types';
import { decodeDemoPage } from './api';
import { demoBoardFileUrl } from '../boardFileActions';
import { markDocumentReviewed, signDocument } from '../documentActions';
import { assertKnowledgeCurrent, dispatchKnowledgeEffect, knowledgeSource, type KnowledgeDemoReaders } from './controller';

interface Receipt { actor:string;requestId:string;entryId:string;digest:string; }
type Report = KnowledgeStoredReport & {resolvedBy:string|null};
interface Store { entries:readonly KnowledgeStoredEntry[];reports:readonly Report[];receipts:readonly Receipt[]; }
interface DemoOptions{
  owner():string|null;generation():number;modeCurrent():boolean;read():ClubData;now():string;newId():string;
  commitDocument(next:ClubData):void;
}
const missing={status:'unavailable'} as const;
export function createDemoKnowledge(o: DemoOptions){
  let stored:Store={entries:[],reports:[],receipts:[]};
  // The existing demo retains anonymised members after account deletion.
  const erased=new Set<string>();
  function sources(demo:KnowledgeDemoReaders,now:string):KnowledgeSources{
    const data=o.read();
    return {data,actorId:o.owner(),extantAccountIds:data.members.map(m=>m.id).filter(id=>!erased.has(id)),
      clubDay:melbourneDate(now),entries:stored.entries,reports:stored.reports,blocks:demo.blocks()};
  }
  const source=knowledgeSource(o.owner,o.generation,(_attempt,demo,commitOwn)=>guard=>{
    function current(){guard();assertKnowledgeCurrent(o.modeCurrent() && !!demo);}
    function read<T>(project:(s:KnowledgeSources)=>T){
      current();const initial=sources(demo!,o.now());const result=project(initial);current();
      return initial.clubDay===melbourneDate(o.now())?result:{status:'club_day_changed' as const};
    }
    function command(raw:KnowledgeCommand,onDispatch?:()=>void):KnowledgeCommandResult{
      current();
      const now=o.now(), s=sources(demo!,now), actor=s.actorId, member=s.data.members.find(m=>m.id===actor)??null;
      if(!actor||erased.has(actor)||!isApprovedMember(member))return missing;
      const valid=validateKnowledgeCommand(raw);
      if(!valid.valid)return {status:'invalid'};
      const c=valid.value;
      // Derive all changes before sampling the day a final time. Publishing only after that sample also preserves rollback.
      const commit=(apply:()=>void, publish:typeof commitOwn=dispatchKnowledgeEffect):KnowledgeCommandResult=>{
        current();if(melbourneDate(o.now())!==s.clubDay)return {status:'club_day_changed'};
        publish(apply,onDispatch);
        return {status:'applied'};
      };
      if(c.operation==='sign'||c.operation==='review'){
        const doc=knowledgeDocument(s,c.documentId,c.versionId);
        if(doc.status!=='ready'||!(c.operation==='sign'?doc.value.canSign:doc.value.publisher?.canReview))return missing;
        const ctx={data:settleActing(s.data,s.clubDay),me:member,today:s.clubDay,now};
        if(c.operation==='sign'){
          const {documentSignoffs}=signDocument(ctx,c.versionId);
          return commit(()=>o.commitDocument({...s.data,documentSignoffs}),commitOwn);
        }
        const {documents}=markDocumentReviewed(ctx,c.documentId);
        return commit(()=>o.commitDocument({...s.data,documents}),commitOwn);
      }
      const requestId='requestId' in c?c.requestId:null;
      const digest=requestId?bytesToHex(sha256(utf8ToBytes(JSON.stringify(c)))):'';
      const previous=requestId?stored.receipts.find(r=>r.actor===actor && r.requestId===requestId):undefined;
      if(previous){
        if(previous.digest!==digest)return {status:'conflict'};
        const entry=stored.entries.find(e=>e.id===previous.entryId);
        return entry?.authorId===actor && (entry.state==='active'||c.operation==='withdraw'&&entry.state==='withdrawn')?{status:'applied'}:missing;
      }
      const allocatedId=c.operation==='create'||c.operation==='report'?o.newId():'';
      const transition=transitionKnowledge(s,c,{allocatedId,now});
      if(transition.result.status!=='applied')return transition.result;
      const oldReports=new Map(stored.reports.map(r=>[r.id,r]));
      const reports=transition.reports.map(r=>{
        const old=oldReports.get(r.id);
        if(old===r)return old;
        return {...r,resolvedBy:r.outcome!==null&&old?.outcome===null?actor:old?.resolvedBy??null};
      });
      const receipt=requestId?{actor,requestId,entryId:c.operation==='create'?allocatedId:'entryId' in c?c.entryId:'',digest}:null;
      const next={entries:transition.entries,reports,receipts:receipt?[...stored.receipts,receipt]:stored.receipts};
      return commit(()=>{stored=next;});
    }
    return {
      assertCurrent:current,
      async searchKnowledge(q){
        const query=normaliseKnowledgeSearch(q);if(!query.valid)return missing;
        return read(s=>decodeDemoPage(knowledgePage(s,query.value),query.value,s.actorId));
      },
      async openKnowledgeDocument(id,version){return read(s=>knowledgeDocument(s,id,version));},
      async resolveKnowledgeFile(id){return read(s=>knowledgeFile(s,id));},
      async openKnowledgeEntry(id,revision){return read(s=>knowledgeEntry(s,id,revision));},
      async reviewKnowledgeReport(id){return read(s=>knowledgeReportReview(s,id));},
      async readKnowledgeQueue(){
        current();const start=sources(demo!,o.now()),ordinary=demo!.ordinary();const result=knowledgeQueue(start,ordinary);current();
        return start.clubDay===melbourneDate(o.now())?result:{ordinary,knowledge:{status:'club_day_changed',rows:[]}};
      },
      async runKnowledgeCommand(c,onDispatch){return command(c,onDispatch);},
      async signBoardPath(path){current();const url=demoBoardFileUrl(path);
        // Demo files can only open a device-selected local resource.
        assertKnowledgeCurrent(/^(?:blob:|content:\/\/|file:\/\/)/.test(url));return url;},
    };
  });
  return {source,inspect:()=>stored,eraseAccount(actor:string){
    erased.add(actor);
    const targets=new Set(stored.entries.filter(e=>e.authorId===actor).map(e=>e.id));
    stored={entries:stored.entries.filter(e=>!targets.has(e.id)),receipts:stored.receipts.filter(r=>r.actor!==actor&&!targets.has(r.entryId)),
      reports:stored.reports.filter(r=>r.reporterId!==actor&&!targets.has(r.entryId)).map(r=>r.resolvedBy===actor?{...r,resolvedBy:null}:r)};
    source.retire();
  }};
}
