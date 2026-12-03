import test from 'node:test';
import assert from 'node:assert/strict';
import {maintenanceExportHtml,maintenanceExportKey} from './maintenanceExport';
import {exportFixture} from './maintenanceExport.testkit';

test('member fields remain text rather than markup in the printable report',()=>{
 const s=exportFixture();s.book.nickname='<img src=x onerror="steal()">';s.entries[0].summary='<script>steal()</script>';s.entries[0].parts='A&B <part>';s.entries[0].notes='"quoted" and \'single\'';s.tasks[0].title='<iframe src="bad">';
 const html=maintenanceExportHtml(s,{logoSrc:null,fontSrc:null});
 for(const raw of ['<script>','<iframe','<img src=x','A&B <part>'])assert.ok(!html.includes(raw),raw);
 assert.ok(html.includes('&lt;script&gt;steal()&lt;/script&gt;'));assert.ok(html.includes('A&amp;B &lt;part&gt;'));assert.ok(html.includes('&quot;quoted&quot;'));
});
test('report includes recorded dates and zero readings while missing facts stay explicit',()=>{
 const html=maintenanceExportHtml(exportFixture(),{logoSrc:null,fontSrc:null});
 for(const fact of ['30/11/2026','02/12/2026','03/12/2026','02/01/2027','0 km','Not recorded','Oil change','Check chain','One bike','Costs and receipts are not included'])assert.ok(html.includes(fact),fact);
 assert.ok(!html.includes('owner-a'));assert.ok(!html.includes('bike-a'));
});
test('completed tasks and removed bike status do not invent work completion dates',()=>{
 const s=exportFixture();s.book.archivedAt='2026-12-02T00:00:00Z';s.tasks[0].completedAt='2026-12-02T14:00:00Z';
 const html=maintenanceExportHtml(s,{logoSrc:null,fontSrc:null});assert.match(html,/Removed bike/);assert.match(html,/Task marked completed/);assert.match(html,/03\/12\/2026/);assert.match(html,/30\/11\/2026/);
});
test('long work and all records remain in a report that allows page breaks and wrapping',()=>{
 const s=exportFixture();s.entries[0].notes='Long <note>\n'.repeat(200);s.entries.push({...s.entries[0],id:'entry-b',summary:'Last entry'});
 const html=maintenanceExportHtml(s,{logoSrc:null,fontSrc:null});assert.ok(html.includes('Last entry'));assert.equal(html.split('Long &lt;note&gt;').length-1,400);assert.match(html,/@page/);assert.match(html,/overflow-wrap/);assert.match(html,/break-inside/);
});
test('untrusted asset URLs cannot inject attributes or CSS',()=>{
 const html=maintenanceExportHtml(exportFixture(),{logoSrc:'https://bad/" onerror="steal()',fontSrc:'javascript:steal()</style>'});assert.ok(!html.includes('onerror'));assert.ok(!html.includes('javascript:'));assert.ok(!html.includes('https://bad'));
});
test('content key ignores pagination order but changes when a recorded fact changes',()=>{
 const a=exportFixture();a.entries.push({...a.entries[0],id:'entry-b',summary:'Second'});const b=exportFixture();b.entries=[...a.entries].reverse();assert.equal(maintenanceExportKey(a),maintenanceExportKey(b));b.entries[0]={...b.entries[0],notes:'New note'};assert.notEqual(maintenanceExportKey(a),maintenanceExportKey(b));
});
