import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRideDaySheet,rideDaySheetText,rideDaySheetHtml,rideDaySheetKey} from './rideDaySheet';

import {sheetRows} from './rideDaySheet.testkit';
test('sheet includes actual instructions, Melbourne dates and all source timestamps without private fields',()=>{
 const raw=sheetRows();Object.assign(raw.ride,{phone:'PRIVATE PHONE',guest:'PRIVATE GUEST'});
 const report=buildRideDaySheet(raw,'2026-12-03T00:00:00Z');const text=rideDaySheetText(report);
 for(const word of ['Sunday run','07/12/2026','09/12/2026','North servo','Gravel','Bring water','Hill loop','Lunch','80 km','12:30','11:00','Australia/Melbourne'])assert.ok(text.includes(word),word);
 for(const word of ['PRIVATE PHONE','PRIVATE GUEST','-37','145','ride-a','route-a'])assert.ok(!text.includes(word),word);
 assert.equal(report.sourceTimes.length,7);
 assert.match(text,/static copy/i);assert.match(text,/not a map/i);
});
test('missing sections, zero distance, cancellation and route waypoint fallback are honest',()=>{
 const raw=sheetRows();const report=buildRideDaySheet({...raw,briefing:null,call:null,plan:null,route:{...raw.route,distance_m:0},ride:{...raw.ride,cancelled_at:'2026-12-02T00:00:00Z',location:null}},'2026-12-03T00:00:00Z');
 const text=rideDaySheetText(report);assert.match(text,/Calendar: cancelled/);assert.match(text,/No ride call recorded/);assert.match(text,/No briefing recorded/);assert.match(text,/Meeting place not recorded/);assert.match(text,/0 km/);assert.match(text,/Route waypoints/);assert.match(text,/Coffee/);assert.doesNotMatch(text,/confirmed|Back on/);
});
test('HTML escapes instruction markup, carries no executable content or private raw objects',()=>{
 const raw=sheetRows();raw.ride.title='<script>alert("x")</script>';raw.briefing.notes='<img src=x onerror=oops>';
 const html=rideDaySheetHtml(buildRideDaySheet(raw,'2026-12-03T00:00:00Z'),{logoSrc:null,fontSrc:null});
 assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img src=x'));assert.ok(html.includes('@page'));
});
test('rejects malformed, unbounded, mismatched and dangling source records without partial output',()=>{
 const raw=sheetRows();for(const input of [{...raw,briefing:{...raw.briefing,hazards:['x'.repeat(121)]}},{...raw,plan:{...raw.plan,stops:Array(16).fill(raw.plan.stops[0])}},{...raw,call:{...raw.call,new_day:'2026-02-31'}},{...raw,ride:{...raw.ride,all_day:'false'}},{...raw,route:null},{...raw,briefing:{...raw.briefing,ride_id:'wrong'}},{...raw,route:{...raw.route,distance_m:Infinity}},{...raw,call:{...raw.call,state:'maybe'}}])assert.throws(()=>buildRideDaySheet(input,'2026-12-03T00:00:00Z'));
});
test('content comparison ignores generation time but catches status, instructions and source revisions',()=>{
 const raw=sheetRows();const first=buildRideDaySheet(raw,'2026-12-03T00:00:00Z');
 assert.equal(rideDaySheetKey(first),rideDaySheetKey(buildRideDaySheet(raw,'2026-12-03T00:01:00Z')));
 assert.notEqual(rideDaySheetKey(first),rideDaySheetKey(buildRideDaySheet({...raw,call:null},'2026-12-03T00:00:00Z')));
 assert.notEqual(rideDaySheetKey(first),rideDaySheetKey(buildRideDaySheet({...raw,briefing:{...raw.briefing,updated_at:'2026-12-03T00:00:00Z'}},'2026-12-03T00:00:00Z')));
});
test('accepts saved Unicode instructions at code-point limits and rejects the next character',()=>{
 const raw=sheetRows();raw.briefing.hazards=['x'.repeat(119)+'🏍'];raw.briefing.notes='x'.repeat(1999)+'🏍';
 const report=buildRideDaySheet(raw,'2026-12-03T00:00:00Z');
 assert.ok(rideDaySheetText(report).includes(raw.briefing.hazards[0]));
 assert.ok(rideDaySheetText(report).includes(raw.briefing.notes));
 assert.throws(()=>buildRideDaySheet({...raw,briefing:{...raw.briefing,hazards:[raw.briefing.hazards[0]+'x']}},'2026-12-03T00:00:00Z'));
 assert.throws(()=>buildRideDaySheet({...raw,briefing:{...raw.briefing,notes:raw.briefing.notes+'x'}},'2026-12-03T00:00:00Z'));
});
