import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDemoData } from './demoData';
import { demoChatData, demoPastRides } from './chat/demoChatData';
import { gallerySearchFrom } from './chat/gallerySearch';
import { rideWallFrom } from './chat/chatList';
import { appendPhotoPage } from './chat/photoCursor';
import { galleryListPreview } from './galleryListPreview.testkit';
test('opt-in long preview uses actual gallery paging and ride wall readers without changing the original seed',()=>{
 const now=new Date('2026-12-03T00:00:00Z');const data=buildDemoData(now);data.rides=[...demoPastRides(now),...data.rides];
 const original=demoChatData(now,data.rides);const initial=original.gallery?.length??0;
 const long=galleryListPreview(original,600);const me=data.members.find(m=>m.id==='m-spanner')!;
 assert.equal(original.gallery?.length,initial);assert.equal(long.gallery?.length,initial+600);
 let page=gallerySearchFrom(long,data,me,{query:'Gallery list preview'});let items=page.items;
 assert.equal(page.total,600);assert.equal(page.items.length,60);
 while(page.nextCursor){page=gallerySearchFrom(long,data,me,{query:'Gallery list preview'},page.nextCursor);items=appendPhotoPage(items,page.items);}
 assert.equal(items.length,600);assert.equal(new Set(items.map(item=>item.id)).size,600);
 assert.equal(items[599].gallery?.caption,'Gallery list preview 0001');
 assert.ok(rideWallFrom(long,data,me,'r-past-1').media.length>=600);
 assert.equal(gallerySearchFrom(long,data,{...me,approval:'suspended'},{query:'Gallery list preview'}).items.length,0);
});
