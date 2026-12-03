import {buildClubYearReport,clubYearReportAllowed,CLUB_YEAR_REPORT_ACCOUNT} from '../domain/clubYearReport';
import type {Member,Position} from '../domain/types';
import type {HistoryEntry,Honour} from '../domain/social/history';
import type {ClubYearReportSource} from './clubYearReportSource';

/** Demo has one current in-memory source; take it afresh for every preview and handoff check. */
export function createClubYearReportDemoSource(memberId:string,read:()=>{me:Member|null;positions:Position[];members:Member[];history:HistoryEntry[];honours:Honour[];ready:boolean}):ClubYearReportSource{
 return {read:async(year,preparedOn,guard)=>{
  guard();const source=read();
  if(!source.ready)throw new Error('The club history is still loading. Try the preview again.');
  if(source.me?.id!==memberId||!clubYearReportAllowed(source.me,source.positions.filter(p=>!p.actingUntil||p.actingUntil>=preparedOn)))throw new Error(CLUB_YEAR_REPORT_ACCOUNT);
  const report=buildClubYearReport(year,preparedOn,source.history,source.honours,source.members);
  guard();return report;
 }};
}
