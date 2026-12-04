import assert from 'node:assert/strict';
import test from 'node:test';
import { createShareInbox, incomingGalleryDraft, shareOwnerKey, type IncomingBatch } from './shareInbox';
const batch=(id:string,ownerId='a'):IncomingBatch=>({id,ownerId,text:'Shared words',notes:[],files:[{id:`${id}-file`,label:'Photo 1',media:{uri:`file:///${id}.jpg`,kind:'photo',width:10,height:10,durationMs:null,fileSize:2,mimeType:'image/jpeg'}}]});
const owner=shareOwnerKey('a',false);
test('a second share waits without replacing the active draft; a third is explicitly refused',()=>{
  const inbox=createShareInbox();assert.equal(inbox.offer(owner,batch('one')),'opened');
  assert.equal(inbox.offer(owner,batch('two')),'waiting');assert.equal(inbox.snapshot(owner).active?.batch.id,'one');
  assert.equal(inbox.offer(owner,batch('three')),'full');assert.equal(inbox.snapshot(owner).pending?.id,'two');assert.equal(inbox.snapshot(owner).overflow,true);
});
test('pending replacement is explicit and cannot replace an uploading or uncertain batch',()=>{
  const inbox=createShareInbox();inbox.offer(owner,batch('one'));inbox.openGallery(owner,'one',batch('one').files);inbox.offer(owner,batch('two'));
  assert.equal(inbox.usePending(owner,false),false);assert.equal(inbox.snapshot(owner).active?.destination,'gallery');
  assert.equal(inbox.usePending(owner,true),true);assert.equal(inbox.snapshot(owner).active?.batch.id,'two');assert.equal(inbox.snapshot(owner).active?.destination,'chooser');
});
test('keeping the current batch discards only the waiting batch; consumed delivery cannot reopen itself',()=>{
  const inbox=createShareInbox();inbox.offer(owner,batch('one'));inbox.offer(owner,batch('two'));inbox.keepCurrent(owner);
  assert.equal(inbox.snapshot(owner).pending,null);assert.equal(inbox.snapshot(owner).active?.batch.id,'one');
  inbox.finish(owner,'one');assert.equal(inbox.offer(owner,batch('one')),'duplicate');assert.equal(inbox.snapshot(owner).active,null);
  assert.equal(inbox.offer(owner,batch('new-event-same-content')),'opened');
});
test('account and app mode scopes never expose another owner’s batch',()=>{
  const inbox=createShareInbox();inbox.offer(owner,batch('one'));
  assert.equal(inbox.snapshot(shareOwnerKey('b',false)).active,null);assert.equal(inbox.snapshot(shareOwnerKey('a',true)).active,null);
  assert.equal(inbox.offer(owner,batch('wrong','b')),'wrong-owner');
});
test('an incoming gallery draft starts without album/caption/website consent and keeps stable files',()=>{
  const incoming=batch('one');const draft=incomingGalleryDraft(incoming);
  assert.equal(draft.albumChosen,false);assert.equal(draft.rideId,null);assert.equal(draft.caption,'');assert.equal(draft.websiteOk,false);assert.equal(draft.consent,false);assert.equal(draft.requireRecentAlbum,true);
  assert.deepEqual(draft.files,incoming.files);
});

test('chooser removals survive navigation without changing destination or the waiting batch',()=>{
  const inbox=createShareInbox();inbox.offer(owner,batch('one'));inbox.offer(owner,batch('two'));
  inbox.selectFiles(owner,'one',[]);
  assert.deepEqual(inbox.snapshot(owner).active?.batch.files,[]);assert.equal(inbox.snapshot(owner).active?.destination,'chooser');
  assert.equal(inbox.snapshot(owner).pending?.files.length,1);
  inbox.selectFiles(owner,'wrong',batch('wrong').files);assert.deepEqual(inbox.snapshot(owner).active?.batch.files,[]);
});
