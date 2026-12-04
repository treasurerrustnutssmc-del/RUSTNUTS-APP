import test from 'node:test';
import assert from 'node:assert/strict';
import {planTransport} from './social/informalPlansLive';
import {clubYearReportQueryReader} from './clubYearReportQuery';
test('installed SDK emits bounded ordered year queries with fixed bearer and exact count',async()=>{
 let request:URL|undefined;let headers:Headers|undefined;
 const db=planTransport('https://fixture.invalid','fixture-key','account-a',()=>true,async(input,init)=>{
  request=new URL(String(input));headers=new Headers(init?.headers);
  return new Response(JSON.stringify([{id:'e'}]),{status:200,headers:{'content-type':'application/json','content-range':'200-200/201'}});
 });
 const read=clubYearReportQueryReader(db,'account-a',()=>{});
 const result=await read({table:'club_history',columns:'id,title',gte:{happened_on:'2025-01-01'},lt:{happened_on:'2026-01-01'},nulls:['archived_at'],offset:200,limit:200});
 assert.deepEqual(result,{rows:[{id:'e'}],count:201});
 assert.equal(request?.pathname,'/rest/v1/club_history');assert.equal(request?.searchParams.get('select'),'id,title');
 assert.equal(request?.searchParams.get('order'),'id.asc');assert.equal(request?.searchParams.get('offset'),'200');assert.equal(request?.searchParams.get('limit'),'200');
 assert.equal(request?.searchParams.get('happened_on'),'gte.2025-01-01');assert.deepEqual(request?.searchParams.getAll('happened_on'),['gte.2025-01-01','lt.2026-01-01']);
 assert.equal(request?.searchParams.get('archived_at'),'is.null');assert.equal(headers?.get('authorization'),'Bearer account-a');assert.match(headers?.get('prefer')??'',/count=exact/);
});
test('readable-name query requests only given IDs and server failures are never empty success',async()=>{
 let request:URL|undefined;
 const db=planTransport('https://fixture.invalid','fixture-key','account-a',()=>true,async input=>{
  request=new URL(String(input));return new Response(JSON.stringify({message:'Fixture denied',code:'42501'}),{status:403,headers:{'content-type':'application/json'}});
 });
 await assert.rejects(()=>clubYearReportQueryReader(db,'account-a',()=>{})({table:'members',columns:'id,full_name,road_name',ids:['keeper','winner'],equals:{approval:'approved'},offset:0,limit:200}),/Fixture denied/);
 assert.equal(request?.searchParams.get('id'),'in.(keeper,winner)');assert.equal(request?.searchParams.get('approval'),'eq.approved');
});
test('account invalidation inside network await stops the returned page',async()=>{
 let current=true;
 const db=planTransport('https://fixture.invalid','fixture-key','account-a',()=>current,async()=>{current=false;return new Response('[]',{status:200,headers:{'content-type':'application/json','content-range':'*/0'}});});
 await assert.rejects(()=>clubYearReportQueryReader(db,'account-a',()=>{if(!current)throw new Error('account changed');})({table:'members',columns:'id',offset:0,limit:1}),/account changed/);
});

test('strict yearbook keeps null data distinguishable from an exact empty page',async()=>{
 const db=planTransport('https://fixture.invalid','fixture','pin',()=>true,async()=>new Response('null',{status:200,headers:{'content-type':'application/json','content-range':'*/0'}}));
 const query={table:'club_history' as const,columns:'id',offset:0,limit:200};
 assert.deepEqual(await clubYearReportQueryReader(db,'pin',()=>{},{validation:'yearbook'})(query),{rows:null,count:0});
 assert.deepEqual(await clubYearReportQueryReader(db,'pin',()=>{})(query),{rows:[],count:0});
});
