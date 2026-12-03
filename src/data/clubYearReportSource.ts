import type {Member,Position} from '../domain/types';
import {buildClubYearReport,clubYearReportAllowed,CLUB_YEAR_REPORT_ACCOUNT,type ClubYearReport,type ClubYearReportName} from '../domain/clubYearReport';
import {toHistory,toHonours,type HistoryRow,type HonourRow} from './social/liveSocial';
export interface ClubYearReportQuery {table:'members'|'positions'|'club_history'|'club_honours';columns:string;equals?:Record<string,string|number>;nulls?:string[];gte?:Record<string,string>;lt?:Record<string,string>;ids?:string[];offset:number;limit:number}
export type ClubYearReportReader=(query:ClubYearReportQuery)=>Promise<{rows:unknown[];count:number|null}>;
export interface ClubYearReportSource {read(year:number,preparedOn:string,guard:()=>void):Promise<ClubYearReport>}
const incomplete=()=>new Error('The complete club year could not be read. Refresh the preview and try again.');
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
export function createClubYearReportSource(options:{member:Member;open(guard:()=>void):Promise<ClubYearReportReader>}):ClubYearReportSource{
 return {read:async(year,preparedOn,guard)=>{
  guard();const reader=await options.open(guard);guard();
  async function all<T extends {id:string}>(query:Omit<ClubYearReportQuery,'offset'|'limit'>):Promise<T[]>{
   const rows:T[]=[];const ids=new Set<string>();let total:number|undefined;
   do {
    guard();const page=await reader({...query,offset:rows.length,limit:200});guard();
    if(page.count===null||!Number.isInteger(page.count)||page.count<0||(total!==undefined&&total!==page.count)||page.count>10000)throw incomplete();
    total=page.count;if(!Array.isArray(page.rows)||(!page.rows.length&&rows.length<total))throw incomplete();
    for(const raw of page.rows){const row=raw as T;if(!row||typeof row.id!=='string'||ids.has(row.id))throw incomplete();ids.add(row.id);rows.push(clone(row));}
    if(rows.length>total)throw incomplete();
   }while(rows.length<total);
   return rows;
  }
  async function authorize(){
   const members=await all<{id:string;approval:Member['approval'];status:Member['status']}>({table:'members',columns:'id,approval,status',equals:{id:options.member.id}});
   const rows=await all<{id:string;member_id:string;chapter_id:string|null;role:Position['role'];started_on:string;ended_on:string|null;acting_until:string|null;covers:string|null}>({table:'positions',columns:'id,member_id,chapter_id,role,started_on,ended_on,acting_until,covers'});
   const positions:Position[]=rows.map(p=>({id:p.id,memberId:p.member_id,chapterId:p.chapter_id,role:p.role,startedOn:p.started_on,endedOn:p.ended_on,actingUntil:p.acting_until,covers:p.covers}));
   // Acting powers expire after their inclusive last club day, as settleActing does.
   const currentPositions=positions.filter(p=>!p.actingUntil||p.actingUntil>=preparedOn);
   const own=members.find(m=>m.id===options.member.id);
   if(!own||!clubYearReportAllowed({...options.member,approval:own.approval,status:own.status},currentPositions))throw new Error(CLUB_YEAR_REPORT_ACCOUNT);
   guard();
  }
  await authorize();guard();
  const entries=toHistory(await all<HistoryRow>({table:'club_history',columns:'id,happened_on,precision,title,story,added_by,archived_at',gte:{happened_on:`${year}-01-01`},lt:{happened_on:`${year+1}-01-01`},nulls:['archived_at']}));
  const honours=toHonours(await all<HonourRow>({table:'club_honours',columns:'id,member_id,name,honour,year,note,added_by,archived_at',equals:{year},nulls:['archived_at']}));
  const referenced=[...new Set([...entries.map(e=>e.addedBy),...honours.flatMap(h=>[h.addedBy,h.memberId])].filter((id):id is string=>!!id))].sort();
  const names:ClubYearReportName[]=[];
  for(let offset=0;offset<referenced.length;offset+=100){
   const rows=await all<{id:string;full_name:string;road_name:string|null}>({table:'members',columns:'id,full_name,road_name',ids:referenced.slice(offset,offset+100)});
   names.push(...rows.map(n=>({id:n.id,fullName:n.full_name,roadName:n.road_name})));
  }
  await authorize();guard();
  return buildClubYearReport(year,preparedOn,entries,honours,names);
 }};
}
