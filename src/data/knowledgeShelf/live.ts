import { KNOWLEDGE_RPC, type KnowledgeCommand, type KnowledgeRpcArgs } from '../../domain/knowledgeShelf';
import { normaliseKnowledgeSearch } from '../../domain/knowledgeShelfRules';
import { galleryTransport } from '../chat/galleryTransport';
import { liveSessionIdFromAccessToken, type LiveSessionIdentity } from '../liveSessionIdentity';
import { decodeCommand, decodeDocument, decodeEntry, decodeFile, decodePage, decodeQueue, decodeReport, uuid } from './api';
import { assertKnowledgeCurrent, knowledgeSource } from './controller';

type OwnerSession={user:{id:string};access_token:string};
export interface LiveKnowledgeOptions {
  url:string;key:string;owner():string|null;generation():number;token():string|null;trusted():boolean;modeCurrent():boolean;
  identity:LiveSessionIdentity;
  getSession():Promise<{data:{session:OwnerSession|null};error:unknown}>;
  fetcher?:typeof fetch;
}
function signedDestination(raw: string, service: string, path: string){
  let url:URL;
  try{url=new URL(raw);}catch{throw new Error('This file is unavailable.');}
  const configured=new URL(service);
  const base=configured.pathname.replace(/\/$/,'')+'/storage/v1/object/sign/board-files/';
  assertKnowledgeCurrent(url.origin===configured.origin && !url.username && !url.password && !url.hash &&
    url.protocol===configured.protocol && decodeURIComponent(url.pathname)===base+path &&
    [...url.searchParams.keys()].length===1 && !!url.searchParams.get('token'));
  return url.href;
}
const missing={status:'unavailable'} as const;
function validIds(c: KnowledgeCommand){
  return Object.entries(c).every(([k,v])=>!['entryId','requestId','reportId','documentId','versionId'].includes(k)||uuid(v));
}

export function createLiveKnowledge(o: LiveKnowledgeOptions){
  return knowledgeSource(o.owner,o.generation,()=>{
    // Freeze before any getSession() call. An SDK refresh can replace even a same-owner session.
    const actor=o.owner(),token=o.token(),session=liveSessionIdFromAccessToken(token),captured=actor&&o.identity.capture(actor);
    return checkOperation=>{
      const current=()=>{checkOperation();assertKnowledgeCurrent(!!actor && !!token && !!captured && captured() && o.modeCurrent() && o.trusted() &&
        o.owner()===actor && o.token()===token && o.identity.matches(actor,session));};
      async function client(onDispatch?:()=>void){
        current();
        const {data,error}=await o.getSession();
        current();assertKnowledgeCurrent(!error && data.session?.user.id===actor && data.session?.access_token===token &&
          liveSessionIdFromAccessToken(data.session?.access_token)===session);
        return galleryTransport(o.url,o.key,token!,current,(input,init)=>{
          current();const headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined));
          assertKnowledgeCurrent(headers.get('Authorization')==='Bearer '+token);onDispatch?.();
          return (o.fetcher??fetch)(input,init);
        });
      }
      async function rpc<N extends keyof KnowledgeRpcArgs>(name:N,args:KnowledgeRpcArgs[N],dispatch?:()=>void){
        const db=await client(dispatch);current();
        // VOLATILE RPCs use POST. An ambiguous command must be reconciled by the caller.
        const result=await db.rpc(name,args).retry(false);
        current();
        if(result.error)throw new Error('The knowledge shelf could not be checked. Try again.');
        return result.data;
      }
      return {
        assertCurrent:current,
        async searchKnowledge(raw){const query=normaliseKnowledgeSearch(raw);if(!query.valid)return missing;
          return decodePage(await rpc(KNOWLEDGE_RPC.page,{p_request:query.value}),query.value,actor??undefined);},
        async openKnowledgeDocument(id,version){if(!uuid(id)||!uuid(version))return missing;
          return decodeDocument(await rpc(KNOWLEDGE_RPC.document,{p_document:id,p_version:version}),id,version);},
        async resolveKnowledgeFile(id){if(!uuid(id))return missing;
          return decodeFile(await rpc(KNOWLEDGE_RPC.file,{p_file:id}),id);},
        async openKnowledgeEntry(id,expected){if(!uuid(id)||!(expected===null||Number.isInteger(expected)&&expected>0&&expected<=2147483647))return missing;
          return decodeEntry(await rpc(KNOWLEDGE_RPC.entry,{p_entry:id,p_revision:expected}),id,expected);},
        async reviewKnowledgeReport(id){if(!uuid(id))return missing;
          return decodeReport(await rpc(KNOWLEDGE_RPC.reviewReport,{p_report:id}),id);},
        async readKnowledgeQueue(){return decodeQueue(await rpc(KNOWLEDGE_RPC.queue,{}));},
        async runKnowledgeCommand(command){
          if(!validIds(command))return {status:'invalid'};
          let dispatched=false;
          try{return decodeCommand(await rpc(KNOWLEDGE_RPC.command,{p_request:command},()=>{dispatched=true;}),command.operation);}
          catch(e){current();if(dispatched)return {status:'unconfirmed'};throw e;}
        },
        async signBoardPath(path){
          const db=await client();current();
          const signed=await db.storage.from('board-files').createSignedUrl(path,600);current();
          if(signed.error||!signed.data?.signedUrl)throw new Error('This file is unavailable.');
          return signedDestination(signed.data.signedUrl,o.url,path);
        },
      };
    };
  });
}
