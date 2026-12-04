import type {Member} from '../domain/types';
import {SUPABASE_PUBLISHABLE_KEY,SUPABASE_URL} from './config';
import {supabase} from './supabase';
import {planTransport} from './social/informalPlansLive';
import {createClubYearReportSource,type ClubYearReportReader} from './clubYearReportSource';
import {clubYearReportSessionReader} from './clubYearReportSession';
import {clubYearReportQueryReader} from './clubYearReportQuery';

/** Read-only, pinned-token RLS queries. Never uses the providers' cached history as a live source. */
export function createClubYearReportLiveSource(member:Member,options:import('./clubYearReportSource').ReportValidation={}){
 return createClubYearReportSource({...options,member,open:guard=>clubYearReportSessionReader({
  memberId:member.id,guard,session:()=>supabase().auth.getSession(),
  reader:(token,current):ClubYearReportReader=>{
   const db=planTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,()=>{current();return true;});
   return clubYearReportQueryReader(db,token,current,options);
  },
 })});
}
