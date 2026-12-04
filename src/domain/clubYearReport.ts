import type {HistoryEntry,Honour} from './social/history';
import {canKeepHistory,FIRST_YEAR,historyDateLabel} from './social/history';
import {formatAuDate} from './dates';
import {displayName} from './profile';
import type {Member,Position} from './types';
export interface ClubYearReportName {id:string;fullName:string;roadName:string|null}
export interface ClubYearReport {year:number;preparedOn:string;entries:{id:string;date:string;title:string;story:string|null;recordedBy:string|null}[];honours:{id:string;recipient:string;honour:string;note:string|null;recordedBy:string|null}[]}
export interface ClubYearReportAssets {logoSrc:string|null;fontSrc:string|null}
export const CLUB_YEAR_REPORT_SCOPE='Text-only history entries and honours. Photos, media, the member directory, attendance and contact details are excluded. This is not a photo yearbook.';
export const CLUB_YEAR_REPORT_CHANGED='The club records changed. Refresh the preview before exporting.';
export const CLUB_YEAR_REPORT_ACCOUNT='Your account or history access changed. Open the report again.';
export const clubYearReportAllowed=(me:Member|null,positions:Position[])=>!!me&&me.status!=='family'&&canKeepHistory(me,positions);
export function clubYearReportYear(value:string,today:string):number|null{
 const year=Number(value);
 return /^\d{4}$/.test(value)&&year>=FIRST_YEAR&&year<=Number(today.slice(0,4))?year:null;
}
/** Project only report content: profile records and source member IDs never enter the snapshot. */
export function buildClubYearReport(year:number,preparedOn:string,entries:HistoryEntry[],honours:Honour[],names:ClubYearReportName[]):ClubYearReport{
 if(clubYearReportYear(String(year),preparedOn)===null)throw new Error('Choose a year from 2019 through the current year.');
 const name=new Map(names.map(n=>[n.id,displayName(n)]));
 return {
  year,preparedOn,
  entries:entries.filter(e=>!e.archivedAt&&e.happenedOn.startsWith(`${year}-`))
   .sort((a,b)=>a.happenedOn.localeCompare(b.happenedOn)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id))
   .map(e=>({id:e.id,date:historyDateLabel(e),title:e.title,story:e.story,recordedBy:name.get(e.addedBy)||null})),
  honours:honours.filter(h=>!h.archivedAt&&h.year===year).sort((a,b)=>a.id.localeCompare(b.id))
   .map(h=>({id:h.id,recipient:h.name||(h.memberId?name.get(h.memberId):null)||'A former member',honour:h.honour,note:h.note,recordedBy:name.get(h.addedBy)||null})),
 };
}
export const clubYearReportKey=(report:ClubYearReport)=>JSON.stringify({...report,preparedOn:undefined});
export const escapeReportText=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const escape=escapeReportText;
export const safeReportAsset=(value:string|null,mime:string)=>value&&(new RegExp(`^data:${mime};base64,[A-Za-z0-9+/=]+$`).test(value)||/^https?:\/\/[A-Za-z0-9.:/_%?&=+#~-]+$/.test(value))?value:null;
const safeAsset=safeReportAsset;
export function clubYearReportHtml(report:ClubYearReport,assets:ClubYearReportAssets):string{
 const logo=safeAsset(assets.logoSrc,'image/png');const font=safeAsset(assets.fontSrc,'font/ttf');
 const recorded=(name:string|null)=>name?`<p class="meta">Recorded by ${escape(name)}</p>`:'';
 const entries=report.entries.map(e=>`<article><p class="date">${escape(e.date)}</p><h3>${escape(e.title)}</h3>${e.story?`<p>${escape(e.story)}</p>`:''}${recorded(e.recordedBy)}</article>`).join('');
 const honours=report.honours.map(h=>`<article><h3>${escape(h.honour)}</h3><p>${escape(h.recipient)}</p>${h.note?`<p>${escape(h.note)}</p>`:''}${recorded(h.recordedBy)}</article>`).join('');
 return `<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Club year report ${report.year}</title><style>
 ${font?`@font-face{font-family:RustnutsStencil;src:url('${font}') format('truetype');}`:''}
 @page{size:A4;margin:16mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#111010;font-size:11pt;line-height:1.5;margin:0}h1,h2,h3,.date{${font?'font-family:RustnutsStencil,Arial,sans-serif;':''}font-weight:normal}h1{font-size:26pt;margin:0 0 8pt}h2{font-size:18pt;margin:24pt 0 8pt;border-bottom:1px solid #96928a;padding-bottom:4pt;break-after:avoid}h3{font-size:14pt;margin:0 0 8pt;break-after:avoid}p{margin:4pt 0;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;orphans:3;widows:3}article{border-bottom:1px solid #d8d3c7;padding:12pt 0;break-inside:avoid-page;page-break-inside:avoid}img{width:110pt;height:auto;margin-bottom:14pt}.meta,footer{font-size:10pt;color:#353437}footer{margin-top:24pt;border-top:1px solid #96928a;padding-top:8pt}
 </style></head><body>${logo?`<img src="${escape(logo)}" alt="Rustnuts SMC logo">`:''}<h1>Club year report ${report.year}</h1><p>Prepared ${escape(formatAuDate(report.preparedOn))}</p><p>${CLUB_YEAR_REPORT_SCOPE}</p><p class="meta">Dates retain the recorded day, month or year. This report covers the records below, not everything that happened in the club.</p><h2>History (${report.entries.length})</h2>${entries||`<p>No history entries recorded for ${report.year}.</p>`}<h2>Honours (${report.honours.length})</h2>${honours||`<p>No honours recorded for ${report.year}.</p>`}<footer>Assembled from the current keeper’s readable club records. Share only with the people you choose.</footer></body></html>`;
}
