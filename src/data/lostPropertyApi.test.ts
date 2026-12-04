import assert from 'node:assert/strict';import test from 'node:test';
import {createLostPropertyApi,lostPropertyNoticeFromJson} from './lostPropertyApi';
const id='29000000-0000-4000-8000-000000000011';const req='29000000-0000-4000-8000-000000000001';
const a={requestId:req,id,rideId:id,revision:0,action:'post' as const,kind:'lost' as const,description:'Glove'};
test('malformed pages, crossed receipt identity and raw transport diagnostics fail closed',async()=>{
 for(const data of [null,{}, {items:[],nextCursor:{id,createdAt:'bad'}}])await assert.rejects(createLostPropertyApi(async()=>({data,error:null})).page(id,{scope:'open'}));
 await assert.rejects(createLostPropertyApi(async()=>({data:{requestId:id,outcome:'saved',id,revision:1,state:'open'},error:null})).change(a));
 await assert.rejects(createLostPropertyApi(async()=>{throw new Error('private token diagnostic');}).change(a),/not confirmed/);
});
test('receipt checking is read-only and creation returns a validated exact receipt',async()=>{
 const calls:string[]=[];const api=createLostPropertyApi(async name=>{calls.push(name);return {data:name==='lost_property_receipt'?null:{requestId:req,outcome:'saved',id,revision:1,state:'open'},error:null};});
 assert.equal(await api.receipt(req),null);assert.equal((await api.change(a)).id,id);assert.deepEqual(calls,['lost_property_receipt','lost_property_change']);
});
test('crossed owner pages and malformed description payloads disclose no notice',async()=>{
 const n={id,rideId:id,ownerId:req,kind:'found',description:'Glove',state:'open',revision:1,createdAt:'2026-12-03T00:00:00Z',updatedAt:'2026-12-03T00:00:00Z',takenDownAt:null};
 for(const owner of [undefined,id])await assert.rejects(createLostPropertyApi(async()=>({data:{items:[n],nextCursor:null},error:null}),owner).page(id,{scope:'mine'}));
 for(const description of [' ', 'Glove\nproof'])await assert.rejects(createLostPropertyApi(async()=>({data:{...n,description},error:null}),req).get(id));
});

test('notice and receipt UUIDs accept canonical hex strings and reject malformed identities',async()=>{
 const n={id,rideId:id,ownerId:req,kind:'found',description:'Glove',state:'open',revision:1,createdAt:'2026-12-03T00:00:00Z',updatedAt:'2026-12-03T00:00:00Z',takenDownAt:null};
 const malformed=[null,{},'', 'report-id',id.replaceAll('-',''),id.slice(1),'g'+id.slice(1),id+' ',id+'\n'];
 for(const field of ['id','rideId','ownerId'])for(const value of malformed){
  assert.throws(()=>lostPropertyNoticeFromJson({...n,[field]:value}),/could not be read/,`${field}: ${JSON.stringify(value)}`);
 }
 const upper='AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE';
 assert.equal(lostPropertyNoticeFromJson({...n,id:upper}).id,upper);
 for(const field of ['requestId','id'])for(const value of malformed){
  const receipt={requestId:req,outcome:'saved',id,revision:1,state:'open',[field]:value};
  await assert.rejects(createLostPropertyApi(async()=>({data:receipt,error:null})).receipt(req),/could not be read/,`${field}: ${JSON.stringify(value)}`);
 }
 const tombstone={requestId:req,outcome:'removed',id:null,revision:null,state:null};
 assert.deepEqual(await createLostPropertyApi(async()=>({data:tombstone,error:null})).receipt(req),tombstone);
});
