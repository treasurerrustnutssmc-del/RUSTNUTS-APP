import assert from 'node:assert/strict';
import test from 'node:test';
import { submitGalleryBatch, type GallerySubmissionClient } from './gallerySubmissionApi';
import { GallerySubmissionError, type GalleryAttempt } from '../../domain/gallerySubmission';

const attempt: GalleryAttempt={requestId:'request',ownerId:'a',rideId:'ride',caption:'  Morning  ',websiteOk:false,consent:false,items:[{kind:'photo',path:'gallery/a/one.jpg',poster_path:null,width:10,height:20,duration_ms:null}]};
test('receipt RPC carries the immutable manifest, not raw local files or client ownership claims',async()=>{
  let called:unknown;
  const client:GallerySubmissionClient={rpc:async(name,args)=>{called={name,args};return {data:{count:1},error:null};}};
  assert.deepEqual(await submitGalleryBatch(client,attempt),{count:1});
  assert.deepEqual(called,{name:'submit_gallery_batch',args:{p_request:'request',p_ride:'ride',p_caption:'Morning',p_website_ok:false,p_consent:false,p_items:attempt.items}});
});
test('definitive SQL refusals and uncertain transport/results stay distinguishable',async()=>{
  const cases=[{code:'P0001',outcome:'refused'},{code:'42501',outcome:'refused'},{code:'23505',outcome:'refused'},{code:'PGRST202',outcome:'refused'},{code:'',outcome:'uncertain'}];
  for(const c of cases)await assert.rejects(submitGalleryBatch({rpc:async()=>({data:null,error:{code:c.code,message:'Failure'}})},attempt),(e:unknown)=>e instanceof GallerySubmissionError&&e.outcome===c.outcome);
  await assert.rejects(submitGalleryBatch({rpc:async()=>{throw new Error('Network');}},attempt),(e:unknown)=>e instanceof GallerySubmissionError&&e.outcome==='uncertain');
  await assert.rejects(submitGalleryBatch({rpc:async()=>({data:null,error:null})},attempt),(e:unknown)=>e instanceof GallerySubmissionError&&e.outcome==='uncertain');
});
