import {isApprovedMember} from './access';
import {formatAuDate} from './dates';
import {melbourneDateShown} from './rides';
import type {Member} from './types';

export const RIDE_DAY_SHEET_ACCOUNT='Your account or access changed. Open the ride day sheet again.';
export const RIDE_DAY_SHEET_CHANGED='The ride instructions changed. Refresh the preview before making a copy.';
export const RIDE_DAY_SHEET_INVALID='The complete ride instructions could not be verified. Refresh the preview.';
export const RIDE_DAY_SHEET_SCOPE='A static copy for deliberate offline use. It will not update and may become stale. Check the current ride and briefing before leaving. This is not a map or proof of attendance. Copies saved outside the app cannot be updated or removed by the app.';
export const rideDaySheetAllowed=(member:Member|null):boolean=>isApprovedMember(member);
type Row=Record<string,unknown>;
export interface RideDaySheetRows {ride:Row;briefing:Row|null;link:Row|null;route:Row|null;plan:Row|null;call:Row|null}
export interface RideDaySheet {rideId:string;title:string;generatedAt:string;sections:{title:string;lines:string[]}[];sourceTimes:{label:string;value:string|null}[];revision:string}
const bad=():never=>{throw new Error(RIDE_DAY_SHEET_INVALID);};
function text(value:unknown,max:number,nullable=false):string {
 if(nullable&&value===null)return '';
 if(typeof value!=='string'||[...value].length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))return bad();
 return value;
}
function day(value:unknown):string {
 const valueText=text(value,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(valueText)||!Number.isFinite(Date.parse(valueText))||new Date(valueText).toISOString().slice(0,10)!==valueText)return bad();return valueText;
}
function stamp(value:unknown,nullable=false):string|null {
 if(nullable&&value===null)return null;
 const valueText=text(value,40);if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(valueText)||!Number.isFinite(Date.parse(valueText)))return bad();day(valueText.slice(0,10));return valueText;
}
function number(value:unknown,max:number):number {if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>max)return bad();return value;}
function array(value:unknown,max:number):unknown[]{if(!Array.isArray(value)||value.length>max)return bad();return value;}
function row(value:unknown):Row {if(!value||typeof value!=='object'||Array.isArray(value))return bad();return value as Row;}
export function rideDaySheetTime(value:string):string {
 return `${melbourneDateShown(value)} ${new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Melbourne',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value))} Australia/Melbourne`;
}

/** An explicit bounded projection. Never serialize a provider object or database row. */
export function buildRideDaySheet(input:RideDaySheetRows,generatedAt:string):RideDaySheet {
 stamp(generatedAt);const r=input.ride;const rideId=text(r.id,128);if(!rideId)return bad();
 for(const record of [input.briefing,input.link,input.plan,input.call])if(record&&record.ride_id!==rideId)return bad();
 const title=text(r.title,500);const starts=stamp(r.starts_at)!;const ends=stamp(r.ends_at,true);if(typeof r.all_day!=='boolean'||(ends&&Date.parse(ends)<=Date.parse(starts)))return bad();
 const cancelled=stamp(r.cancelled_at,true);const meeting=text(r.location,2000,true);
 const sourceTimes=[{label:'Ride updated',value:stamp(r.updated_at,true)},{label:'Calendar synced',value:stamp(r.synced_at,true)}];
 const sections:RideDaySheet['sections']=[{title:'Ride',lines:[r.all_day?`${melbourneDateShown(starts)} — all day${ends?` through ${melbourneDateShown(new Date(Date.parse(ends)-1).toISOString())}`:''}`:`Starts: ${rideDaySheetTime(starts)}${ends?`\nEnds: ${rideDaySheetTime(ends)}`:''}`,meeting?`Meeting place: ${meeting}`:'Meeting place not recorded',cancelled?'Calendar: cancelled':'Calendar: no cancellation recorded']}];
 const call=input.call;
 if(call){
  if(!['off','postponed','on'].includes(String(call.state)))return bad();
  const reason=text(call.reason,200,true);const newDay=call.new_day===null?null:day(call.new_day);if(call.state!=='postponed'&&newDay!==null)return bad();
  sections.push({title:'Recorded ride call',lines:[call.state==='off'?'Called off':call.state==='on'?'Back on (recorded call)':`Postponed — ${newDay?formatAuDate(newDay):'new date not recorded'}`,reason||'No reason recorded']});
  sourceTimes.push({label:'Ride call recorded',value:stamp(call.called_at)});
 }else sections.push({title:'Recorded ride call',lines:['No ride call recorded. This does not confirm the ride is going ahead.']});
 const briefing=input.briefing;
 if(briefing){
  const hazards=array(briefing.hazards,12).map(h=>text(h,120));const changes=text(briefing.changes,2000,true);const notes=text(briefing.notes,2000,true);
  sections.push({title:'Briefing',lines:[...hazards.map(h=>`Hazard: ${h}`),...(hazards.length?[]:['No hazards recorded']),changes?`Changes: ${changes}`:'No changes recorded',notes?`Notes: ${notes}`:'No briefing notes recorded']});sourceTimes.push({label:'Briefing updated',value:stamp(briefing.updated_at)});
 }else sections.push({title:'Briefing',lines:['No briefing recorded.']});
 const routeId=input.link?.route_id;let waypoints:string[]=[];
 if(input.link){if(routeId!==null&&(!text(routeId,128)||!input.route))return bad();sourceTimes.push({label:'Route selection updated',value:stamp(input.link.set_at,true)});}
 if(input.route){
  const route=input.route;if(!routeId||route.id!==routeId)return bad();const name=text(route.name,500);const notes=text(route.notes,10000,true);const distance=number(route.distance_m,100000000);
  waypoints=array(route.stops,100).map(s=>text(row(s).name,2000));const archived=stamp(route.archived_at,true);
  sections.push({title:'Selected route',lines:[name,`${distance/1000} km recorded distance`,...(archived?['This route is archived.']:[]),notes||'No route notes recorded']});sourceTimes.push({label:'Route updated',value:stamp(route.updated_at)});
 }else sections.push({title:'Selected route',lines:['No route selected.']});
 const plan=input.plan;let stops:string[]=[];
 if(plan){
  stops=array(plan.stops,15).map((item,i)=>{
   const stop=row(item);const name=text(stop.name,60);const kind=text(stop.kind,10);if(!['fuel','coffee','lunch','regroup','other'].includes(kind)||!name.trim())return bad();
   const km=stop.km===null?null:number(stop.km,2000);const time=stop.time===null?null:text(stop.time,5);if(time!==null&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return bad();
   return `${i+1}. ${name} (${kind}) — ${km===null?'distance not recorded':`${km} km`}; ${time===null?'time not recorded':`${time} planned time`}`;
  });sourceTimes.push({label:'Stops plan updated',value:stamp(plan.updated_at)});
 }
 sections.push(stops.length?{title:'Planned stops',lines:stops}:waypoints.length?{title:'Route waypoints',lines:['Names from the route; planned times and distances are not recorded.',...waypoints.map((name,i)=>`${i+1}. ${name}`)]}:{title:'Stops',lines:['No planned stops or route waypoints recorded.']});
 // Exact source instants (not merely displayed minutes) participate in freshness checks.
 const revision=JSON.stringify([starts,ends,cancelled,routeId??null,sourceTimes]);
 return {rideId,title,generatedAt,sections,sourceTimes,revision};
}
export const rideDaySheetKey=(report:RideDaySheet):string=>JSON.stringify([report.rideId,report.title,report.sections,report.sourceTimes,report.revision]);
export function rideDaySheetText(report:RideDaySheet):string {
 return ['Ride day sheet',report.title,`Generated ${rideDaySheetTime(report.generatedAt)}`,RIDE_DAY_SHEET_SCOPE,...report.sections.flatMap(section=>['',section.title,...section.lines]),'','Source times',...report.sourceTimes.map(source=>`${source.label}: ${source.value?rideDaySheetTime(source.value):'timestamp unavailable'}`)].join('\n');
}
const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function rideDaySheetHtml(report:RideDaySheet,assets:{logoSrc:string|null;fontSrc:string|null}):string {
 const logo=assets.logoSrc?.startsWith('data:image/')?`<img alt="Club logo" src="${escape(assets.logoSrc)}" style="width:85px;height:auto">`:'';
 const font=assets.fontSrc?.startsWith('data:font/')?`@font-face{font-family:ClubStencil;src:url('${escape(assets.fontSrc)}')}`:'';
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Ride day sheet</title><style>${font}@page{size:A4;margin:16mm}body{font:12pt/1.45 Arial,sans-serif;color:#111}h1,h2{font-family:ClubStencil,Arial,sans-serif}h1{font-size:24pt}h2{font-size:16pt;break-after:avoid}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:6pt 0}.scope,.times{font-size:10pt;color:#333}section{margin:18pt 0}li{overflow-wrap:anywhere}</style></head><body>${logo}<h1>Ride day sheet</h1><h2>${escape(report.title)}</h2><p>Generated ${escape(rideDaySheetTime(report.generatedAt))}</p><p class="scope">${escape(RIDE_DAY_SHEET_SCOPE)}</p>${report.sections.map(section=>`<section><h2>${escape(section.title)}</h2>${section.lines.map(line=>`<p>${escape(line)}</p>`).join('')}</section>`).join('')}<section class="times"><h2>Source times</h2>${report.sourceTimes.map(source=>`<p>${escape(source.label)}: ${source.value?escape(rideDaySheetTime(source.value)):'timestamp unavailable'}</p>`).join('')}</section></body></html>`;
}
