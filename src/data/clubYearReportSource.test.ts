import test from 'node:test';
import assert from 'node:assert/strict';
import {createClubYearReportSource,type ClubYearReportQuery,type ClubYearReportReader} from './clubYearReportSource';
import type {Member} from '../domain/types';
const member:Member={id:'keeper',chapterId:'west',fullName:'Keeper Example',roadName:null,status:'full',approval:'approved',joinedOn:null,patchedOn:null,fngStartedOn:null,bio:null,sharePhone:false,appliedOn:null,onHiatus:false};
function setup(){
 const queries:ClubYearReportQuery[]=[];
 const rows:Record<string,Record<string,unknown>[]>= {
  members:[{id:'keeper',approval:'approved',status:'full',full_name:'Keeper Example',road_name:'Scribe'},{id:'winner',full_name:'Winner Example',road_name:null}],
  positions:[{id:'seat',member_id:'keeper',chapter_id:'west',role:'secretary',started_on:'2025-01-01',ended_on:null,acting_until:null,covers:null}],
  club_history:[{id:'entry',happened_on:'2025-04-01',precision:'month',title:'Fixture event',story:null,added_by:'keeper',archived_at:null}],
  club_honours:[{id:'honour',member_id:'winner',name:null,honour:'Service',year:2025,note:null,added_by:null,archived_at:null}],
 };
 let before:(query:ClubYearReportQuery)=>void=()=>{};
 const read:ClubYearReportReader=async q=>{
  queries.push(q);before(q);let result=rows[q.table];
  for(const [key,value] of Object.entries(q.equals??{}))result=result.filter(r=>r[key]===value);
  if(q.ids)result=result.filter(r=>q.ids!.includes(String(r.id)));
  // Deliberately return a server page smaller than requested: count must drive completeness.
  return {rows:result.slice(q.offset,q.offset+1),count:result.length};
 };
 return {rows,queries,source:createClubYearReportSource({member,open:async()=>read}),before:(fn:typeof before)=>{before=fn;}};
}
test('source pages to exact count and looks up only referenced names through readable members',async()=>{
 const s=setup();const report=await s.source.read(2025,'2026-12-03',()=>{});
 assert.equal(report.entries.length,1);assert.equal(report.honours[0].recipient,'Winner');
 const nameQueries=s.queries.filter(q=>q.ids);assert.deepEqual(nameQueries[0].ids,['keeper','winner']);
 assert.ok(nameQueries.every(q=>q.columns==='id,full_name,road_name'));
 assert.deepEqual(s.queries.find(q=>q.table==='club_history')?.gte,{happened_on:'2025-01-01'});
 assert.deepEqual(s.queries.find(q=>q.table==='club_history')?.nulls,['archived_at']);
});
test('keeper revocation is checked after content reads and never returns stale content',async()=>{
 const s=setup();s.before(q=>{if(q.table==='club_honours')s.rows.members[0].approval='suspended';});
 await assert.rejects(()=>s.source.read(2025,'2026-12-03',()=>{}),/history access/);
});
test('ended or lapsed acting seats do not authorize a report',async()=>{
 for(const change of [{ended_on:'2026-01-01'},{acting_until:'2026-12-02'}]){
  const s=setup();Object.assign(s.rows.positions[0],change);
  await assert.rejects(()=>s.source.read(2025,'2026-12-03',()=>{}),/history access/);
  assert.equal(s.queries.some(q=>q.table==='club_history'),false);
 }
});
test('identity changes during any query invalidate the complete read',async()=>{
 const s=setup();let current=true;s.before(q=>{if(q.table==='club_history')current=false;});
 await assert.rejects(()=>s.source.read(2025,'2026-12-03',()=>{if(!current)throw new Error('account changed');}),/account changed/);
});
test('missing exact count refuses instead of treating an incomplete page as the full year',async()=>{
 const source=createClubYearReportSource({member,open:async()=>async()=>({rows:[],count:null})});
 await assert.rejects(()=>source.read(2025,'2026-12-03',()=>{}),/complete/);
});
test('Family cannot export even if a stale board seat remains',async()=>{
 const s=setup();s.rows.members[0].status='family';
 await assert.rejects(()=>s.source.read(2025,'2026-12-03',()=>{}),/history access/);
});
test('strict keeper expiry uses current club day separately from the issue date',async()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const source=createClubYearReportSource({member:{...member,id},validation:'yearbook',open:async()=>async q=>q.table==='positions'?{rows:[{id,member_id:id,chapter_id:null,role:'nec_chair',started_on:'2019-01-01',ended_on:null,acting_until:'2026-12-03',covers:null}],count:1}:q.table==='members'?{rows:[{id,approval:'approved',status:'full'}],count:1}:{rows:[],count:0}});
 await assert.rejects(source.read(2021,'2026-12-03',()=>{},'2026-12-04'),/history access/);
});
