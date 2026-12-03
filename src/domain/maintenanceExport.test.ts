import test from 'node:test';
import assert from 'node:assert/strict';
import {maintenanceExportHtml,maintenanceExportKey} from './maintenanceExport';
import {exportFixture} from './maintenanceExport.testkit';
import {createHash} from 'node:crypto';
import type {MaintenanceExportSnapshot} from './maintenanceExport';

test('default cost-free PDF HTML remains byte-identical to the pre-option report',()=>{
 assert.equal(createHash('sha256').update(maintenanceExportHtml(exportFixture(),{logoSrc:null,fontSrc:null})).digest('hex'),'53b40739a06745d34fc3a1cc79ceb23e43fee4113f292cf406dc7d8b5ef1bdd9');
});
test('explicit costs include zero and unknown separately, a known subtotal and honest scope',()=>{
 const s:MaintenanceExportSnapshot=exportFixture();s.entries.push({...s.entries[0],id:'unknown'},{...s.entries[0],id:'paid'});s.recordedCosts=[{entryId:'entry-a',amountCents:0},{entryId:'unknown',amountCents:null},{entryId:'paid',amountCents:12345}];
 const html=maintenanceExportHtml(s,{logoSrc:null,fontSrc:null});for(const fact of ['$0.00 AUD','$123.45 AUD','Recorded-cost subtotal','1 work record without a recorded cost','Unrecorded work is excluded','Receipts are not included'])assert.ok(html.includes(fact),fact);assert.ok(!html.includes('Costs and receipts are not included'));
 const before=maintenanceExportKey(s);s.recordedCosts[0].amountCents=1;assert.notEqual(maintenanceExportKey(s),before);
});
test('included costs reject missing/extra/duplicate entries and malformed amounts instead of implying zero',()=>{
 const s:MaintenanceExportSnapshot=exportFixture();for(const rows of [[],[{entryId:'other',amountCents:0}],[{entryId:'entry-a',amountCents:-1}],[{entryId:'entry-a',amountCents:0.1}],[{entryId:'entry-a',amountCents:100000000}],[{entryId:'entry-a',amountCents:0},{entryId:'entry-a',amountCents:0}]]){s.recordedCosts=rows;assert.throws(()=>maintenanceExportHtml(s,{logoSrc:null,fontSrc:null}));}
 s.recordedCosts=[{entryId:'entry-a',amountCents:null}];assert.match(maintenanceExportHtml(s,{logoSrc:null,fontSrc:null}),/No costs recorded/);
});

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
