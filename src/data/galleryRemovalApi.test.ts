import assert from 'node:assert/strict';
import test from 'node:test';
import { createGalleryAuthority } from '../domain/gallerySubmission';
import { createGalleryRemovalApi, GalleryRemovalRequestError } from './galleryRemovalApi';
const status={id:'report',target_id:'gallery',reason:'Reason',created_at:'2026-12-03T00:00:00.000123Z',resolved_at:null,outcome:null};
const input={targetId:'gallery',clientRef:'exact-key',reason:' Reason '};
const deferred=<T>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};};
function harness(fetcher:typeof fetch, session?:ReturnType<typeof deferred<{id:string;accessToken:string}>>) {
 const authority=createGalleryAuthority();authority.update('A',true);let token='token-A';
 const api=createGalleryRemovalApi({ownerId:'A',url:'https://synthetic.invalid',key:'sb_publishable_synthetic',
  begin:()=>authority.capture('A'),checkOwner:async()=>session?session.promise:{id:'A',accessToken:token},fetcher});
 return {api,authority,switchToken:()=>{token='token-B';}};
}
test('actual SDK sends exact canonical tuple and captured token, and whitelists receipt metadata',async()=>{
 let body:unknown;let authorization:string|null=null;
 const h=harness(async(_url,init)=>{body=JSON.parse(init!.body as string);authorization=new Headers(init!.headers).get('Authorization');return Response.json({...status,snapshot:'PRIVATE',gallery_request_key:'SECRET',path:'PRIVATE'});});
 const result=await h.api.request(input);
 assert.deepEqual(body,{p_target:'gallery',p_reason:'Reason',p_client_ref:'exact-key'});assert.equal(authorization,'Bearer token-A');
 assert.deepEqual(result,{id:'report',targetId:'gallery',reason:'Reason',createdAt:status.created_at,resolvedAt:null,outcome:null});
});
test('session lookup and SDK token microtasks cannot dispatch an invalidated generation',async()=>{
 const session=deferred<{id:string;accessToken:string}>();let calls=0;
 const h=harness(async()=>{calls++;return Response.json(status);},session);
 const pending=h.api.request(input);h.authority.update('B',true);h.switchToken();session.resolve({id:'A',accessToken:'token-A'});
 await assert.rejects(pending);assert.equal(calls,0);
 const second=harness(async()=>{calls++;return Response.json(status);});
 const request=second.api.request(input);
 // checkOwner resolves first, then the SDK awaits its captured access-token callback.
 queueMicrotask(()=>queueMicrotask(()=>{second.authority.update('A',false);second.authority.update('A',true);}));
 await assert.rejects(request);assert.equal(calls,0);
});
test('captured Authorization cannot become another account token during SDK await',async()=>{
 let header='';const h=harness(async(_url,init)=>{header=new Headers(init!.headers).get('Authorization')!;return Response.json(status);});
 const pending=h.api.request(input);queueMicrotask(()=>h.switchToken());await pending;assert.equal(header,'Bearer token-A');
});
test('late request, history and preview responses refuse after A signs out and returns',async()=>{
 for(const operation of ['request','mine','reviewMedia'] as const){
  const response=deferred<Response>();const started=deferred<void>();const h=harness(async()=>{started.resolve();return response.promise;});
  const pending=operation==='request'?h.api.request(input):operation==='mine'?h.api.mine():h.api.reviewMedia('report');
  await started.promise;h.authority.update('A',false);h.authority.update('A',true);
  response.resolve(Response.json(operation==='request'?status:operation==='mine'?{items:[status],nextCursor:null}:null));
  await assert.rejects(pending);
 }
});
test('uncertain replies retain retry semantics; definite server refusals are distinguished',async()=>{
 const absent=harness(async()=>Response.json({count:1}));await assert.rejects(absent.api.request(input),(e:unknown)=>e instanceof GalleryRemovalRequestError && e.outcome==='uncertain');
 const refused=harness(async()=>Response.json({code:'P0001',message:'That photo or video is unavailable.'},{status:400}));
 await assert.rejects(refused.api.request(input),(e:unknown)=>e instanceof GalleryRemovalRequestError && e.outcome==='refused');
});
test('history keeps precise cursor and only own status fields; review maps only media fields',async()=>{
 const h=harness(async(url)=>String(url).includes('my_gallery')?Response.json({items:[{...status,snapshot:'PRIVATE'}],nextCursor:{createdAt:status.created_at,id:'report'}}):
 Response.json({id:'gallery',gallery:true,kind:'photo',path:'gallery/A/photo.jpg',poster_path:null,width:10,height:10,duration_ms:null,position:0,conversation_id:'',author_id:null,created_at:status.created_at,caption:'Caption',reason:'PRIVATE'}));
 const page=await h.api.mine();assert.equal(page.nextCursor?.createdAt,status.created_at);assert.equal('snapshot' in page.items[0],false);
 const media=await h.api.reviewMedia('report');assert.equal(media?.id,'gallery');assert.equal('reason' in media!,false);
});
