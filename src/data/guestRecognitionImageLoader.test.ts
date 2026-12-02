import assert from 'node:assert/strict';
import test from 'node:test';
import { createRecognitionImageLoader } from './guestRecognitionImageLoader';
test('late photo links cannot repopulate a cleared or superseded screen',async()=>{
 const loader=createRecognitionImageLoader(()=>0);loader.setVisible(true);let finish!:(x:{url:string;expiresAt:string})=>void;
 const response=new Promise<{url:string;expiresAt:string}>(resolve=>{finish=resolve;});
 const pending=loader.load(()=>response);
 loader.clear(); finish({url:'https://private.invalid',expiresAt:new Date(60_000).toISOString()});
 assert.equal(await pending,null);
});
test('photo links expire together at the earlier server deadline and cannot be kept beyond sixty seconds',async()=>{
 const loader=createRecognitionImageLoader(()=>1000);
 loader.setVisible(true);
 const loaded=await loader.load(async kind=>({url:'https://private.invalid/'+kind,expiresAt:new Date(kind==='portrait'?31_000:90_000).toISOString()}));
 assert.equal(loaded?.expiresAt,31_000);
 await assert.rejects(()=>loader.load(async()=>({url:'https://private.invalid',expiresAt:new Date(0).toISOString()})));
});
test('hidden photo cards never request links until deliberately shown',async()=>{
 const loader=createRecognitionImageLoader(()=>0);let reads=0;
 const read=async()=>{reads++;return {url:'https://private.invalid',expiresAt:new Date(60_000).toISOString()};};
 assert.equal(await loader.load(read),null);assert.equal(reads,0);
 loader.setVisible(true);assert.ok(await loader.load(read));assert.equal(reads,2);
 loader.clear();assert.equal(await loader.load(read),null);assert.equal(reads,2);
});
