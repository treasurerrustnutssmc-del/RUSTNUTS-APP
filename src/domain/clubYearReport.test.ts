import test from 'node:test';
import assert from 'node:assert/strict';
import {buildClubYearReport,clubYearReportHtml,clubYearReportYear} from './clubYearReport';
import type {HistoryEntry,Honour} from './social/history';

const entry=(id:string,happenedOn:string,precision:HistoryEntry['precision']='day'):HistoryEntry=>({id,happenedOn,precision,title:`Event ${id}`,story:null,addedBy:'recorder',archivedAt:null});
const honour:Honour={id:'h',memberId:'recipient',name:null,honour:'Club service',year:2025,note:null,addedBy:'recorder',archivedAt:null};
test('year must be a whole calendar year from founding through this year',()=>{
 for(const input of ['2018','2027','2025.0','2025x',''])assert.equal(clubYearReportYear(input,'2026-12-03'),null);
 assert.equal(clubYearReportYear('2025','2026-12-03'),2025);
});
test('one year excludes archived rows and preserves exact, month and year precision',()=>{
 const source=[entry('day','2025-04-09'),entry('month','2025-03-01','month'),entry('year','2025-01-01','year'),entry('old','2024-12-31'),{...entry('off','2025-05-01'),archivedAt:'2026-01-01'}];
 const report=buildClubYearReport(2025,'2026-12-03',source,[honour,{...honour,id:'old',year:2024},{...honour,id:'off',archivedAt:'2026-01-01'}],[{id:'recorder',fullName:'Recorder Example',roadName:'Scribe'},{id:'recipient',fullName:'Recipient Example',roadName:null}]);
 assert.deepEqual(report.entries.map(e=>e.date),['2025','March 2025','09/04/2025']);
 assert.deepEqual(report.honours.map(h=>h.recipient),['Recipient']);
 assert.equal(report.entries[0].recordedBy,'Scribe');
 assert.equal(JSON.stringify(report).includes('recorder'),false);
 assert.equal(source[0].id,'day');
});
test('unreadable names never leak IDs or stale names and entered honour names remain',()=>{
 const report=buildClubYearReport(2025,'2026-12-03',[entry('e','2025-01-01')],[honour,{...honour,id:'typed',memberId:null,name:'Guest Example'}],[]);
 assert.equal(report.entries[0].recordedBy,null);
 assert.deepEqual(report.honours.map(h=>h.recipient),['A former member','Guest Example']);
 assert.ok(!JSON.stringify(report).includes('memberId'));
 assert.equal(clubYearReportHtml(report,{logoSrc:null,fontSrc:null}).includes('Recorded by'),false);
});
test('HTML escapes text, limits assets and labels omitted sections and empty records honestly',()=>{
 const report=buildClubYearReport(2025,'2026-12-03',[{...entry('x','2025-01-01'),title:'<script>alert("x")</script>',story:'A & B\nSecond line'}],[],[]);
 const html=clubYearReportHtml(report,{logoSrc:'javascript:alert(1)',fontSrc:"x');}</style><script>"});
 assert.ok(html.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'));
 assert.ok(html.includes('A &amp; B\nSecond line'));
 assert.ok(!html.includes('<script>'));assert.ok(!html.includes('javascript:'));
 assert.match(html,/No honours recorded for 2025/);assert.match(html,/not a photo yearbook/i);
 assert.match(html,/attendance/);assert.match(html,/contact details/);
 const empty=clubYearReportHtml(buildClubYearReport(2025,'2026-12-03',[],[],[]),{logoSrc:null,fontSrc:null});
 assert.match(empty,/No history entries recorded for 2025/);
});
test('text-only report has no photo slots and preserves its original document title',()=>{
 const html=clubYearReportHtml(buildClubYearReport(2021,'2026-12-04',[],[],[]),{logoSrc:null,fontSrc:null});
 assert.match(html,/<title>Club year report 2021<\/title>/);assert.doesNotMatch(html,/data-yearbook-slot|data:image\/jpeg/);
});
