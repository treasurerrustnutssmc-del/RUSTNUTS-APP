import test from 'node:test';import assert from 'node:assert/strict';
import {createMaintenanceCostsApi} from './maintenanceCostsApi';
const book='d2800000-0000-4000-8000-000000000010',entry='d2800000-0000-4000-8000-000000000011',owner='d2800000-0000-4000-8000-000000000001',request='d2800000-0000-4000-8000-000000000012';
const row={id:entry,book_id:book,revision:1,created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z',performed_on:'2026-01-01',kind:'service',summary:'Oil',odometer_km:null,parts:'',notes:'',amount_cents:0};
test('strict cost page rejects wrong owner, foreign book, malformed cents and duplicate rows',async()=>{
 let data:any={owner_id:owner,book_revision:2,items:[row],next_cursor:null};const api=createMaintenanceCostsApi(async()=>({data,error:null}),owner);
 assert.equal((await api.page(book)).items[0].amountCents,0);
 for(const bad of [{...data,owner_id:entry},{...data,items:[{...row,book_id:entry}]},{...data,items:[{...row,amount_cents:'0'}]},{...data,items:[{...row,amount_cents:undefined}]},{...data,items:[row,row]},{...data,next_cursor:'garbage'}]){data=bad;await assert.rejects(api.page(book));}
});
test('write validates input locally and checks exact receipt identity/revision',async()=>{
 let calls=0;let data:any={request_id:request,entry_id:entry,revision:2,outcome:'saved'};const api=createMaintenanceCostsApi(async()=>{calls++;return{data,error:null};},owner);
 const attempt={bookId:book,entryId:entry,revision:1,amountCents:0,requestId:request};assert.equal((await api.set(attempt)).revision,2);
 await assert.rejects(api.set({...attempt,amountCents:0.1}));assert.equal(calls,1);
 data={...data,entry_id:book};await assert.rejects(api.set(attempt));
});
