import { RECOGNITION_UNAVAILABLE, RECOGNITION_URL_SECONDS, type RecognitionLink } from './guestRecognition.ts';
import { sanitiseRecognitionJpeg, RECOGNITION_JPEG_ERROR } from './guestRecognitionJpeg.ts';
export const RECOGNITION_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const recognitionPath = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}\.jpg$/i.test(value) && RECOGNITION_UUID.test(value.slice(0,-4));
export interface RecognitionEndpointDeps {
 userId(): Promise<string|null>;
 hash(bytes: Uint8Array): Promise<string>;
 rpc(name:string,args:Record<string,unknown>):Promise<{data:unknown;error:{message:string;code?:string}|null;status?:number}>;
 memberRpc(name:string,args:Record<string,unknown>):Promise<{data:unknown;error:{message:string}|null}>;
 upload(path:string,bytes:Uint8Array,hash:string):Promise<void>;
 abandon(media:string,host:string):Promise<void>;
 sign(path:string):Promise<string>;
 now?():number;
}
export async function recognitionSignedLink(path:unknown,sign:(path:string)=>Promise<string>,now:()=>number=Date.now):Promise<RecognitionLink> {
 if(!recognitionPath(path)) throw new Error(RECOGNITION_UNAVAILABLE);
 // Start the lifetime before signing, so network latency can only shorten the client timer.
 const expiresAt=new Date(now()+RECOGNITION_URL_SECONDS*1000).toISOString();
 const url=await sign(path);
 if(!url.startsWith('https://') && !url.startsWith('http://127.0.0.1:') && !url.startsWith('http://localhost:')) throw new Error(RECOGNITION_UNAVAILABLE);
 return {url,expiresAt};
}
export async function readRecognitionBody(request:Request):Promise<unknown> {
 const reader=request.body?.getReader(); if(!reader)return null;
 let length=0,text='';const decoder=new TextDecoder();
 try { while(true){const next=await reader.read();if(next.done)break; length+=next.value.length;
  if(length>2_810_000){await reader.cancel();return null;}text+=decoder.decode(next.value,{stream:true});}
  return JSON.parse(text+decoder.decode());
 }catch{return null;}finally{reader.releaseLock();}
}
export async function guestRecognitionEndpoint(raw:unknown,deps:RecognitionEndpointDeps):Promise<{status:number;body:Record<string,unknown>}> {
 const refuse=(status=400,error=RECOGNITION_UNAVAILABLE)=>({status,body:{error}});
 if(!raw || typeof raw!=='object' || Array.isArray(raw))return refuse();
 const b=raw as Record<string,unknown>;
 if(typeof b.publication!=='string'||!RECOGNITION_UUID.test(b.publication))return refuse();
 try {
  const host=await deps.userId();if(!host)return refuse(403);
  if(b.action==='read'){
   if(typeof b.recognition!=='string'||!RECOGNITION_UUID.test(b.recognition)||typeof b.media!=='string'||!RECOGNITION_UUID.test(b.media))return refuse();
   const args={p_publication:b.publication,p_recognition:b.recognition,p_media:b.media};
   const result=await deps.memberRpc('member_guest_meetup_recognition_media',args);
   if(result.error)return refuse();
   const photo=await recognitionSignedLink(result.data,deps.sign,deps.now);
   const checked=await deps.memberRpc('member_guest_meetup_recognition_media',args);
   if(checked.error||checked.data!==result.data||Date.parse(photo.expiresAt)<=(deps.now?.()??Date.now()))return refuse();
   return {status:200,body:{ok:true,photo}};
  }
  if(b.action!=='upload'||typeof b.request!=='string'||!RECOGNITION_UUID.test(b.request)||!['portrait','bike'].includes(String(b.kind))
   ||typeof b.image!=='string'||b.image.length>2_796_204||b.image.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.image))return refuse();
  let prepared;
  try {const decoded=atob(b.image);prepared=sanitiseRecognitionJpeg(Uint8Array.from(decoded,c=>c.charCodeAt(0)));}
  catch{return refuse(400,RECOGNITION_JPEG_ERROR);}
  const hash=await deps.hash(prepared.bytes);
  const result=await deps.rpc('prepare_guest_meetup_media',{p_publication:b.publication,p_request:b.request,p_kind:b.kind,p_hash:hash,
    p_width:prepared.width,p_height:prepared.height,p_bytes:prepared.bytes.length,p_host:host});
  if(result.error)return refuse(400,['That photo request cannot be reused.','Finish or remove your pending guest photos before adding more.'].includes(result.error.message)?result.error.message:RECOGNITION_UNAVAILABLE);
  const media=result.data as {id:string;path:string;ready:boolean;width:number;height:number}|null;
  if(!media||media.id!==b.request||!recognitionPath(media.path))throw new Error();
  if(!media.ready){
   await deps.upload(media.path,prepared.bytes,hash);
   const finish=await deps.rpc('finish_guest_meetup_media',{p_media:media.id,p_host:host});
   if(finish.error){
    // A lost/5xx response may follow a committed finish. Keep the immutable request retryable.
    if(finish.status===400&&finish.error.code==='P0001'&&finish.error.message===RECOGNITION_UNAVAILABLE)
     await deps.abandon(media.id,host).catch(()=>undefined);
    throw new Error();
   }
  }
  return {status:200,body:{ok:true,media:{id:media.id,width:media.width,height:media.height}}};
 }catch{return refuse(503);}
}
