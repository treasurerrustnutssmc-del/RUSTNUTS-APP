import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareShareBatch } from './prepareShareBatch';
import { createGalleryAuthority } from '../domain/gallerySubmission';
import type { SharedItem } from '../domain/shareIn';
const photo=(n:number):SharedItem=>({kind:'image',value:`file:///${n}.jpg`,uri:`file:///${n}.jpg`,mimeType:'image/jpeg',size:10});
test('own copies are made before measurement and errors stay attached to individual stable file rows',async()=>{
  const order:string[]=[];
  const result=await prepareShareBatch([photo(1),photo(2),photo(3)],'owner',()=>{}, {
    copy:async(media,id)=>{order.push(`copy-${media.uri}`);if(media.uri.includes('2.jpg'))throw new Error('Broken');return {...media,uri:`file:///owned/${id}.jpg`};},
    measure:async media=>{order.push('measure');return {...media,width:10,height:20,durationMs:null};},
  });
  assert.deepEqual(order.slice(0,3),['copy-file:///1.jpg','copy-file:///2.jpg','copy-file:///3.jpg']);
  assert.equal(result.files.length,3);assert.equal(new Set(result.files.map(f=>f.id)).size,3);assert.equal(result.files[1].media,null);assert.match(result.files[1].error!,/couldn’t be opened/);
  assert.ok(result.files[0].media);assert.ok(result.files[2].media);
});
test('account generation changes during copy prevent a prepared batch from being handed to navigation',async()=>{
  const authority=createGalleryAuthority();authority.update('a',true);const guard=authority.capture('a');
  await assert.rejects(prepareShareBatch([photo(1)],'a',guard,{copy:async media=>{authority.update('b',true);return media;},measure:async media=>({...media,width:1,height:1,durationMs:null})}),/account|access/i);
});
