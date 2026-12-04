import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Block } from '../../domain/chat';
import type { ContentReport } from '../../domain/reports';
import type { KnowledgeClientCommandResult, KnowledgeCommand, KnowledgeFileDetail, KnowledgeRead, KnowledgeShelfApi } from '../../domain/knowledgeShelf';
import { normaliseKnowledgeSearch, validateKnowledgeCommand } from '../../domain/knowledgeShelfRules';
import { runOwnedDocumentAction } from '../documentsLive';

export const KNOWLEDGE_READ_DAY = 'The club day changed. Refresh to check again.';
export const KNOWLEDGE_WRITE_DAY = 'The club day changed. This attempt made no change.';
export const KNOWLEDGE_UNCONFIRMED = 'Result unconfirmed';
type Current = () => boolean;
type Guard = () => void;
type DemoCommit = (commit:()=>void,onDispatch?:()=>void)=>void;
export interface KnowledgeDemoReaders { blocks(): readonly Block[]; ordinary(): ContentReport[]; }
export type KnowledgeTransport = Omit<KnowledgeShelfApi,'runKnowledgeCommand'> & {
  runKnowledgeCommand(command:KnowledgeCommand,onDispatch?:()=>void):Promise<KnowledgeClientCommandResult>;
  signBoardPath(path: string): Promise<string>;
};
type OperationTransport=KnowledgeTransport & {assertCurrent:Guard};
export type KnowledgeFilePresentation = Omit<KnowledgeFileDetail,'path'>;
export type KnowledgeAttempt = KnowledgeTransport & {
  readFilePresentation(id: string): Promise<KnowledgeRead<KnowledgeFilePresentation>>;
  openBoardFile(id: string): Promise<string>;
  retryUnconfirmed(): Promise<KnowledgeClientCommandResult>;
  discard(): void;
};
export interface KnowledgeShelf {
  revision: number;
  begin(isCurrent: Current): KnowledgeAttempt;
}
export interface KnowledgeSource {
  revision(): number;
  subscribe(notify: () => void): () => void;
  retire(): void;
  setActive(active:boolean):void;
  begin(isCurrent: Current, demo?: KnowledgeDemoReaders): KnowledgeAttempt;
}
export function assertKnowledgeCurrent(current: boolean): asserts current {
  if (!current) throw new Error('Open the knowledge shelf again.');
}

/** Notify in the dispatch stack, after invoking the effect and before awaiting any result. */
export function dispatchKnowledgeEffect<T>(effect:()=>T, onDispatch?:()=>void):T {
  try { return effect(); }
  finally {
    try { onDispatch?.(); } catch { /* A local observer cannot change the outcome of an issued command. */ }
  }
}

let nextRevision=0;

export function knowledgeSource(
  owner: () => string|null,
  generation: () => number,
  bind: (guard: Guard, demo: KnowledgeDemoReaders|undefined, commitOwn: DemoCommit) => (checkOperation:Guard)=>OperationTransport,
): KnowledgeSource {
  let revision=++nextRevision,active=true;
  const listeners=new Set<() => void>();
  function retire(){const issued=++nextRevision;revision=issued;for(const notify of listeners)notify();return issued;}
  return {
    revision:()=>revision,subscribe(notify){listeners.add(notify);return ()=>{listeners.delete(notify);};},retire,
    setActive(next){if(next!==active){active=next;retire();}},
    begin(isCurrent,demo){
      const actor=owner(), session=generation();
      let source=revision;
      let consumed=false, retry:KnowledgeCommand|null=null;
      function clearPrivate(){retry=null;resolved=null;listeners.delete(clearPrivate);}
      function guard(){
        if(consumed || !active || !isCurrent() || actor===null || owner()!==actor || generation()!==session || revision!==source){
          clearPrivate();assertKnowledgeCurrent(false);
        }
      }
      // Only the synchronous canonical demo document commit can advance this operation's own source.
      const forOperation=bind(guard,demo,(commit,onDispatch)=>{
        guard();
        dispatchKnowledgeEffect(()=>{commit();source=revision;guard();},onDispatch);
      });
      let lookup=0;
      // Only the last raw resolution in this guarded attempt can be signed, once.
      let resolved: Pick<KnowledgeFileDetail,'fileId'|'folder'|'path'>|null=null;
      async function read<T extends {status:string}>(operation:()=>Promise<T>,check: Guard){
        check();let r=await operation();check();
        if(r.status==='club_day_changed'){r=await operation();check();}
        return r;
      }
      function operation(){
        guard();
        const request=++lookup;
        resolved=null;
        const check=()=>{guard();assertKnowledgeCurrent(lookup===request);};
        const transport=forOperation(check);
        return {check:transport.assertCurrent,transport};
      }
      async function refreshAfter(command: KnowledgeCommand, check: Guard, transport: KnowledgeTransport){
        if(command.operation==='sign'||command.operation==='review')return read(()=>transport.openKnowledgeDocument(command.documentId,command.versionId),check);
        if(command.operation==='dismiss'||command.operation==='remove')return read(()=>transport.reviewKnowledgeReport(command.reportId),check);
        if(command.operation==='create')return read(()=>transport.searchKnowledge({scope:'mine',kind:'all',query:''}),check);
        return read(()=>transport.openKnowledgeEntry(command.entryId,null),check);
      }
      let pendingWrite=false;
      const api: KnowledgeAttempt={
        async searchKnowledge(raw){
          const {check,transport}=operation(),input=normaliseKnowledgeSearch(raw);
          if(!input.valid)return {status:'unavailable'};
          return read(()=>transport.searchKnowledge(input.value),check);
        },
        async openKnowledgeDocument(id,version){const {check,transport}=operation();return read(()=>transport.openKnowledgeDocument(id,version),check);},
        async openKnowledgeEntry(id,expected){const {check,transport}=operation();return read(()=>transport.openKnowledgeEntry(id,expected),check);},
        async reviewKnowledgeReport(id){const {check,transport}=operation();return read(()=>transport.reviewKnowledgeReport(id),check);},
        async resolveKnowledgeFile(id){
          const {check,transport}=operation();
          const r=await read(()=>transport.resolveKnowledgeFile(id),check);check();
          if(r.status==='ready'){
            const {fileId,folder,path}=r.value;
            resolved={fileId,folder,path};listeners.add(clearPrivate);
          }
          return r;
        },
        async readFilePresentation(id){
          const {check,transport}=operation();
          const r=await read(()=>transport.resolveKnowledgeFile(id),check);check();
          if(r.status!=='ready')return r;
          const {fileId,folder,name,addedAt}=r.value;
          return {status:'ready',value:{fileId,folder,name,addedAt}};
        },
        async signBoardPath(path){
          guard();const file=resolved;resolved=null;if(!retry)listeners.delete(clearPrivate);
          assertKnowledgeCurrent(file!==null && file.path===path);
          const {check,transport}=operation();
          const url=await transport.signBoardPath(file.path);check();
          return url;
        },
        async openBoardFile(id){
          const {check,transport}=operation();
          const first=await read(()=>transport.resolveKnowledgeFile(id),check);
          if(first.status!=='ready')throw new Error(first.status==='club_day_changed'?KNOWLEDGE_READ_DAY:'This file is unavailable.');
          const url=await transport.signBoardPath(first.value.path);check();
          const last=await read(()=>transport.resolveKnowledgeFile(id),check);
          if(last.status!=='ready')throw new Error(last.status==='club_day_changed'?KNOWLEDGE_READ_DAY:'This file is unavailable.');
          assertKnowledgeCurrent(last.value.fileId===id && last.value.path===first.value.path && last.value.folder===first.value.folder);
          return url;
        },
        async readKnowledgeQueue(){
          const {check,transport}=operation();let result=await transport.readKnowledgeQueue();check();
          if(result.knowledge.status==='club_day_changed'){
            // The first transaction's independently validated ordinary rows remain usable if the second transaction fails.
            try{check();result=await transport.readKnowledgeQueue();check();}
            catch{check();return {ordinary:result.ordinary,knowledge:{status:'unavailable',rows:[]}};}
          }
          return result;
        },
        discard(){consumed=true;clearPrivate();lookup++;},
        async retryUnconfirmed(){
          guard();assertKnowledgeCurrent(retry!==null);
          return api.runKnowledgeCommand(retry);
        },
        async runKnowledgeCommand(raw,onDispatch){
          guard();
          const valid=validateKnowledgeCommand(raw);
          if(!valid.valid)return {status:'invalid'};
          if(pendingWrite)return {status:'conflict'};
          const command=valid.value,{check,transport}=operation();
          if(retry && 'requestId' in retry && 'requestId' in command && retry.requestId===command.requestId && JSON.stringify(retry)!==JSON.stringify(command))
            return {status:'conflict'};
          clearPrivate();
          pendingWrite=true;
          try{
            let answer: KnowledgeClientCommandResult={status:'unavailable'};
            const write=async()=>{check();answer=await transport.runKnowledgeCommand(command,onDispatch);};
            if(command.operation==='sign'||command.operation==='review'){
              let eligible=false;
              await runOwnedDocumentAction(actor,()=>({userId:owner(),generation:generation()}),async()=>{
                const model=await read(()=>transport.openKnowledgeDocument(command.documentId,command.versionId),check);
                if(model.status==='ready')eligible=command.operation==='sign'?model.value.canSign:model.value.publisher?.canReview===true;
                else if(model.status==='club_day_changed')throw new Error(KNOWLEDGE_READ_DAY);
                else answer=model;
                return null;
              },async()=>{if(eligible)await write();});
            }else await write();
            check();
            const outcome=answer as KnowledgeClientCommandResult;
            if(outcome.status==='unconfirmed' && 'requestId' in command){
              retry=command;listeners.add(clearPrivate);
            }
            if(outcome.status==='applied'){
              // Retire other readers synchronously. Only this operation may finish its checked follow-up.
              source=retire();
              try {
                check();
                if(command.operation==='sign'||command.operation==='review'){
                  try { await refreshAfter(command,check,transport); }
                  catch { check(); } // A failed refresh does not change the confirmed mutation.
                }
                check();
              } finally { consumed=true;clearPrivate(); }
            }else{
              if(outcome.status==='club_day_changed'){
                try { await refreshAfter(command,check,transport); }
                catch { check(); }
              }
              check();
            }
            return outcome;
          }finally{pendingWrite=false;}
        },
      };
      return api;
    },
  };
}

const unavailablePort=async():Promise<never>=>{throw new Error('The knowledge shelf is unavailable.');};
// Intentional placeholder for Club hosts that have no knowledge reader.
export function createUnavailableKnowledgeSource():KnowledgeSource {
  return knowledgeSource(()=>null,()=>0,()=>()=>({
    assertCurrent:()=>assertKnowledgeCurrent(false),searchKnowledge:unavailablePort,openKnowledgeDocument:unavailablePort,openKnowledgeEntry:unavailablePort,
    resolveKnowledgeFile:unavailablePort,reviewKnowledgeReport:unavailablePort,runKnowledgeCommand:unavailablePort,
    readKnowledgeQueue:unavailablePort,signBoardPath:unavailablePort,
  }));
}

// Each published render has a separate guard. Replaced sources, block lists and unmounted providers invalidate captured handlers.
export function useKnowledgeBinding(source: KnowledgeSource, demo?: KnowledgeDemoReaders, blockRevision?: string): KnowledgeShelf {
  const revision=useSyncExternalStore(source.subscribe,source.revision,source.revision);
  const binding=useMemo(()=>({source,blockRevision}),[source,blockRevision]);
  const committed=useRef<typeof binding|null>(null);
  useLayoutEffect(()=>{
    committed.current=binding;
    // Retire the previous block projection before a changed tree can paint.
    source.retire();
    return ()=>{committed.current=null;};
  },[source,binding]);
  return {revision,begin(isCurrent){
    const atEntry=source.revision()===revision;
    return source.begin(()=>atEntry && committed.current===binding && isCurrent(),demo);
  }};
}

// The Club provider installs this once. Route focus and the current edit/look-up are supplied by the caller's capture.
export function connectKnowledgeActivity(source: KnowledgeSource,
  native: {currentState:string|null;addEventListener(event:'change',callback:(value:string)=>void):{remove():void}},
  page: Pick<EventTarget,'addEventListener'|'removeEventListener'>|undefined=typeof window==='undefined'?undefined:window,
  doc: (Pick<EventTarget,'addEventListener'|'removeEventListener'>&{visibilityState:string})|undefined=typeof document==='undefined'?undefined:document){
  let foreground=native.currentState==='active',showing=true;
  const publish=()=>source.setActive(foreground && showing && (!doc||doc.visibilityState==='visible'));
  const nativeEvents=native.addEventListener('change',state=>{foreground=state==='active';publish();});
  const hide=()=>{showing=false;publish();};
  const show=()=>{showing=true;source.retire();publish();};
  page?.addEventListener?.('pagehide',hide);page?.addEventListener?.('pageshow',show);doc?.addEventListener('visibilitychange',publish);
  publish();
  return ()=>{nativeEvents.remove();page?.removeEventListener?.('pagehide',hide);page?.removeEventListener?.('pageshow',show);
    doc?.removeEventListener('visibilitychange',publish);source.setActive(false);};
}
