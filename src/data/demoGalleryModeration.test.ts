import assert from 'node:assert/strict';
import test from 'node:test';
import { club, member } from '../domain/stage4.testkit';
import type { GalleryItem } from '../domain/gallery';
import type { GalleryRemovalContext } from './galleryRemovalDemo';
import { createGalleryAuthority } from '../domain/gallerySubmission';
import { createDemoContentReportsStore } from './demoContentReports';
import { createDemoGalleryModeration } from './demoGalleryModeration';
const now='2026-12-03T00:00:00Z';
const item=(id='gallery'):GalleryItem=>({id,uploadedBy:'snap',rideId:null,kind:'photo',path:'gallery/snap/a.jpg',posterPath:null,width:10,height:10,durationMs:null,caption:'Caption',websiteOk:true,websiteDeclinedAt:null,onWebsite:true,createdAt:now,removedAt:null});
function setup() {
 let gallery=[item()];let me='reader';let exists=true;let sequence=0;
 const reports=createDemoContentReportsStore([]);
 const ctx=():GalleryRemovalContext=>({me:club().members.find(p=>p.id===me)??member(me),authExists:exists,blocks:[],positions:club().positions,crew:[]});
 const bridge=createDemoGalleryModeration({reports,getContext:ctx,getGallery:()=>gallery,replaceGallery:next=>{gallery=next;},now:()=>now,newId:()=>String(++sequence)});
 return {reports,bridge,getGallery:()=>gallery,setGallery:(next:GalleryItem[])=>{gallery=next;},as:(id:string,authExists=true)=>{me=id;exists=authExists;}};
}
test('bridge uses latest refs and one queue; report listeners see source removal and all siblings together',()=>{
 const h=setup();const first=h.bridge.request({targetId:'gallery',clientRef:'key',reason:'Private'});
 h.as('another');h.bridge.request({targetId:'gallery',clientRef:'key2',reason:''});
 h.reports.update(rows=>[...rows,{id:'legacy',kind:'listing',targetId:'listing',authorId:'snap',reporterId:'reader',reason:null,snapshot:'Listing',createdAt:now,resolvedAt:null,resolvedBy:null,outcome:null}]);
 h.setGallery([...h.getGallery(),item('new-source')]);h.as('sec');
 let seen=0;h.reports.subscribe(()=>{seen++;assert.ok(h.getGallery()[0].removedAt);assert.equal(h.reports.get().filter(r=>r.kind==='gallery_media'&&!r.resolvedAt).length,0);});
 h.bridge.resolve(first.id,true);assert.equal(seen,1);assert.equal(h.reports.get().length,3);assert.equal(h.getGallery().length,2);
 assert.equal(h.getGallery()[0].onWebsite,true,'historical publication flag is not fake deployment state');
});
test('captured generation refuses stale calls after account restore; current actor is read immediately',()=>{
 const h=setup();const authority=createGalleryAuthority();authority.update('reader',true);const guard=authority.capture('reader');
 authority.update('reader',false);authority.update('reader',true);
 assert.throws(()=>h.bridge.request({targetId:'gallery',clientRef:'key',reason:'Private'},guard));assert.equal(h.reports.get().length,0);
 h.as('other');const status=h.bridge.request({targetId:'gallery',clientRef:'key',reason:'Other'});
 assert.equal(h.reports.get()[0].reporterId,'other');h.as('reader');assert.deepEqual(h.bridge.mine().items,[]);
 assert.equal(h.bridge.reviewMedia(status.id),null);h.as('sec');assert.equal(h.bridge.reviewMedia(status.id)?.id,'gallery');
});
test('owner take-down and trusted erasure use same canonical transitions and preserve legacy retention',()=>{
 const h=setup();h.bridge.request({targetId:'gallery',clientRef:'key',reason:'Private'});h.as('snap');h.bridge.takeDown('gallery');
 assert.equal(h.reports.get()[0].outcome,'removed');h.as('reader');assert.equal(h.bridge.mine().items[0].outcome,'removed');
 h.bridge.eraseAccount('reader');assert.equal(h.reports.get().length,0);h.bridge.eraseAccount('snap');assert.equal(h.getGallery().length,0);
 h.as('reader',false);assert.throws(()=>h.bridge.request({targetId:'gallery',clientRef:'new',reason:''}),/Sign in first/);
});
