import assert from 'node:assert/strict';
import test from 'node:test';
import { appendPhotoPage, photoItemKey } from './chat/photoCursor';
import { createGalleryListSelection, galleryListScope } from './galleryList';
const chat={id:'same',gallery:undefined};const gallery={id:'same',gallery:{caption:'Gallery'}};
test('tile activation uses the complete current collection and source key after paging and reordering',()=>{
 const items:{id:string;gallery?:unknown}[]=Array.from({length:601},(_,i)=>({id:String(i),gallery:undefined}));
 const selection=createGalleryListSelection('owner:latest',items);
 const last=selection.capture(photoItemKey(items[600]));
 assert.equal(last()?.index,600);assert.equal(last()?.items.length,601);
 const paged=appendPhotoPage([chat,gallery],items);selection.update('owner:latest',paged);
 assert.equal(last()?.index,602);assert.equal(last()?.items.length,603);
 const chatTap=selection.capture(photoItemKey(chat));const galleryTap=selection.capture(photoItemKey(gallery));
 assert.equal(chatTap()?.index,0);assert.equal(galleryTap()?.index,1);
 selection.update('owner:latest',[gallery,...items]);assert.equal(chatTap(),null);assert.equal(galleryTap()?.index,0);
});
test('filter, account and access resets invalidate old tile and async-navigation callbacks, including A-B-A',()=>{
 const selection=createGalleryListSelection('a:latest',[chat]);const tap=selection.capture(photoItemKey(chat));const pending=selection.guard();
 selection.update('a:filtered',[chat]);assert.equal(tap(),null);assert.equal(pending(),false);
 const filtered=selection.capture(photoItemKey(chat));selection.update('b:filtered',[chat]);selection.update('a:filtered',[chat]);assert.equal(filtered(),null);
 const beforeBlur=selection.capture(photoItemKey(chat));selection.invalidate();assert.equal(beforeBlur(),null);
 selection.update('a:filtered',[chat]);assert.equal(beforeBlur(),null);assert.equal(selection.capture(photoItemKey(chat))()?.index,0);
});
test('scope changes for current account, mode and known access changes without depending on incoming message content',()=>{
 const member={id:'a',approval:'approved',status:'full',chapterId:'west'};
 const scope=galleryListScope('demo',member,true,[],[]);
 for(const next of [galleryListScope('live',member,true,[],[]),galleryListScope('demo',{...member,id:'b'},true,[],[]),galleryListScope('demo',{...member,approval:'suspended'},true,[],[]),galleryListScope('demo',member,false,[],[]),galleryListScope('demo',member,true,['blocked'],[]),galleryListScope('demo',member,true,[],['reported'])])assert.notEqual(next,scope);
 assert.equal(galleryListScope('demo',member,true,['b','a'],['y','x']),galleryListScope('demo',member,true,['a','b'],['x','y']));
});
