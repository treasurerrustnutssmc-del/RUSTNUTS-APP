import test from 'node:test';
import assert from 'node:assert/strict';
import {createRideDaySheetSource,type RideDaySheetReader,type RideDaySheetQuery} from './rideDaySheetSource';
import {buildRideDaySheet,rideDaySheetKey} from '../domain/rideDaySheet';
import {sheetRows} from '../domain/rideDaySheet.testkit';
import {rideDaySheetSessionReader} from './rideDaySheetSession';
import {createPlanAuthority} from './social/informalPlansLive';
const now='2026-12-03T00:00:00Z';
function fixture(){
 const rows=sheetRows();const tables:Record<string,Record<string,unknown>[]>={members:[{id:'a',approval:'approved',status:'full'}],rides:[rows.ride],ride_briefings:[rows.briefing],ride_routes:[rows.link],routes:[rows.route],ride_plans:[rows.plan],ride_calls:[rows.call]};
 const queries:RideDaySheetQuery[]=[];const reader:RideDaySheetReader=async query=>{queries.push(query);const found=tables[query.table];return {rows:found,count:found.length};};
 return {tables,queries,reader,source:createRideDaySheetSource({memberId:'a',open:async()=>reader})};
}
test('fresh reader completes two minimal snapshots and owns membership before and after',async()=>{
 const f=fixture();const report=await f.source.read('ride-a',now,()=>{});
 assert.equal(rideDaySheetKey(report),rideDaySheetKey(buildRideDaySheet(sheetRows(),now)));
 assert.equal(f.queries.filter(q=>q.table==='members').length,2);assert.equal(f.queries.filter(q=>q.table==='rides').length,2);
 assert.ok(f.queries.every(q=>q.limit===2&&q.columns!=='*'));
 assert.deepEqual(f.queries.find(q=>q.table==='routes')?.equals,{id:'route-a'});
 assert.ok(!f.queries.some(q=>/gpx|phone|members\(\*\)|called_by|updated_by/.test(q.columns)));
});
test('fails closed on missing/foreign/denied member, mismatched rows, incomplete counts or missing linked route',async()=>{
 for(const change of [(f:ReturnType<typeof fixture>)=>{f.tables.members=[];},(f:ReturnType<typeof fixture>)=>{f.tables.members[0].id='b';},(f:ReturnType<typeof fixture>)=>{f.tables.members[0].approval='suspended';},(f:ReturnType<typeof fixture>)=>{f.tables.members[0].status='family';},(f:ReturnType<typeof fixture>)=>{f.tables.rides[0].id='other';},(f:ReturnType<typeof fixture>)=>{f.tables.routes=[];}]){
  const f=fixture();change(f);await assert.rejects(f.source.read('ride-a',now,()=>{}));
 }
 const f=fixture();for(const count of [null,2,-1]){const source=createRideDaySheetSource({memberId:'a',open:async()=>async q=>({...await f.reader(q),count})});await assert.rejects(source.read('ride-a',now,()=>{}));}
});
test('read failure or source mutation between full passes returns no partial sheet',async()=>{
 const f=fixture();let reads=0;
 const source=createRideDaySheetSource({memberId:'a',open:async()=>async query=>{
  if(query.table==='rides'&&++reads===2){f.tables.ride_calls[0].state='off';f.tables.ride_calls[0].new_day=null;}return f.reader(query);
 }});await assert.rejects(source.read('ride-a',now,()=>{}),/changed/);
 const failed=createRideDaySheetSource({memberId:'a',open:async()=>async query=>{if(query.table==='ride_plans')throw Error('offline');return f.reader(query);}});await assert.rejects(failed.read('ride-a',now,()=>{}),/offline/);
});
test('permission revoked at the final membership check denies the complete snapshot',async()=>{
 const f=fixture();let checks=0;const source=createRideDaySheetSource({memberId:'a',open:async()=>async query=>{if(query.table==='members'&&++checks===2)f.tables.members[0].approval='suspended';return f.reader(query);}});
 await assert.rejects(source.read('ride-a',now,()=>{}),/access/);
});
test('delayed session read rejects account ABA and never opens a transport',async()=>{
 const authority=createPlanAuthority('a');const current=authority.capture(()=>true);let finish!:(value:Awaited<ReturnType<Parameters<typeof rideDaySheetSessionReader>[0]['session']>>)=>void;let opened=0;
 const pending=rideDaySheetSessionReader({memberId:'a',guard:()=>{if(!current())throw Error('account changed');},session:()=>new Promise(resolve=>{finish=resolve;}),reader:()=>{opened++;return fixture().reader;}});
 authority.session('b');authority.session('a');finish({data:{session:{user:{id:'a'},access_token:'old-a'}},error:null});await assert.rejects(pending,/account changed/);assert.equal(opened,0);
});
test('session must match owner and pins token, with guards around the awaited read',async()=>{
 for(const result of [{data:{session:null},error:null},{data:{session:{user:{id:'b'},access_token:'b'}},error:null},{data:{session:{user:{id:'a'},access_token:'a'}},error:Error('bad')}])await assert.rejects(rideDaySheetSessionReader({memberId:'a',guard:()=>{},session:async()=>result,reader:()=>fixture().reader}));
 let pinned='';await rideDaySheetSessionReader({memberId:'a',guard:()=>{},session:async()=>({data:{session:{user:{id:'a'},access_token:'token-a'}},error:null}),reader:token=>{pinned=token;return fixture().reader;}});assert.equal(pinned,'token-a');
});
