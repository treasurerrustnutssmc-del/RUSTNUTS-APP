import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoGalleryReceipts } from './gallerySubmissionDemo';
import { planningClub, who } from '../../domain/planning.testkit';
import type { GalleryAttempt } from '../../domain/gallerySubmission';
import type { GalleryItem } from '../../domain/gallery';

const attempt=(ownerId='sec'):GalleryAttempt=>({requestId:'request',ownerId,rideId:'r-west',caption:' Morning ',websiteOk:false,consent:false,items:[{kind:'photo',path:`gallery/${ownerId}/one.jpg`,poster_path:null,width:10,height:20,duration_ms:null}]});
function fixture(){const data=planningClub();const receipts=createDemoGalleryReceipts();const available=new Set(['gallery/sec/one.jpg','gallery/rc/one.jpg']);let gallery:GalleryItem[]=[];return {data,receipts,available,read:()=>gallery,publish:(a=attempt(),me=who(data,a.ownerId),rides=data.rides)=>{const result=receipts.publish(me,rides,gallery,available,a,'2026-12-02T00:00:00Z');gallery=result.gallery;return result.receipt;}};}
test('demo exact retries return the same receipt, while payload changes and member isolation match SQL',()=>{
  const f=fixture();assert.deepEqual(f.publish(),{count:1});assert.deepEqual(f.publish({...attempt(),caption:'Morning'}),{count:1});assert.equal(f.read().length,1);
  assert.throws(()=>f.publish({...attempt(),caption:'Different'}),/request has changed/);
  assert.throws(()=>f.publish({...attempt(),rideId:null}),/request has changed/);
  assert.throws(()=>f.publish({...attempt(),websiteOk:true,consent:true}),/request has changed/);
  assert.deepEqual(f.publish(attempt('rc')),{count:1});assert.equal(f.read().length,2);
});
test('demo current membership precedes receipt; completed result survives missing album without republishing',()=>{
  const f=fixture();f.publish();
  for(const me of [null,{...who(f.data,'sec'),status:'family' as const},{...who(f.data,'sec'),approval:'pending' as const},{...who(f.data,'sec'),approval:'suspended' as const}])assert.throws(()=>f.publish(attempt(),me!));
  assert.deepEqual(f.publish(attempt(),who(f.data,'sec'),[]),{count:1});assert.equal(f.read().length,1);
  assert.throws(()=>f.publish({...attempt(),requestId:'new'},who(f.data,'sec'),[]),/No such ride/);
});
test('demo missing/foreign media and consent refusals are atomic and leave a reusable failed key',()=>{
  const f=fixture();
  assert.throws(()=>f.publish({...attempt(),websiteOk:true}),/Tick that everyone/);
  assert.throws(()=>f.publish({...attempt('rc'),items:attempt().items}),/didn’t upload/);
  assert.throws(()=>f.publish({...attempt(),items:[...attempt().items,{...attempt().items[0],path:'gallery/sec/missing.jpg'}]}),/didn’t upload/);
  assert.equal(f.read().length,0);assert.deepEqual(f.publish(),{count:1});
});
